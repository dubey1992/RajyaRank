import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import { PLAN_MONTHS, planPriceMinor, type AskParentToPay, type ConfirmParentPayment, type ParentPaymentCheckout, type ParentPaymentRequestView, type ParentPaymentView, type PlanChoice, type PlanMonths, type PlanSubject } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { StudentPlanPurchasesService } from '../billing/student-plan-purchases.service';
import { provenEmail } from '../billing/family-plan.util';
import { choiceName, hasTimeLeft, planTitle, readOwnPlan } from '../billing/student-plan.util';
import { StudentSubscriptionsService } from '../billing/student-subscriptions.service';
import { AppError } from '../common/errors/app-error';
import { randomToken, sha256 } from '../common/crypto.util';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { parentPaymentEmail } from '../notifications/email-templates/payments';
import { NotificationService } from '../notifications/notification.service';
import { NotifierService } from '../notifications/notifier.service';
import { PaymentsService, parentLinkKey } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { firstNameOf, parentMustPay } from '../student/parent-consent.util';

const DAY_MS = 86_400_000;
const LINK_DAYS = 7;
const LINKS_PER_DAY = 5;

const LINK_INCLUDE = {
  product: true,
  plan: true,
  checkouts: { where: { startedAt: { not: null } }, select: { id: true } },
  purchases: { select: { order: { select: { id: true, status: true, providerOrderId: true } } } },
  user: {
    select: {
      displayName: true, orgId: true, status: true, deletedAt: true,
      studentProfile: { select: { parentConsent: { select: { parentEmail: true, verifiedBy: true, otpVerifiedAt: true, revokedAt: true } } } },
    },
  },
} satisfies Prisma.ParentPaymentLinkInclude;
type Link = Prisma.ParentPaymentLinkGetPayload<{ include: typeof LINK_INCLUDE }>;

/**
 * A student under 18 picks something to buy and their parent pays for it from
 * an emailed link (SS-02). The order or plan checkout is the usual one, made on
 * the child's account when the parent presses Pay. See docs/parent-payments.md.
 */
