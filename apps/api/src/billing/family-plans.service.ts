import { randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { FAMILY_CODE_DAYS, FAMILY_CODE_LENGTH, FAMILY_CODE_LETTERS, type FamilyChildView, type FamilyJoinPreview, type FamilyNewCode } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { sha256 } from '../common/crypto.util';
import { AppError } from '../common/errors/app-error';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { FamilyMailService } from './family-mail.service';
import { familyPlaces, familyStanding, type FamilyStanding } from './family-plan.util';
import { istDate } from './plan-reminder.util';
import { hasTimeLeft, lockStudent, readOwnPlan, refreshStudyPlan } from './student-plan.util';
import { StudentSubscriptionsService } from './student-subscriptions.service';

const DAY_MS = 86_400_000;
const HOUR_SECONDS = 3600;
const TRIES_PER_HOUR = 10;
const ASKS_PER_DAY = 5;

type Lang = 'hi' | 'en';
const say = (lang: Lang) => (hi: string, en: string) => (lang === 'hi' ? hi : en);
type RemovedBy = 'PARENT' | 'STAFF';

/** Who is on a Family plan (SS-03): joining with a code, asking to join, and
 *  leaving. The plan itself stays the holder's, so paying, renewing and
 *  refunds need nothing here. */
@Injectable()
export class FamilyPlansService {
  private readonly logger = new Logger(FamilyPlansService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly subscriptions: StudentSubscriptionsService,
    private readonly mail: FamilyMailService,
  ) {}

  // ── The child's side ───────────────────────────────────────────────────

  async mine(actor: Principal): Promise<FamilyChildView> {
    this.assertStudent(actor);
    const [place, request] = await Promise.all([
      this.prisma.studentFamilyMember.findFirst({ where: { userId: actor.userId, removedAt: null }, select: { family: { select: { holderId: true } } } }),
      this.prisma.studentFamilyRequest.findFirst({ where: { userId: actor.userId, answeredAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } }),
    ]);
    const inFamily = Boolean(place && running(await this.standing(place.family.holderId)));
    return { inFamily, request: request && !inFamily ? { sentTo: request.parentEmail, expiresAt: request.expiresAt.toISOString() } : null };
  }

  /** What joining would mean, before the child says yes. The code stays unused. */
  async preview(actor: Principal, code: string): Promise<FamilyJoinPreview> {
    const lang = await this.langOf(actor);
    await this.countTry(actor.userId);
    const invite = await this.openInvite(code, lang);
    const standing = await this.standing(invite.family.holderId);
    await this.prisma.$transaction((tx) => this.assertCanJoin(tx, actor.userId, invite.familyId, lang));
    const own = await readOwnPlan(this.prisma, actor.userId);
    const live = own?.currentPeriodEnd && own.plan.priceMonthlyMinor > 0 && hasTimeLeft(own) ? own : null;
    return { startsAt: standing.startsAt?.toISOString() ?? null, endsAt: standing.endsAt!.toISOString(), ownPlanUntil: live?.currentPeriodEnd?.toISOString() ?? null, stopsAutopay: Boolean(live?.razorpaySubscriptionId) };
  }

  async join(actor: Principal, code: string): Promise<{ joined: true }> {
    const lang = await this.langOf(actor);
    await this.countTry(actor.userId);
    const invite = await this.openInvite(code, lang);
    await this.standing(invite.family.holderId); // a plan that was waiting starts first
    await this.add(actor.userId, invite.familyId, lang, 'CODE', async (tx) => {
      const used = await tx.studentFamilyInvite.updateMany({ where: { id: invite.id, usedAt: null, cancelledAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (!used.count) throw badCode(lang);
    });
    return { joined: true };
  }

  /** The answer is the same whether or not that person has a Family plan. */
  async ask(actor: Principal, parentEmail: string): Promise<FamilyChildView> {
    const lang = await this.langOf(actor);
    const t = say(lang);
    if ((await this.mine(actor)).inFamily) throw AppError.conflict(t('आप पहले से एक परिवार प्लान पर हैं।', 'You’re already on a Family plan.'));
    if (!(await this.redis.allow(`family-ask:${actor.userId}`, ASKS_PER_DAY, 86_400))) throw AppError.conflict(t('आज के लिए इतने ही अनुरोध भेजे जा सकते हैं। कल फिर कोशिश करें।', 'You’ve sent the most requests allowed in a day. Try again tomorrow.'));
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.studentFamilyRequest.updateMany({ where: { userId: actor.userId, answeredAt: null }, data: { answeredAt: now } }),
      this.prisma.studentFamilyRequest.create({ data: { userId: actor.userId, parentEmail, expiresAt: new Date(now.getTime() + FAMILY_CODE_DAYS * DAY_MS) } }),
    ]);
    // Later, so the time the answer takes gives nothing away either.
    void this.tellParent(actor.userId, parentEmail).catch((e: Error) => this.logger.error(`Family request not sent: ${e.message}`));
    return this.mine(actor);
  }

  private async tellParent(userId: string, parentEmail: string) {
    const families = await this.prisma.studentFamily.findMany({ where: managedBy(parentEmail), select: { id: true, holderId: true } });
    const open: string[] = [];
    for (const f of families) if (running(await this.standing(f.holderId))) open.push(f.id);
    if (!open.length || !(await this.redis.allow(`family-asked:${parentEmail}`, ASKS_PER_DAY, 86_400))) return;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    await this.mail.asked(open.slice(0, 1), user?.displayName ?? null);
  }

  // ── The parent's side, called once their emailed code has been checked ──

  /** Makes a code for one more child. An earlier one stops working, so a
   *  family never has two that could both be used. */
  async newCode(familyId: string, lang: Lang): Promise<FamilyNewCode> {
    const code = Array.from({ length: FAMILY_CODE_LENGTH }, () => FAMILY_CODE_LETTERS[randomInt(FAMILY_CODE_LETTERS.length)]).join('');
    const expiresAt = new Date(Date.now() + FAMILY_CODE_DAYS * DAY_MS);
    const { holderId } = await this.prisma.studentFamily.findUniqueOrThrow({ where: { id: familyId }, select: { holderId: true } });
    await this.standing(holderId);
    await this.prisma.$transaction(async (tx) => {
      await this.assertRoom(tx, familyId, lang);
      await tx.studentFamilyInvite.updateMany({ where: { familyId, usedAt: null, cancelledAt: null }, data: { cancelledAt: new Date() } });
      await tx.studentFamilyInvite.create({ data: { familyId, codeHash: sha256(code), expiresAt } });
    });
    await this.record(null, 'student_plan.family_code_made', holderId, { familyId, endsAt: expiresAt, byParent: true });
    return { code, expiresAt: expiresAt.toISOString() };
  }

  async approve(familyId: string, requestId: string, parentEmail: string, lang: Lang): Promise<void> {
    const open = { id: requestId, parentEmail, answeredAt: null, expiresAt: { gt: new Date() } };
    const request = await this.prisma.studentFamilyRequest.findFirst({ where: open, select: { userId: true } });
    const gone = () => AppError.notFound(say(lang)('यह अनुरोध अब खुला नहीं है।', 'This request is no longer open.'));
    if (!request) throw gone();
    const { holderId } = await this.prisma.studentFamily.findUniqueOrThrow({ where: { id: familyId }, select: { holderId: true } });
    await this.standing(holderId);
    await this.add(request.userId, familyId, lang, 'REQUEST', async (tx) => {
      if (!(await tx.studentFamilyRequest.updateMany({ where: open, data: { answeredAt: new Date() } })).count) throw gone();
    });
  }

  async decline(requestId: string, parentEmail: string): Promise<void> {
    await this.prisma.studentFamilyRequest.updateMany({ where: { id: requestId, parentEmail, answeredAt: null }, data: { answeredAt: new Date() } });
  }

  /** Takes a child off the plan. Their place stays taken for 30 days. The child
   *  the plan was bought for can't be removed: the plan is on their account. */
  async remove(familyId: string, memberId: string, by: { as: RemovedBy; actor?: Principal; reason?: string }, lang: Lang): Promise<void> {
    const t = say(lang);
    const member = await this.prisma.studentFamilyMember.findFirst({ where: { id: memberId, familyId, removedAt: null }, select: { userId: true, family: { select: { holderId: true } } } });
    if (!member) throw AppError.notFound(t('यह बच्चा अब इस प्लान पर नहीं है।', 'This child is no longer on the plan.'));
    if (member.userId === member.family.holderId) throw AppError.conflict(t('प्लान इसी बच्चे के खाते पर लिया गया है, इसलिए इन्हें हटाया नहीं जा सकता।', 'The plan was bought on this child’s account, so they can’t be removed.'));
    const removed = await this.prisma.studentFamilyMember.updateMany({ where: { id: memberId, removedAt: null }, data: { removedAt: new Date(), removedBy: by.as } });
    if (!removed.count) return;
    await this.record(by.actor ?? null, 'student_plan.family_removed', member.userId, { familyId, ...(by.as === 'PARENT' ? { byParent: true } : {}), ...(by.reason ? { reason: by.reason } : {}) });
    await this.tell(member.userId, {
      titleHi: 'आप अब परिवार प्लान पर नहीं हैं', titleEn: 'You’re no longer on the Family plan',
      bodyHi: 'आपका स्टडी प्लान और पुराना काम सुरक्षित है। आगे पढ़ने के लिए आप अपना प्लान ले सकते हैं।', bodyEn: 'Your study plan and earlier work are safe. To carry on, you can choose a plan of your own.',
    });
  }

  /** The parent gets the link to their page. */
  tellManager(holderId: string): Promise<void> {
    return this.mail.paid(holderId);
  }

  /** Where a family's plan stands today. Starts one that was waiting. */
  async standing(holderId: string): Promise<FamilyStanding> {
    await readOwnPlan(this.prisma, holderId);
    return familyStanding(this.prisma, holderId);
  }

  // ── Shared ─────────────────────────────────────────────────────────────

  /** The one way onto a plan. The lock on the family's row makes two children
   *  joining at the same moment wait for each other. */
  private async add(userId: string, familyId: string, lang: Lang, via: 'CODE' | 'REQUEST', claim: (tx: Prisma.TransactionClient) => Promise<void>) {
    await readOwnPlan(this.prisma, userId);
    const standing = await this.prisma.$transaction(async (tx) => {
      await lockStudent(tx, userId);
      const { standing, oldPlace } = await this.assertCanJoin(tx, userId, familyId, lang);
      await claim(tx);
      if (oldPlace) await tx.studentFamilyMember.update({ where: { id: oldPlace }, data: { removedAt: new Date(), removedBy: 'MOVED' } });
      await tx.studentFamilyMember.create({ data: { familyId, userId } });
      await tx.studentFamilyRequest.updateMany({ where: { userId, answeredAt: null }, data: { answeredAt: new Date() } });
      return standing;
    });
    await this.record(null, 'student_plan.family_joined', userId, { familyId, via, endsAt: standing.endsAt, ...(via === 'REQUEST' ? { byParent: true } : {}) }, via === 'CODE' ? userId : null);
    // From here the child is on the plan. Nothing below may undo that.
    try {
      const own = await this.prisma.studentSubscription.findUnique({ where: { userId } });
      if (own?.razorpaySubscriptionId && own.status !== 'CANCELED') await this.subscriptions.turnAutopayOff(own);
      await refreshStudyPlan(this.prisma, { userId, examAccess: standing.examAccess });
      await this.tell(userId, {
        titleHi: 'आप परिवार प्लान पर हैं', titleEn: 'You’re on a Family plan',
        bodyHi: `यह प्लान ${istDate(standing.endsAt!, 'hi')} तक चलेगा। आपका खाता और आपकी सीमा आपकी अपनी है।`, bodyEn: `It runs until ${istDate(standing.endsAt!, 'en')}. Your account and your limits are your own.`,
      });
    } catch (e) {
      this.logger.error(`After ${userId} joined a family: ${(e as Error).message}`);
    }
  }

  /** Locks the family's row until the transaction ends. */
  private async assertRoom(tx: Prisma.TransactionClient, familyId: string, lang: Lang): Promise<FamilyStanding> {
    const t = say(lang);
    await tx.$queryRaw`SELECT id FROM student_families WHERE id = ${familyId} FOR UPDATE`;
    const family = await tx.studentFamily.findUniqueOrThrow({ where: { id: familyId }, include: { members: { select: { removedAt: true } } } });
    const standing = await familyStanding(tx, family.holderId);
    if (!running(standing)) throw AppError.conflict(t('यह परिवार प्लान खत्म हो चुका है। बच्चा जोड़ने से पहले इसे फिर से लें।', 'This Family plan has ended. Renew it before adding a child.'));
    const places = familyPlaces(family, standing.plan!, family.members);
    if (places.left > 0) return standing;
    throw AppError.conflict(places.nextPlaceAt
      ? t(`इस प्लान पर अभी जगह नहीं है। हटाए गए बच्चे की जगह ${istDate(places.nextPlaceAt, 'hi')} को खुलेगी।`, `There’s no place on this plan now. A removed child’s place opens on ${istDate(places.nextPlaceAt, 'en')}.`)
      : t(`इस प्लान पर ${places.max} बच्चे ही हो सकते हैं, और सभी जगहें भर गई हैं।`, `This plan is for up to ${places.max} children, and every place is taken.`));
  }

  private async assertCanJoin(tx: Prisma.TransactionClient, userId: string, familyId: string, lang: Lang): Promise<{ standing: FamilyStanding; oldPlace: string | null }> {
    const t = say(lang);
    const student = await tx.user.findFirst({ where: { id: userId, kind: 'STUDENT', status: 'ACTIVE', deletedAt: null }, select: { id: true } });
    if (!student) throw AppError.notFound(t('यह छात्र खाता अब चालू नहीं है।', 'This student account is no longer active.'));
    const place = await tx.studentFamilyMember.findFirst({ where: { userId, removedAt: null }, select: { id: true, familyId: true, family: { select: { holderId: true } } } });
    if (place?.familyId === familyId) throw AppError.conflict(t('यह बच्चा पहले से इस प्लान पर है।', 'This child is already on this plan.'));
    if (place && (await familyStanding(tx, place.family.holderId)).state !== 'ENDED') throw AppError.conflict(t('एक बच्चा एक समय में एक ही परिवार प्लान पर हो सकता है।', 'A child can be on one Family plan at a time.'));
    return { standing: await this.assertRoom(tx, familyId, lang), oldPlace: place?.id ?? null };
  }

  private async openInvite(code: string, lang: Lang) {
    const invite = await this.prisma.studentFamilyInvite.findUnique({ where: { codeHash: sha256(code) }, include: { family: { select: { holderId: true } } } });
    if (!invite || invite.usedAt || invite.cancelledAt || invite.expiresAt <= new Date()) throw badCode(lang);
    return invite;
  }

  private async countTry(userId: string) {
    if (!(await this.redis.allow(`family-code:${userId}`, TRIES_PER_HOUR, HOUR_SECONDS))) throw AppError.otpTooManyAttempts();
  }

  private assertStudent(actor: Principal) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
  }

  private async langOf(actor: Principal): Promise<Lang> {
    this.assertStudent(actor);
    return (await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { locale: true } }))?.locale === 'hi' ? 'hi' : 'en';
  }

  private record(actor: Principal | null, action: string, targetId: string, after: object, actorUserId: string | null = actor?.userId ?? null) {
    return this.audit.record({ actorUserId, ...(actor ? { actorRole: actor.roleKeys.join(',') } : {}), action, targetType: 'User', targetId, result: 'SUCCESS', after });
  }

  private tell(userId: string, text: { titleHi: string; titleEn: string; bodyHi: string; bodyEn: string }) {
    return this.notifications.emit({ userId, category: 'COURSE_ACCESS', ...text });
  }
}

/** Paid time is left, or paid for and about to start. */
export const running = (s: FamilyStanding) => s.state === 'ACTIVE' || s.state === 'WAITING';

/** Used, expired, replaced and made-up codes all get the same answer. */
const badCode = (lang: Lang) => AppError.notFound(say(lang)('यह कोड काम नहीं करता। शायद इसका इस्तेमाल हो चुका है या यह पुराना है। अपने अभिभावक से नया कोड माँगें।', 'This code doesn’t work. It may be used or too old. Ask your parent for a new one.'));

/** Families this email runs: a parent's, or an adult student's own. */
export const managedBy = (email: string): Prisma.StudentFamilyWhereInput => ({
  OR: [{ managerEmail: email }, { holder: { email, emailVerified: true, studentProfile: { isMinor: false } } }],
});
