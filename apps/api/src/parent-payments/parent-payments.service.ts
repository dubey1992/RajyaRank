import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { AskParentToPay, ConfirmParentPayment, ParentPaymentCheckout, ParentPaymentRequestView, ParentPaymentView } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { StudentSubscriptionsService } from '../billing/student-subscriptions.service';
import { AppError } from '../common/errors/app-error';
import { randomToken, sha256 } from '../common/crypto.util';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { parentPaymentEmail } from '../notifications/email-templates/payments';
import { NotifierService } from '../notifications/notifier.service';
import { PaymentsService, parentLinkKey } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { parentMustPay } from '../student/parent-consent.util';

const DAY_MS = 86_400_000;
const LINK_DAYS = 7;
const LINKS_PER_DAY = 5;

const LINK_INCLUDE = {
  product: true,
  plan: true,
  checkouts: { where: { startedAt: { not: null } }, select: { id: true } },
  user: {
    select: {
      displayName: true, orgId: true, status: true, deletedAt: true,
      studentProfile: { select: { parentConsent: { select: { parentEmail: true, verifiedBy: true, otpVerifiedAt: true, revokedAt: true } } } },
    },
  },
} satisfies Prisma.ParentPaymentLinkInclude;
type Link = Prisma.ParentPaymentLinkGetPayload<{ include: typeof LINK_INCLUDE }>;
type Consent = NonNullable<Link['user']['studentProfile']>['parentConsent'];

/** The address a parent proved is theirs. Nothing is sent to any other. */
function provenEmail(consent: Consent | undefined): string | null {
  return consent?.verifiedBy === 'EMAIL' && consent.otpVerifiedAt && !consent.revokedAt ? consent.parentEmail : null;
}