@Injectable()
export class ParentPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly plans: StudentSubscriptionsService,
    private readonly planPurchases: StudentPlanPurchasesService,
    private readonly notifier: NotifierService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  // ── The child ──────────────────────────────────────────────────────────

  async ask(actor: Principal, dto: AskParentToPay): Promise<ParentPaymentRequestView> {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    if (!(await parentMustPay(this.prisma, this.features, actor.userId))) {
      throw AppError.conflict('You can pay for this yourself. Reload the page and try again.');
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { locale: true, ...LINK_INCLUDE.user.select } });
    const locale = user.locale === 'hi' ? 'hi' : 'en';
    const email = provenEmail(user.studentProfile?.parentConsent);
    if (!email) throw AppError.parentConsentRequired(locale === 'hi');

    if ('billingCycle' in dto) await this.plans.assertOldWayOpen(actor.userId);
    const item = await this.price(actor, dto);
    if (item.amountMinor <= 0) throw AppError.conflict('This is free, so nobody needs to pay.');
    const now = new Date();
    const sentToday = await this.prisma.parentPaymentLink.count({ where: { userId: actor.userId, createdAt: { gt: new Date(now.getTime() - DAY_MS) } } });
    if (sentToday >= LINKS_PER_DAY) {
      throw AppError.conflict(locale === 'hi' ? 'आज के लिए इतने ही लिंक भेजे जा सकते हैं। कल फिर कोशिश करें।' : 'You’ve sent the most links allowed in a day. Try again tomorrow.');
    }

    const { token, link, same } = await this.newLink(actor.userId, dto, item);
    // After "#", so the token never reaches a server log or another site.
    const { subject, html } = parentPaymentEmail(locale, {
      childFirstName: firstNameOf(user.displayName),
      title: locale === 'hi' ? item.titleHi : item.titleEn,
      amountMinor: item.amountMinor,
      billingCycle: link.billingCycle,
      trialDays: link.billingCycle ? (link.plan?.trialDays ?? null) : null, // a plan paid once has no trial
      days: LINK_DAYS,
      url: `${this.env.WEB_PUBLIC_URL}/${locale}/pay#${token}`,
    });
    await this.notifier.sendEmail({ to: email, subject, html, locale });
    await this.audit.record({ actorUserId: actor.userId, action: 'parent_payment.link_sent', targetType: 'ParentPaymentLink', targetId: link.id, result: 'SUCCESS', after: { ...same, ...('months' in dto ? { months: dto.months } : {}), amountMinor: item.amountMinor } });
    return requestView(link, email, item);
  }

  private async newLink(userId: string, dto: AskParentToPay, item: Priced) {
    const now = new Date();
    const token = randomToken();
    const same = 'planId' in dto ? { planId: dto.planId } : { productId: dto.productId };
    const [, link] = await this.prisma.$transaction([
      this.prisma.parentPaymentLink.updateMany({ where: { userId, ...same, cancelledAt: null }, data: { cancelledAt: now } }),
      this.prisma.parentPaymentLink.create({
        data: { ...dto, userId, tokenHash: sha256(token), amountMinor: item.amountMinor, currency: item.currency, expiresAt: new Date(now.getTime() + LINK_DAYS * DAY_MS) },
        include: LINK_INCLUDE,
      }),
    ]);
    return { token, link, same };
  }

  /** A parent renewing from the "My family" page, already proven by a code to
   *  their email. The usual link, given to them there instead of emailed. */
  async linkForRenewal(child: { userId: string; orgId?: string }, choice: PlanChoice): Promise<string> {
    const { token, link } = await this.newLink(child.userId, choice, await this.price(child, choice));
    await this.audit.record({ actorUserId: null, action: 'parent_payment.link_sent', targetType: 'ParentPaymentLink', targetId: link.id, result: 'SUCCESS', after: { planId: choice.planId, months: choice.months, amountMinor: link.amountMinor, byParent: true } });
    return token;
  }

  /** Links the parent hasn't paid yet: "Waiting for your parent". */
  async waiting(actor: Principal): Promise<ParentPaymentRequestView[]> {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const links = await this.prisma.parentPaymentLink.findMany({
      where: { userId: actor.userId, cancelledAt: null, declinedAt: null, expiresAt: { gt: new Date() } },
      include: LINK_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    if (!links.length) return [];
    const orders = await this.prisma.order.findMany({ where: { idempotencyKey: { in: links.map((l) => parentLinkKey(l.id)) } }, select: { idempotencyKey: true, status: true } });
    const byKey = new Map(orders.map((o) => [o.idempotencyKey, o]));
    const open = links.filter((l) => isOpen(l, byKey.get(parentLinkKey(l.id))));
    return Promise.all(open.map(async (l) => requestView(l, provenEmail(l.user.studentProfile?.parentConsent)!, await this.titleOf(l))));
  }

  // ── The parent, who has no account: the token is the only key ──────────

  async view(token: string): Promise<ParentPaymentView> {
    const found = await this.find(token);
    if (!found || !isOpen(found.link, found.order)) return { open: false };
    const { link, order } = found;
    let item: Priced;
    try {
      // An order already made holds its coupon, so don't count it again.
      const wanted = purchaseOf(link);
      item = await this.price({ userId: link.userId, orgId: link.user.orgId ?? undefined }, order && 'productId' in wanted ? { ...wanted, couponCode: undefined } : wanted);
    } catch (e) {
      // Already owned, no longer sold, or the coupon ran out.
      if (e instanceof AppError) return { open: false };
      throw e;
    }
    const amountMinor = order?.amountMinor ?? item.amountMinor;
    if (amountMinor <= 0) return { open: false };
    return {
      open: true,
      childFirstName: firstNameOf(link.user.displayName),
      titleHi: item.titleHi,
      titleEn: item.titleEn,
      amountMinor,
      currency: item.currency,
      billingCycle: link.billingCycle,
      trialDays: link.billingCycle ? (link.plan?.trialDays ?? null) : null, // a plan paid once has no trial
      validityDays: link.product?.validityDays ?? null,
      expiresAt: link.expiresAt.toISOString(),
      canDecline: await this.features.isOn('one_student_plan'),
      plan: link.plan && link.months
        ? {
            code: link.plan.code,
            maxChildren: link.plan.maxChildren,
            ...(await this.startOf(link)),
            priceMonthlyMinor: link.plan.priceMonthlyMinor,
            hasExams: (await this.planPurchases.choices()).length > 0,
            months: link.months as PlanMonths,
            options: PLAN_MONTHS.flatMap((months) => { const price = planPriceMinor(link.plan!, months); return price ? [{ months, amountMinor: price }] : []; }),
            examAccess: link.plan.examAccess,
            ...(await this.plans.shownLimits(link.plan)),
          }
        : null,
    };
  }

  /** Opens the payment. Pressing Pay again gives the same order. A parent may
   *  choose another length than their child did. */
  async checkout(token: string, months?: PlanMonths): Promise<ParentPaymentCheckout> {
    const view = await this.view(token);
    const found = view.open ? await this.find(token) : null;
    if (!view.open || !found) throw AppError.notFound('This link has expired.');
    const { link } = found;
    const purchase = purchaseOf(link);
    if ('months' in purchase) {
      const order = await this.payments.buyPlanForParentLink(link.userId, link.id, { ...purchase, months: months ?? purchase.months });
      return { kind: 'ORDER', providerId: order.providerOrderId!, amountMinor: order.amountMinor, currency: order.currency, razorpayKeyId: order.razorpayKeyId };
    }
    if ('planId' in purchase) {
      const made = await this.plans.openForParentLink(link.userId, link.id, purchase);
      return { kind: 'SUBSCRIPTION', providerId: made.subscriptionId, amountMinor: view.amountMinor, currency: view.currency, razorpayKeyId: made.razorpayKeyId };
    }
    const order = await this.payments.createOrderForParentLink({ userId: link.userId, orgId: link.user.orgId ?? undefined }, link.id, purchase);
    if (!order.providerOrderId) throw AppError.notFound('This link has expired.');
    return { kind: 'ORDER', providerId: order.providerOrderId, amountMinor: order.amountMinor, currency: order.currency, razorpayKeyId: order.razorpayKeyId };
  }

  /** "Not now". The child is told and can ask again; the link keeps working in
   *  case the parent changes their mind. */
  async decline(token: string): Promise<{ declined: true }> {
    const found = await this.find(token);
    if (!found || !isOpen(found.link, found.order) || !(await this.features.isOn('one_student_plan'))) throw AppError.notFound('This link has expired.');
    const { link } = found;
    const { count } = await this.prisma.parentPaymentLink.updateMany({ where: { id: link.id, declinedAt: null }, data: { declinedAt: new Date() } });
    if (!count) return { declined: true };
    await this.audit.record({ actorUserId: null, action: 'parent_payment.declined', targetType: 'ParentPaymentLink', targetId: link.id, result: 'SUCCESS' });
    await this.notifications.emit({
      userId: link.userId, category: 'PAYMENT',
      titleHi: 'आपके अभिभावक ने अभी भुगतान नहीं किया', titleEn: 'Your parent chose not to pay now',
      bodyHi: 'उन्होंने "अभी नहीं" चुना है। आपका अब तक का काम सुरक्षित है। आप उनसे बात करके बाद में फिर पूछ सकते हैं।',
      bodyEn: 'They pressed “Not now”. Your work so far is safe. You can talk to them and ask again later.',
    });
    return { declined: true };
  }

  /** The browser's word that it was paid, checked by Razorpay's signature. A
   *  link that has since closed still counts: the money has been taken. If the
   *  browser never says so, the webhook does. */
  async confirm(dto: ConfirmParentPayment): Promise<{ paid: true }> {
    const found = await this.find(dto.token);
    if (!found) throw AppError.notFound('This link has expired.');
    const { link } = found;
    // One link can have an order for each length the parent looked at.
    const order = [found.order, ...link.purchases.map((p) => p.order)].find((o) => o?.providerOrderId === dto.providerId);
    let before: { alreadyProcessed?: boolean };
    const paid = { razorpayPaymentId: dto.razorpayPaymentId, razorpaySignature: dto.razorpaySignature };
    if (order) {
      before = await this.payments.verify({ userId: link.userId }, { orderId: order.id, ...paid });
    } else {
      const checkout = await this.prisma.studentPlanCheckout.findFirst({ where: { razorpaySubscriptionId: dto.providerId, parentLinkId: link.id } });
      if (!checkout) throw AppError.notFound('Payment not found.');
      before = await this.plans.confirmPayment({ kind: 'STUDENT', userId: link.userId }, { subscriptionId: dto.providerId, ...paid });
    }
    if (!before.alreadyProcessed) {
      await this.audit.record({ actorUserId: null, action: 'parent_payment.paid', targetType: 'ParentPaymentLink', targetId: link.id, result: 'SUCCESS' });
    }
    return { paid: true };
  }

  /** The day a plan bought now would start, when the child already has one. */
  private async startOf(link: Link): Promise<{ startsAt: string | null; addsTime: boolean }> {
    const now = await readOwnPlan(this.prisma, link.userId);
    const live = now?.currentPeriodEnd && now.plan.priceMonthlyMinor > 0 && hasTimeLeft(now) ? now : null;
    return { startsAt: live?.currentPeriodEnd?.toISOString() ?? null, addsTime: Boolean(live?.months && live.planId === link.planId && live.examId === link.examId && live.subject === link.subject) };
  }

  // ── Shared ─────────────────────────────────────────────────────────────

  private async find(token: string) {
    const link = await this.prisma.parentPaymentLink.findUnique({ where: { tokenHash: sha256(token) }, include: LINK_INCLUDE });
    if (!link) return null;
    return { link, order: await this.prisma.order.findUnique({ where: { idempotencyKey: parentLinkKey(link.id) } }) };
  }

  private async titleOf(link: Link): Promise<Titles> {
    if (!link.plan) return link.product!;
    if (!link.months) return planTitle(link.plan);
    const exam = link.examId ? await this.prisma.exam.findUnique({ where: { id: link.examId }, select: { nameHi: true, nameEn: true } }) : null;
    return planLabel(link.plan, { subject: link.subject, exam }, link.months);
  }

  /** Today's price, or the reason this child can't have the item. */
  private async price(child: Pick<Principal, 'userId' | 'orgId'>, dto: AskParentToPay): Promise<Priced> {
    if ('planId' in dto) {
      await this.features.assertOn('self_learning', { userId: child.userId, orgId: child.orgId, kind: 'STUDENT' });
      if ('months' in dto) {
        const quote = await this.planPurchases.quote(child.userId, dto);
        return { ...planLabel(quote.plan, { subject: quote.subject, exam: quote.exam }, dto.months), amountMinor: quote.amountMinor, currency: 'INR' };
      }
      const { plan, amountMinor } = await this.plans.quote(child.userId, dto);
      return { ...planTitle(plan), amountMinor, currency: 'INR' };
    }
    const { product, amountMinor } = await this.payments.quote(child, dto);
    return { titleHi: product.titleHi, titleEn: product.titleEn, amountMinor, currency: product.currency };
  }
}

interface Titles { titleHi: string; titleEn: string }
interface Priced extends Titles { amountMinor: number; currency: string }

/** "Subject plan (Maths), 3 months". */
function planLabel(plan: { nameHi: string; nameEn: string }, choice: Parameters<typeof choiceName>[0], months: number): Titles {
  const { titleHi, titleEn } = planTitle(plan);
  const { hi, en } = choiceName(choice);
  return { titleHi: `${titleHi}${hi ? ` (${hi})` : ''}, ${months} महीने`, titleEn: `${titleEn}${en ? ` (${en})` : ''}, ${months} ${months === 1 ? 'month' : 'months'}` };
}

function isOpen(link: Link, order: { status: string } | null | undefined): boolean {
  const paid = link.checkouts.length > 0 || [order, ...link.purchases.map((p) => p.order)].some((o) => o && o.status !== 'CREATED' && o.status !== 'PENDING');
  const childGone = link.user.status !== 'ACTIVE' || !!link.user.deletedAt;
  return !paid && !link.cancelledAt && link.expiresAt > new Date() && !childGone && !!provenEmail(link.user.studentProfile?.parentConsent);
}

function purchaseOf(link: Link): AskParentToPay {
  if (link.planId && link.months) return planChoiceOf(link);
  if (link.planId) return { planId: link.planId, billingCycle: link.billingCycle! };
  return { productId: link.productId!, couponCode: link.couponCode ?? undefined, accessCode: link.accessCode ?? undefined };
}

function planChoiceOf(link: Link): PlanChoice {
  return { planId: link.planId!, months: link.months as PlanMonths, examId: link.examId ?? undefined, subject: (link.subject as PlanSubject | null) ?? undefined };
}

function requestView(link: Link, sentTo: string, title: Titles): ParentPaymentRequestView {
  return {
    productId: link.productId,
    planId: link.planId,
    billingCycle: link.billingCycle,
    months: link.months,
    examId: link.examId,
    subject: link.subject,
    titleHi: title.titleHi,
    titleEn: title.titleEn,
    amountMinor: link.amountMinor,
    currency: link.currency,
    sentTo,
    expiresAt: link.expiresAt.toISOString(),
  };
}
