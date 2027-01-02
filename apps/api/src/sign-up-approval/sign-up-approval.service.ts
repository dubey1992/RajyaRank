import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import { SIGN_UP_APPROVALS_PAGE, type MyApproval, type SignUpApprovalCounts, type SignUpApprovalLink, type SignUpApprovalRow, type SignUpApprovalsPage, type SignUpApprovalsQuery } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { startFreeDays } from '../billing/student-plan-access';
import { AppError } from '../common/errors/app-error';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { newSignUpEmail, signUpApprovedEmail, waitingSignUpsEmail, waitingSignUpsTitle } from '../notifications/email-templates/sign-up-approval';
import { NotificationService } from '../notifications/notification.service';
import { PushService } from '../notifications/push.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { openEveryoneWaiting } from './sign-up-approval.util';

const SWITCH = 'student_sign_up_approval';
const SWEEP_MS = 5 * 60_000;
const REMIND_HOUR = 9; // India
const REMIND_AFTER_MS = 12 * 3_600_000;
const IST_MS = 5.5 * 3_600_000;
const TITLE = { titleHi: 'नया स्टूडेंट अप्रूवल के इंतज़ार में', titleEn: 'New student waiting for approval' };

/** Approval of new student sign-ups. See docs/sign-up-approval.md. */
@Injectable()
export class SignUpApprovalService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('SignUpApproval');
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    private readonly notifications: NotificationService,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep().catch((e: Error) => this.logger.error(`Waiting sign-ups were not checked: ${e.message}`)), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ── The student ──

  /** Null for everyone who can use RajyaRank. */
  async mine(userId: string): Promise<MyApproval | null> {
    const row = await this.prisma.studentSignUpApproval.findUnique({ where: { userId } });
    if (!row || row.status === 'APPROVED') return null;
    if (row.status === 'WAITING' && !(await this.features.isOn(SWITCH))) return null;
    return { status: row.status, requestedAt: row.requestedAt.toISOString(), contactPhone: row.contactPhone };
  }

  /** Kept apart from User.phone, which can sign in: nobody checked this one.
   *  Does nothing once the student is no longer waiting. */
  async saveContact(userId: string, phone: string): Promise<{ approval: MyApproval | null }> {
    const first = await this.prisma.studentSignUpApproval.updateMany({ where: { userId, status: 'WAITING', contactPhone: null }, data: { contactPhone: phone } });
    if (first.count) this.later(this.tellNumberAdded(userId));
    else await this.prisma.studentSignUpApproval.updateMany({ where: { userId, status: 'WAITING' }, data: { contactPhone: phone } });
    return { approval: await this.mine(userId) };
  }

  /** Never holds up or fails the sign-up. */
  signedUp(user: { id: string; displayName: string | null }): void {
    const url = this.listUrl();
    this.later(
      this.notifications.tellSuperAdmins({
        category: 'SECURITY', ...TITLE,
        bodyHi: user.displayName ?? 'एक नए छात्र ने साइन अप किया है।', bodyEn: user.displayName ?? 'A new student signed up.',
        url, email: (locale) => newSignUpEmail(locale, user.displayName, url),
      }),
    );
  }

  private async tellNumberAdded(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    await this.notifications.tellSuperAdmins({
      category: 'SECURITY', titleHi: 'इंतज़ार कर रहे स्टूडेंट ने अपना नंबर दिया', titleEn: 'A waiting student left their number',
      bodyHi: user?.displayName ?? 'नंबर लिस्ट में है।', bodyEn: user?.displayName ?? 'The number is in the list.', url: this.listUrl(),
    });
  }

  private later(work: Promise<unknown>): void {
    work.catch((e: Error) => this.logger.error(`A sign-up message was not sent: ${e.message}`));
  }

  /** The admin site adds the reader's language. */
  private listUrl = () => `${this.env.ADMIN_PUBLIC_URL}/admin/sign-up-approvals`;

  // ── Super Admin ──

  async counts(): Promise<SignUpApprovalCounts> {
    const of = (status: 'WAITING' | 'REJECTED') => this.prisma.studentSignUpApproval.count({ where: { status, user: { deletedAt: null } } });
    const [switchedOn, waiting, rejected] = await Promise.all([this.features.isOn(SWITCH), of('WAITING'), of('REJECTED')]);
    return { switchedOn, waiting, rejected };
  }

  async list({ status, how, link, q, skip }: SignUpApprovalsQuery): Promise<SignUpApprovalsPage> {
    const text = { contains: q, mode: 'insensitive' as const };
    const digits = q?.replace(/[\s\-()]/g, '').replace(/^\+91/, '');
    const where: Prisma.StudentSignUpApprovalWhereInput = {
      status,
      ...(link ? { decidedHow: 'INSTITUTE_LINK' } : how ? { decidedHow: how } : {}),
      user: { deletedAt: null, ...(link ? { referredByOrgId: link } : {}) },
      ...(q
        ? { OR: [{ user: { displayName: text } }, { user: { email: text } }, { user: { studentProfile: { signInEmail: text } } }, ...(digits ? [{ contactPhone: { contains: digits } }, { user: { phone: { contains: digits } } }] : [])] }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.studentSignUpApproval.findMany({
        where,
        orderBy: status === 'WAITING' ? [{ requestedAt: 'asc' }, { userId: 'asc' }] : [{ decidedAt: 'desc' }, { userId: 'asc' }],
        skip,
        take: SIGN_UP_APPROVALS_PAGE,
        include: {
          user: {
            select: {
              displayName: true, email: true, phone: true, phoneVerified: true, passwordHash: true, org: { select: { name: true } }, referredByOrg: { select: { name: true } },
              identities: { select: { provider: true } }, studentProfile: { select: { signInEmail: true } },
            },
          },
        },
      }),
      this.prisma.studentSignUpApproval.count({ where }),
    ]);
    const deciders = [...new Set(rows.flatMap((r) => r.decidedBy ?? []))];
    const names = new Map((deciders.length ? await this.prisma.user.findMany({ where: { id: { in: deciders } }, select: { id: true, displayName: true } }) : []).map((u) => [u.id, u.displayName]));
    return {
      total,
      rows: rows.map(({ user, ...r }): SignUpApprovalRow => ({
        userId: r.userId,
        name: user.displayName,
        phone: r.contactPhone ?? user.phone,
        email: user.email ?? user.studentProfile?.signInEmail ?? null,
        signedUpWith: user.studentProfile?.signInEmail
          ? 'PARENT_EMAIL'
          : user.identities.some((i) => i.provider === 'GOOGLE')
            ? 'GOOGLE'
            : user.phone && user.phoneVerified
              ? 'PHONE'
              : user.passwordHash
                ? 'PASSWORD'
                : 'EMAIL_CODE',
        instituteName: user.referredByOrg?.name ?? user.org?.name ?? null,
        status: r.status,
        requestedAt: r.requestedAt.toISOString(),
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decidedByName: (r.decidedBy && names.get(r.decidedBy)) || null,
        how: r.decidedHow,
        note: r.note,
      })),
    };
  }

  /** The busiest link of the last week first: one that is being passed around
   *  shows up at the top. */
  async links(now = new Date()): Promise<SignUpApprovalLink[]> {
    const count = (since?: Date) =>
      this.prisma.user.groupBy({
        by: ['referredByOrgId'],
        where: { deletedAt: null, referredByOrgId: { not: null }, signUpApproval: { status: 'APPROVED', decidedHow: 'INSTITUTE_LINK', ...(since ? { requestedAt: { gte: since } } : {}) } },
        _count: { _all: true },
      });
    const [all, week] = await Promise.all([count(), count(new Date(now.getTime() - 7 * 86_400_000))]);
    const names = new Map((await this.prisma.organization.findMany({ where: { id: { in: all.flatMap((r) => r.referredByOrgId ?? []) } }, select: { id: true, name: true } })).map((o) => [o.id, o.name]));
    const recent = new Map(week.map((r) => [r.referredByOrgId, r._count._all]));
    return all
      .map((r) => ({ instituteId: r.referredByOrgId!, name: names.get(r.referredByOrgId!) ?? '', total: r._count._all, lastSevenDays: recent.get(r.referredByOrgId) ?? 0 }))
      .sort((a, b) => b.lastSevenDays - a.lastSevenDays || b.total - a.total || a.name.localeCompare(b.name));
  }

  async sendTest(userId: string, endpoint: string): Promise<{ sent: boolean }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { locale: true } });
    const payload = user.locale === 'hi'
      ? { title: 'टेस्ट सूचना', body: 'नए साइन अप की सूचनाएँ इस फ़ोन पर ऐसे ही आएँगी।' }
      : { title: 'Test notification', body: 'Notices about new sign-ups will look like this on this phone.' };
    return { sent: (await this.push.sendToUser(userId, { ...payload, url: this.listUrl() }, endpoint)) > 0 };
  }

  async approve(actor: Principal, userId: string): Promise<{ status: 'APPROVED' }> {
    if (!(await this.decide(actor, userId, ['WAITING', 'REJECTED'], { status: 'APPROVED' }))) return { status: 'APPROVED' };
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { orgId: true, displayName: true, studentProfile: { select: { signInEmail: true } } } });
    if (!user.orgId && (await this.features.isOn('one_student_plan'))) await startFreeDays(this.prisma, [userId]);
    this.later(
      this.notifications.emit({
        userId, category: 'SECURITY',
        titleHi: 'आपका खाता चालू हो गया है, अब साइन इन करें', titleEn: 'Your account is open, you can sign in now',
        url: `${this.env.WEB_PUBLIC_URL}/login`,
        emailWithoutOwn: user.studentProfile?.signInEmail ?? undefined,
        email: (locale) => signUpApprovedEmail(locale, user.displayName, `${this.env.WEB_PUBLIC_URL}/${locale}/login`),
      }),
    );
    return { status: 'APPROVED' };
  }

  /** The student isn't told; their screen says it. */
  async reject(actor: Principal, userId: string, note?: string): Promise<{ status: 'REJECTED' }> {
    await this.decide(actor, userId, ['WAITING'], { status: 'REJECTED', note: note || null });
    return { status: 'REJECTED' };
  }

  /** False when it was already decided this way, so a second click sends
   *  nothing. The cached sign-in is dropped in the same write. */
  private async decide(actor: Principal, userId: string, from: ('WAITING' | 'REJECTED')[], to: { status: 'APPROVED' | 'REJECTED'; note?: string | null }): Promise<boolean> {
    const changed = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.studentSignUpApproval.updateMany({
        where: { userId, status: { in: from }, user: { deletedAt: null } },
        data: { ...to, decidedAt: new Date(), decidedBy: actor.userId, decidedHow: 'ADMIN' },
      });
      if (count) await tx.user.update({ where: { id: userId }, data: { permVersion: { increment: 1 } } });
      return count > 0;
    });
    if (!changed) {
      const now = await this.prisma.studentSignUpApproval.findFirst({ where: { userId, user: { deletedAt: null } }, select: { status: true } });
      if (!now) throw AppError.notFound('Sign-up not found.');
      if (now.status !== to.status) throw AppError.conflict('Someone has already decided this sign-up. Reload the list.');
      return false;
    }
    await this.audit.record({
      actorUserId: actor.userId, actorRole: actor.roleKeys.join(','), action: to.status === 'APPROVED' ? 'sign_up_approval.approved' : 'sign_up_approval.rejected',
      targetType: 'User', targetId: userId, result: 'SUCCESS', after: { how: 'ADMIN', ...(to.note ? { note: to.note } : {}) },
    });
    return true;
  }

  /** An institute added a waiting student, or a Super Admin linked one. The
   *  caller drops the cached sign-in. A rejected student stays rejected. */
  async settle(actor: Principal, userId: string, how: 'ADMIN' | 'INSTITUTE'): Promise<void> {
    const { count } = await this.prisma.studentSignUpApproval.updateMany({ where: { userId, status: 'WAITING' }, data: { status: 'APPROVED', decidedAt: new Date(), decidedBy: actor.userId, decidedHow: how } });
    if (count) await this.audit.record({ actorUserId: actor.userId, actorRole: actor.roleKeys.join(','), action: 'sign_up_approval.approved', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { how } });
  }

  // ── Every five minutes ──

  async sweep(now = new Date()): Promise<void> {
    if (!(await this.features.isOn(SWITCH))) {
      // Another copy of the API can still see the switch on for 15 seconds after
      // it goes off, and off for 15 seconds after it goes on.
      await openEveryoneWaiting(this.prisma, null, 60);
      return;
    }
    const india = new Date(now.getTime() + IST_MS);
    if (india.getUTCHours() !== REMIND_HOUR) return;
    if (!(await this.redis.client.set(`rr:sign-up-approval:reminder:${india.toISOString().slice(0, 10)}`, '1', 'EX', 2 * 86_400, 'NX'))) return;
    const count = await this.prisma.studentSignUpApproval.count({ where: { status: 'WAITING', requestedAt: { lt: new Date(now.getTime() - REMIND_AFTER_MS) }, user: { deletedAt: null } } });
    if (!count) return;
    const url = this.listUrl();
    await this.notifications.tellSuperAdmins({
      category: 'SECURITY', titleHi: waitingSignUpsTitle('hi', count), titleEn: waitingSignUpsTitle('en', count),
      bodyHi: 'वे 12 घंटे से ज़्यादा समय से इंतज़ार कर रहे हैं।', bodyEn: 'They have waited for more than 12 hours.',
      url, email: (locale) => waitingSignUpsEmail(locale, count, url),
    });
  }
}