/** The child typed this name and it goes in an email, so letters only. */
export function firstNameOf(displayName: string | null): string | null {
  return displayName?.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}]/gu, '').slice(0, 20) || null;
}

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
    private readonly notifier: NotifierService,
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

    const item = await this.price(actor, dto);
    if (item.amountMinor <= 0) throw AppError.conflict('This is free, so nobody needs to pay.');
    const now = new Date();
    const sentToday = await this.prisma.parentPaymentLink.count({ where: { userId: actor.userId, createdAt: { gt: new Date(now.getTime() - DAY_MS) } } });
    if (sentToday >= LINKS_PER_DAY) {
      throw AppError.conflict(locale === 'hi' ? 'आज के लिए इतने ही लिंक भेजे जा सकते हैं। कल फिर कोशिश करें।' : 'You’ve sent the most links allowed in a day. Try again tomorrow.');
    }

    const token = randomToken();
    const same = 'planId' in dto ? { planId: dto.planId } : { productId: dto.productId };
    const [, link] = await this.prisma.$transaction([
      this.prisma.parentPaymentLink.updateMany({ where: { userId: actor.userId, ...same, cancelledAt: null }, data: { cancelledAt: now } }),
      this.prisma.parentPaymentLink.create({
        data: { ...dto, userId: actor.userId, tokenHash: sha256(token), amountMinor: item.amountMinor, currency: item.currency, expiresAt: new Date(now.getTime() + LINK_DAYS * DAY_MS) },
        include: LINK_INCLUDE,
      }),
    ]);
    // After "#", so the token never reaches a server log or another site.
    const { subject, html } = parentPaymentEmail(locale, {
      childFirstName: firstNameOf(user.displayName),
      title: locale === 'hi' ? item.titleHi : item.titleEn,
      amountMinor: item.amountMinor,
      billingCycle: link.billingCycle,
      trialDays: link.plan?.trialDays ?? null,
      days: LINK_DAYS,
      url: `${this.env.WEB_PUBLIC_URL}/${locale}/pay#${token}`,
    });
    await this.notifier.sendEmail({ to: email, subject, html, locale });
    await this.audit.record({ actorUserId: actor.userId, action: 'parent_payment.link_sent', targetType: 'ParentPaymentLink', targetId: link.id, result: 'SUCCESS', after: { ...same, amountMinor: item.amountMinor } });
    return requestView(link, email);
  }

  /** Links the parent hasn't paid yet: "Waiting for your parent". */
  async waiting(actor: Principal): Promise<ParentPaymentRequestView[]> {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const links = await this.prisma.parentPaymentLink.findMany({
      where: { userId: actor.userId, cancelledAt: null, expiresAt: { gt: new Date() } },
      include: LINK_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    if (!links.length) return [];
    const orders = await this.prisma.order.findMany({ where: { idempotencyKey: { in: links.map((l) => parentLinkKey(l.id)) } }, select: { idempotencyKey: true, status: true } });
    const byKey = new Map(orders.map((o) => [o.idempotencyKey, o]));
    return links.filter((l) => isOpen(l, byKey.get(parentLinkKey(l.id)))).map((l) => requestView(l, provenEmail(l.user.studentProfile?.parentConsent)!));
  }

  // ── The parent, who has no account: the token is the only key ──────────

  async view(token: string): Promise<ParentPaymentView> {
    const found = await this.find(token);
    if (!found || !isOpen(found.link, found.order)) return { open: false };
    const { link, order } = found;
    let item: Priced;
    try {
      // An order already made holds its coupon, so don't count it again.
      item = await this.price({ userId: link.userId, orgId: link.user.orgId ?? undefined }, order ? { ...purchaseOf(link), couponCode: undefined } : purchaseOf(link));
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
      trialDays: link.plan?.trialDays ?? null,
      validityDays: link.product?.validityDays ?? null,
      expiresAt: link.expiresAt.toISOString(),
    };
  }

  /** Opens the payment. Pressing Pay again gives the same order. */
  async checkout(token: string): Promise<ParentPaymentCheckout> {
    const view = await this.view(token);
    const found = view.open ? await this.find(token) : null;
    if (!view.open || !found) throw AppError.notFound('This link has expired.');
    const { link } = found;
    const purchase = purchaseOf(link);
    if ('planId' in purchase) {
      const made = await this.plans.openForParentLink(link.userId, link.id, purchase);
      return { kind: 'SUBSCRIPTION', providerId: made.subscriptionId, amountMinor: view.amountMinor, currency: view.currency, razorpayKeyId: made.razorpayKeyId };
    }
    const order = await this.payments.createOrderForParentLink({ userId: link.userId, orgId: link.user.orgId ?? undefined }, link.id, purchase);
    if (!order.providerOrderId) throw AppError.notFound('This link has expired.');
    return { kind: 'ORDER', providerId: order.providerOrderId, amountMinor: order.amountMinor, currency: order.currency, razorpayKeyId: order.razorpayKeyId };
  }

  /** The browser's word that it was paid, checked by Razorpay's signature. A
   *  link that has since closed still counts: the money has been taken. If the
   *  browser never says so, the webhook does. */
  async confirm(dto: ConfirmParentPayment): Promise<{ paid: true }> {
    const found = await this.find(dto.token);
    if (!found) throw AppError.notFound('This link has expired.');
    const { link, order } = found;
    let before: { alreadyProcessed?: boolean };
    const paid = { razorpayPaymentId: dto.razorpayPaymentId, razorpaySignature: dto.razorpaySignature };
    if (order && order.providerOrderId === dto.providerId) {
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

  // ── Shared ─────────────────────────────────────────────────────────────

  private async find(token: string) {
    const link = await this.prisma.parentPaymentLink.findUnique({ where: { tokenHash: sha256(token) }, include: LINK_INCLUDE });
    if (!link) return null;
    return { link, order: await this.prisma.order.findUnique({ where: { idempotencyKey: parentLinkKey(link.id) } }) };
  }

  /** Today's price, or the reason this child can't have the item. */
  private async price(child: Pick<Principal, 'userId' | 'orgId'>, dto: AskParentToPay): Promise<Priced> {
    if ('planId' in dto) {
      await this.features.assertOn('self_learning', { userId: child.userId, orgId: child.orgId, kind: 'STUDENT' });
      const { plan, amountMinor } = await this.plans.quote(child.userId, dto);
      return { ...planTitle(plan), amountMinor, currency: 'INR' };
    }
    const { product, amountMinor } = await this.payments.quote(child, dto);
    return { titleHi: product.titleHi, titleEn: product.titleEn, amountMinor, currency: product.currency };
  }
}

/** "Class" alone tells a parent nothing. */
const planTitle = (plan: { nameHi: string; nameEn: string }) => ({ titleHi: `${plan.nameHi} प्लान`, titleEn: `${plan.nameEn} plan` });

interface Priced { titleHi: string; titleEn: string; amountMinor: number; currency: string }

function isOpen(link: Link, order: { status: string } | null | undefined): boolean {
  const paid = link.checkouts.length > 0 || (!!order && order.status !== 'CREATED' && order.status !== 'PENDING');
  const childGone = link.user.status !== 'ACTIVE' || !!link.user.deletedAt;
  return !paid && !link.cancelledAt && link.expiresAt > new Date() && !childGone && !!provenEmail(link.user.studentProfile?.parentConsent);
}

function purchaseOf(link: Link): AskParentToPay {
  if (link.planId) return { planId: link.planId, billingCycle: link.billingCycle! };
  return { productId: link.productId!, couponCode: link.couponCode ?? undefined, accessCode: link.accessCode ?? undefined };
}

function requestView(link: Link, sentTo: string): ParentPaymentRequestView {
  return {
    productId: link.productId,
    planId: link.planId,
    billingCycle: link.billingCycle,
    ...(link.plan ? planTitle(link.plan) : { titleHi: link.product!.titleHi, titleEn: link.product!.titleEn }),
    amountMinor: link.amountMinor,
    currency: link.currency,
    sentTo,
    expiresAt: link.expiresAt.toISOString(),
  };
}
