import { Injectable, Logger } from '@nestjs/common';
import type { Order, Prisma, Product, Refund } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { BuyStudentPlan, BuyStudentPlanResult, CreateOrder, CreateOrderResponse, PendingRefundView, PlanChoice, PreviewCoupon, PreviewCouponResponse, VerifyPayment } from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RazorpayService } from './razorpay.service';
import { PaymentMethodsService } from '../payment-methods/payment-methods.service';
import { EntitlementService } from './entitlement.service';
import { NotificationService } from '../notifications/notification.service';
import { paymentReceiptEmail, refundApprovedEmail, refundRejectedEmail, refundRequestReceivedEmail, refundSentEmail } from '../notifications/email-templates/payments';
import { BillingService } from '../billing/billing.service';
import { StudentSubscriptionsService } from '../billing/student-subscriptions.service';
import { StudentPlanPurchasesService, type PlanQuote } from '../billing/student-plan-purchases.service';
import { planTitle } from '../billing/student-plan.util';
import { AiCreditsService } from '../billing/ai-credits.service';
import { SettlementsService } from '../settlements/settlements.service';
import { renderOrderReceiptPdf } from '../common/pdf/pdf.util';
import { AppError } from '../common/errors/app-error';
import { MetaConversionsApiService } from '../integrations/meta-conversions-api.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { noAdTracking, parentMustPay } from '../student/parent-consent.util';

/** Browser-side identifiers threaded from the controller for a specific
 *  checkout/payment call, so the matching server-side Meta Conversions API
 *  event dedupes against the client-side fbq() report of the same action
 *  (shared eventId) and matches to the same browser (fbp/fbc). All optional
 *  — e.g. the payment webhook path has none of this, and still reports a
 *  Purchase, just with lower match quality (email/phone only). */
export interface ClientFbMeta {
  eventId?: string;
  fbp?: string;
  fbc?: string;
  clientIp?: string;
  userAgent?: string;
}

/** Whose account an order is for. Usually the signed-in student. */
type Buyer = Pick<Principal, 'userId' | 'orgId'>;

// Academic Head refund requests at or below this auto-approve; above it (or
// on an already-settled order) always escalates to Super Admin — matches the
// profit-model prototype's "separation of duties" governance note.
const REFUND_AUTO_APPROVAL_CEILING_MINOR = 200_000; // ₹2,000

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('Payments');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly razorpay: RazorpayService,
    private readonly entitlements: EntitlementService,
    private readonly notifications: NotificationService,
    private readonly billing: BillingService,
    private readonly studentSubscriptions: StudentSubscriptionsService,
    private readonly aiCredits: AiCreditsService,
    private readonly settlements: SettlementsService,
    private readonly paymentMethods: PaymentMethodsService,
    private readonly metaCapi: MetaConversionsApiService,
    private readonly features: FeatureFlagsService,
    private readonly planPurchases: StudentPlanPurchasesService,
  ) {}

  /** Public, unauthenticated listing — PUBLIC-audience only. Institute prices
   *  must never leak here; a logged-in student's institute price is resolved
   *  separately via student.service.ts's course-pricing lookup. AI_CREDIT_
   *  PACK is excluded even though it's also PUBLIC-audience (for the same
   *  "no owning institute" reason every platform-wide Plus/Pro Product is) —
   *  it's an institute staff purchase (AiCreditsController's own admin page
   *  is where it's actually bought), not something to show a student
   *  browsing the public course catalogue or pricing page. */
  async listProducts() {
    // Pro and Plus are inside the student plans once those are on.
    const oneList = await this.features.isOn('one_student_plan');
    const products = await this.prisma.product.findMany({ where: { active: true, audience: 'PUBLIC', kind: { notIn: ['AI_CREDIT_PACK', 'STUDENT_PLAN', ...(oneList ? (['SUBSCRIPTION'] as const) : [])] } }, orderBy: { priceMinor: 'asc' } });
    return products.map((p) => ({
      id: p.id,
      kind: p.kind,
      courseId: p.courseId,
      examId: p.examId,
      titleHi: p.titleHi,
      titleEn: p.titleEn,
      priceMinor: p.priceMinor,
      originalPriceMinor: p.originalPriceMinor,
      currency: p.currency,
      validityDays: p.validityDays,
      accessType: p.accessType,
      audience: p.audience,
    }));
  }

  async createOrder(principal: Principal, dto: CreateOrder, fbMeta?: ClientFbMeta): Promise<CreateOrderResponse> {
    if (principal.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return this.placeOrder(principal, dto, { fbMeta });
  }

  /** The order for a parent's payment link (SS-02). One link has one order,
   *  however often the parent opens it. */
  createOrderForParentLink(child: Buyer, linkId: string, dto: CreateOrder): Promise<CreateOrderResponse> {
    return this.placeOrder(child, { ...dto, idempotencyKey: parentLinkKey(linkId) }, { byParent: true });
  }

  /** A student plan, paid once for 1, 3 or 12 months. Only a student who ticks
   *  autopay gets a Razorpay subscription instead. */
  async buyPlan(principal: Principal, dto: BuyStudentPlan, fbMeta?: ClientFbMeta): Promise<BuyStudentPlanResult> {
    if (principal.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const quote = await this.planPurchases.quote(principal.userId, dto, dto.autopay);
    const refusal = await parentMustPay(this.prisma, this.features, principal.userId);
    if (refusal) throw refusal;
    const razorpayCustomerId = await this.paymentMethods.ensureCustomer(principal);
    if (dto.autopay) {
      const checkout = await this.studentSubscriptions.openAutopay(principal.userId, quote);
      return { kind: 'SUBSCRIPTION', providerId: checkout.razorpaySubscriptionId, amountMinor: quote.amountMinor, currency: 'INR', razorpayKeyId: this.razorpay.keyId, razorpayCustomerId };
    }
    const order = await this.placePlanOrder(principal.userId, quote, null);
    if (!(await noAdTracking(this.prisma, this.features, principal.userId))) {
      void this.metaCapi.send({
        eventName: 'InitiateCheckout', eventId: fbMeta?.eventId,
        user: { fbp: fbMeta?.fbp, fbc: fbMeta?.fbc, clientIp: fbMeta?.clientIp, userAgent: fbMeta?.userAgent },
        value: order.amountMinor / 100, currency: order.currency, contentIds: [`student-plan-${quote.plan.code}`], contentName: order.productTitle,
      });
    }
    return { kind: 'ORDER', orderId: order.orderId, providerId: order.providerOrderId!, amountMinor: order.amountMinor, currency: order.currency, razorpayKeyId: order.razorpayKeyId, razorpayCustomerId };
  }

  /** The same order, opened from a parent's payment link (SS-02). */
  async buyPlanForParentLink(childId: string, linkId: string, choice: PlanChoice): Promise<CreateOrderResponse> {
    return this.placePlanOrder(childId, await this.planPurchases.quote(childId, choice), linkId);
  }

  private async placePlanOrder(userId: string, quote: PlanQuote, parentLinkId: string | null): Promise<CreateOrderResponse> {
    const { plan, months, amountMinor, exam, subject } = quote;
    const choice = { userId, planId: plan.id, months, examAccess: plan.examAccess, examId: exam?.id ?? null, subject, parentLinkId };
    // Closing the payment window and trying again pays for the same order.
    const open = await this.prisma.studentPlanPurchase.findFirst({
      where: { ...choice, createdAt: { gt: new Date(Date.now() - 60 * 60_000) }, order: { status: 'PENDING', amountMinor } },
      orderBy: { createdAt: 'desc' },
      include: { order: { include: { product: true } } },
    });
    if (open) {
      const { order } = open;
      return { orderId: order.id, providerOrderId: order.providerOrderId, amountMinor: order.amountMinor, currency: order.currency, razorpayKeyId: this.razorpay.keyId, productTitle: order.product.titleEn };
    }
    // An order needs a product: receipts, refunds and order lists read its
    // title. It is never active, so it is never listed or sold by itself.
    const title = planTitle(plan);
    const data = {
      kind: 'STUDENT_PLAN' as const, accessType: 'SUBSCRIPTION' as const, priceMinor: amountMinor, active: false,
      titleHi: `${title.titleHi} (${months} महीने)`, titleEn: `${title.titleEn} (${months} ${months === 1 ? 'month' : 'months'})`,
    };
    const id = `student-plan-${plan.code.toLowerCase()}-${months}`;
    const product = await this.prisma.product.upsert({ where: { id }, update: data, create: { id, ...data } });
    const order = await this.prisma.order.create({ data: { userId, productId: id, amountMinor, currency: product.currency, status: 'CREATED', planPurchase: { create: choice } } });
    return this.openAtRazorpay(order, product);
  }

  /** What a purchase would cost now, or the reason it can't be made. Creates
   *  nothing and reserves no coupon. */
  async quote(buyer: Buyer, dto: CreateOrder) {
    const product = await this.checkPurchase(buyer, dto);
    const amountMinor = dto.couponCode ? (await this.couponPrice(buyer.userId, product, dto.couponCode)).finalPriceMinor : product.priceMinor;
    return { product, amountMinor };
  }

  private async placeOrder(principal: Buyer, dto: CreateOrder, opts: { fbMeta?: ClientFbMeta; byParent?: boolean }): Promise<CreateOrderResponse> {
    const { fbMeta, byParent } = opts;
    // Thrown only where there is something to pay, so free items still work.
    const refusal = byParent ? null : await parentMustPay(this.prisma, this.features, principal.userId);

    // Ensured (not just looked up) and threaded into every return below —
    // Checkout only offers "your saved cards" AND only lets the buyer check
    // "save this card" when it's given a customer_id. Without this, a
    // first-time buyer's card silently couldn't be saved even if they
    // checked that box during Checkout — there was no customer for the
    // resulting token to be saved against.
    // A parent pays without one: their card must not end up in the child's
    // account.
    const razorpayCustomerId = byParent || refusal ? null : await this.paymentMethods.ensureCustomer(principal);

    // Idempotency: reuse an existing order for the same key — but only the
    // caller's own. idempotencyKey is globally unique in the schema, so a
    // bare lookup by key alone (with no owner check) would hand back another
    // user's order id/amount/product/Razorpay order id to anyone who knows
    // or guesses their key. Reject a foreign key outright rather than
    // silently falling through to create a new order: the key is already
    // taken, so a fresh order can't reuse it anyway (unique constraint).
    if (dto.idempotencyKey) {
      const existing = await this.prisma.order.findUnique({ where: { idempotencyKey: dto.idempotencyKey }, include: { product: true } });
      if (existing) {
        if (existing.userId !== principal.userId) {
          throw AppError.conflict('This idempotency key is already in use.');
        }
        if (refusal && existing.status !== 'PAID') throw refusal;
        // Razorpay didn't answer last time, so ask again for the same order.
        if (byParent && !existing.providerOrderId && existing.status === 'CREATED') {
          return this.openAtRazorpay(existing, existing.product);
        }
        if (existing.providerOrderId || existing.status === 'PAID') {
          return {
            orderId: existing.id,
            providerOrderId: existing.providerOrderId,
            amountMinor: existing.amountMinor,
            currency: existing.currency,
            razorpayKeyId: this.razorpay.keyId,
            productTitle: existing.product.titleEn,
            alreadyPaid: existing.status === 'PAID' ? true : undefined,
            razorpayCustomerId,
          };
        }
      }
    }

    const product = await this.checkPurchase(principal, dto);

    // Coupon validation + redemption-slot reservation happen atomically with
    // order creation, inside one transaction holding a row lock on the
    // coupon — closes a TOCTOU race where concurrent checkouts could all
    // pass the maxRedemptions/perUserLimit check before any of them had
    // actually claimed a slot (previously only incremented at payment-
    // success time, in markPaid, with nothing serializing the check).
    const { order, amountMinor } = await this.prisma.$transaction(async (tx) => {
      const { amountMinor, coupon } = await this.applyCoupon(tx, principal.userId, product.priceMinor, dto.couponCode, product.courseId);
      if (amountMinor > 0 && refusal) throw refusal; // also gives the coupon back
      const order = await tx.order.create({
        data: {
          userId: principal.userId,
          productId: product.id,
          amountMinor,
          currency: product.currency,
          // A free product (or a coupon discounting it to zero) is PAID the
          // instant it's created — there's no payment to wait on.
          status: amountMinor <= 0 ? 'PAID' : 'CREATED',
          couponId: coupon?.id ?? null,
          idempotencyKey: dto.idempotencyKey ?? null,
        },
      });
      return { order, amountMinor };
    });

    // Razorpay rejects an order below its minimum amount outright (a real
    // ₹0 checkout attempt on staging hit exactly this — "Order amount less
    // than minimum amount allowed", surfaced as an unhandled 500). A free
    // product has no payment to collect in the first place, so skip the
    // gateway entirely rather than special-casing its rejection.
    if (amountMinor <= 0) {
      const payment = await this.prisma.payment.create({
        data: { orderId: order.id, status: 'PAID', amountMinor: 0, currency: product.currency, paidAt: new Date() },
      });
      await this.entitlements.grantFromOrder(order, product, payment);
      await this.notifications.emit({
        userId: order.userId,
        category: 'PAYMENT',
        titleHi: 'नामांकन सफल',
        titleEn: 'Enrollment successful',
        bodyHi: `${product.titleHi} अब आपके खाते में सक्रिय है।`,
        bodyEn: `${product.titleEn} is now active in your account.`,
        data: { orderId: order.id },
        email: (locale) => paymentReceiptEmail(locale, product.titleHi, product.titleEn, 0, product.currency),
      });
      await this.audit.record({ actorUserId: principal.userId, action: 'order.created', targetType: 'Order', targetId: order.id, result: 'SUCCESS', after: { amountMinor: 0, productId: product.id, free: true } });
      await this.audit.record({ actorUserId: principal.userId, action: 'payment.paid', targetType: 'Order', targetId: order.id, result: 'SUCCESS' });
      return {
        orderId: order.id,
        providerOrderId: null,
        amountMinor: 0,
        currency: product.currency,
        razorpayKeyId: this.razorpay.keyId,
        productTitle: product.titleEn,
        alreadyPaid: true,
      };
    }

    const placed = await this.openAtRazorpay(order, product);

    // "Checkout started" — fires here, not earlier, because a real Razorpay
    // order now exists and the buyer is about to see the payment sheet.
    // Never thrown on failure (send() itself never throws) — a Pixel outage
    // must not block a real checkout. Never fires at all for a minor's own
    // account (DPDP Act — no ads/behavioural tracking on children).
    if (!byParent && !(await noAdTracking(this.prisma, this.features, principal.userId))) {
      void this.metaCapi.send({
        eventName: 'InitiateCheckout',
        eventId: fbMeta?.eventId,
        user: { fbp: fbMeta?.fbp, fbc: fbMeta?.fbc, clientIp: fbMeta?.clientIp, userAgent: fbMeta?.userAgent },
        value: amountMinor / 100,
        currency: product.currency,
        contentIds: [product.id],
        contentName: product.titleEn,
      });
    }

    return { ...placed, razorpayCustomerId };
  }

  /** Every reason to refuse a purchase, apart from the coupon's own rules. */
  private async checkPurchase(principal: Buyer, dto: CreateOrder): Promise<Product> {
    const product = await this.prisma.product.findFirst({ where: { id: dto.productId, active: true } });
    if (!product) throw AppError.notFound('Product not available.');
    if (product.kind === 'SUBSCRIPTION' && (await this.features.isOn('one_student_plan'))) {
      const buyer = await this.prisma.user.findUnique({ where: { id: principal.userId }, select: { locale: true } });
      throw AppError.conflict(buyer?.locale === 'hi' ? 'Pro और Plus अब अलग से नहीं मिलते। प्लान पेज पर नए प्लान देखें।' : 'Pro and Plus are no longer sold. See the new plans on the plans page.');
    }
    // Resolved once, lazily — most checkouts are PUBLIC-audience platform
    // content with no owning institute at all, so this stays null for them
    // rather than always joining Organization whether or not it's needed.
    const owningOrg = product.orgId ? await this.prisma.organization.findUnique({ where: { id: product.orgId } }) : null;

    // A rejected KYC only ever auto-blocked future payouts to the institute
    // (settlements.service.ts createTransferForOrder) — an already-live
    // course (or lesson/test/pack belonging to that institute) kept accepting
    // new sales regardless. Re-checked live on every checkout so a rejection
    // issued after the content went live still stops further sales
    // immediately, without needing to touch the content itself. Keyed on
    // product.orgId (denormalized from whichever content path applies) rather
    // than product.course?.orgId, which always evaluated to undefined for any
    // courseless product — this is a genuine fix, not just a rename.
    if (product.orgId) {
      const linkedAccount = await this.prisma.instituteLinkedAccount.findUnique({ where: { orgId: product.orgId } });
      if (linkedAccount?.kycStatus === 'REJECTED') {
        throw AppError.conflict("This institution's KYC was rejected and its content is temporarily unavailable for purchase.");
      }
    }

    if (product.audience === 'INSTITUTE') {
      const ownerOrgId = product.orgId;
      const isMember = !!ownerOrgId && principal.orgId === ownerOrgId;
      const codeMatches = !!ownerOrgId && !!dto.accessCode && !!owningOrg?.accessCode && owningOrg.accessCode === dto.accessCode.trim();
      if (!isMember && !codeMatches) {
        throw AppError.permissionDenied('This price is only available to enrolled students of the owning institution.');
      }
    }

    // A student re-buying a product they already hold a live entitlement for
    // would just pay twice for nothing — nothing upstream of this guarded
    // against it (the pricing UI now hides the Buy button once active, but
    // the API is the real boundary: direct/replayed calls must be rejected too).
    const existingEntitlement = await this.prisma.entitlement.findFirst({
      where: { userId: principal.userId, productId: product.id, status: 'ACTIVE', OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    });
    if (existingEntitlement) throw AppError.conflict('You already have an active plan for this product.');

    // Free (accessType FREE, priced ₹0) courses are a subscriber perk, not
    // open enrollment — without this, any logged-in student could claim one
    // instantly via the amountMinor <= 0 fast path below regardless of
    // whether they hold a plan at all. Scoped to accessType FREE specifically
    // (not a coupon that merely discounts an otherwise-paid course to zero —
    // that's a separate, intentional promotion flow).
    if (product.kind === 'COURSE' && product.accessType === 'FREE') {
      const hasActivePlan = await this.entitlements.hasAnyActiveSubscription(principal.userId);
      if (!hasActivePlan) {
        throw AppError.subscriptionRequired('An active Subscription Plan is required to enroll in this free course.');
      }
    }

    // Coupons are a course-purchase concept only (Coupon.courseId scopes
    // them there) — nothing stops a sitewide, non-course-scoped coupon
    // (courseId null) from matching a SUBSCRIPTION product's checkout too,
    // so this has to be rejected explicitly rather than relying on
    // applyCoupon's courseId check below to catch it. The pricing UI
    // already hides the coupon field for plans; this is the real boundary.
    if (dto.couponCode && product.kind === 'SUBSCRIPTION') {
      throw AppError.couponInvalid('Coupons are not available for subscription plans.');
    }
    return product;
  }

  /** Two people can open the same parent link at once. Only one Razorpay order
   *  may be kept, or a payment on the other would match nothing. */
  private async openAtRazorpay(order: Order, product: Product): Promise<CreateOrderResponse> {
    const made = await this.razorpay.createOrder(order.amountMinor, order.currency, order.id);
    const providerOrderId = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({ where: { id: order.id, providerOrderId: null }, data: { providerOrderId: made, status: 'PENDING' } });
      if (!count) return (await tx.order.findUniqueOrThrow({ where: { id: order.id } })).providerOrderId;
      await tx.payment.create({ data: { orderId: order.id, providerOrderId: made, status: 'CREATED', amountMinor: order.amountMinor, currency: order.currency } });
      return made;
    });
    if (providerOrderId === made) {
      await this.audit.record({ actorUserId: order.userId, action: 'order.created', targetType: 'Order', targetId: order.id, result: 'SUCCESS', after: { amountMinor: order.amountMinor, productId: product.id } });
    }
    return { orderId: order.id, providerOrderId, amountMinor: order.amountMinor, currency: order.currency, razorpayKeyId: this.razorpay.keyId, productTitle: product.titleEn };
  }

  /** Institute staff buying an AI-credits top-up pack (Phase 11) — a
   *  deliberately separate, simpler path from createOrder above (which is
   *  STUDENT-only, see its own first line) rather than relaxing that guard:
   *  a top-up pack needs none of createOrder's student-purchase machinery
   *  (coupons, INSTITUTE-audience access codes, the existing-entitlement
   *  dupe guard, Meta Pixel InitiateCheckout) and AI_CREDIT_PACK products
   *  are never AUDIENCE PUBLIC-listed to students in the first place (see
   *  listProducts' own exclusion) — reusing createOrder would mean carrying
   *  all of that dead weight just to reject most of it for this one kind.
   *  The resulting Order is confirmed through the EXISTING verify() method
   *  unchanged (it only checks order.userId === caller, not STUDENT kind),
   *  and markPaid's own AI_CREDIT_PACK branch credits the right org. */
  async createTopUpOrder(actor: Principal, productId: string) {
    if (actor.kind !== 'STAFF' || !actor.orgId) throw AppError.conflict('You are not linked to an institution.');
    const product = await this.prisma.product.findFirst({ where: { id: productId, kind: 'AI_CREDIT_PACK', active: true } });
    if (!product) throw AppError.notFound('Top-up pack not found or inactive.');

    const razorpayCustomerId = await this.paymentMethods.ensureCustomer(actor);
    const order = await this.prisma.order.create({
      data: { userId: actor.userId, productId: product.id, amountMinor: product.priceMinor, currency: product.currency, status: 'CREATED' },
    });
    const providerOrderId = await this.razorpay.createOrder(product.priceMinor, product.currency, order.id);
    await this.prisma.$transaction([
      this.prisma.order.update({ where: { id: order.id }, data: { providerOrderId, status: 'PENDING' } }),
      this.prisma.payment.create({ data: { orderId: order.id, providerOrderId, status: 'CREATED', amountMinor: product.priceMinor, currency: product.currency } }),
    ]);
    await this.audit.record({ actorUserId: actor.userId, action: 'ai_credits.top_up_order_created', targetType: 'Order', targetId: order.id, result: 'SUCCESS', after: { productId: product.id, amountMinor: product.priceMinor } });

    return { orderId: order.id, providerOrderId, amountMinor: product.priceMinor, currency: product.currency, razorpayKeyId: this.razorpay.keyId, productTitle: product.titleEn, razorpayCustomerId };
  }

  /** Backend re-verifies the HMAC — the frontend callback alone is never trusted. */
  async verify(principal: Pick<Principal, 'userId'>, dto: VerifyPayment, fbMeta?: ClientFbMeta) {
    const order = await this.prisma.order.findFirst({
      where: { id: dto.orderId, userId: principal.userId },
      include: { product: true, payments: true },
    });
    if (!order || !order.providerOrderId) throw AppError.notFound('Order not found.');
    if (order.status === 'PAID') {
      // Paid but the plan didn't start, for example if the server stopped in
      // between. Does nothing when it has.
      if (order.product.kind === 'STUDENT_PLAN') await this.planPurchases.paid(order.id);
      return { status: 'PAID', alreadyProcessed: true };
    }

    const ok = this.razorpay.verifyPaymentSignature(order.providerOrderId, dto.razorpayPaymentId, dto.razorpaySignature);
    if (!ok) {
      await this.audit.record({ actorUserId: principal.userId, action: 'payment.verify', targetType: 'Order', targetId: order.id, result: 'FAILED', reasonCode: 'PAYMENT_SIGNATURE_INVALID' });
      throw AppError.paymentSignatureInvalid();
    }
    await this.markPaid(order.id, dto.razorpayPaymentId, fbMeta);
    return { status: 'PAID' };
  }

  /** Idempotent webhook: unique provider event id guards against double-processing. */
  async handleWebhook(rawBody: string, signature: string, eventId: string) {
    if (!this.razorpay.verifyWebhookSignature(rawBody, signature)) {
      throw AppError.paymentSignatureInvalid('Invalid webhook signature.');
    }
    const event = JSON.parse(rawBody) as {
      event: string;
      // Route webhooks (settlement.processed) carry the linked account's own
      // Razorpay account id at the envelope's top level — a sibling of
      // `payload`, not inside it, unlike every other field here.
      account_id?: string;
      payload?: {
        payment?: { entity?: { id?: string; order_id?: string; amount?: number; method?: string } };
        payment_link?: { entity?: { id?: string; status?: string; amount_paid?: number } };
        subscription?: { entity?: { id?: string; current_end?: number | null } };
        account?: { entity?: { id?: string } };
        settlement?: { entity?: { id?: string; amount?: number; fees?: number; tax?: number; utr?: string; status?: string; created_at?: number } };
      };
    };

    try {
      await this.prisma.paymentEvent.create({ data: { providerEventId: eventId, type: event.event, payload: event as object } });
    } catch {
      // Unique violation → already processed. Idempotent no-op.
      return { received: true, duplicate: true };
    }

    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      const providerOrderId = event.payload?.payment?.entity?.order_id;
      const paymentId = event.payload?.payment?.entity?.id;
      if (providerOrderId) {
        const order = await this.prisma.order.findUnique({ where: { providerOrderId } });
        if (order && order.status !== 'PAID') await this.markPaid(order.id, paymentId);
        else if (order) await this.planPurchases.paid(order.id); // finishes a plan that didn't start
        const method = event.payload?.payment?.entity?.method;
        if (order && paymentId && method) await this.prisma.payment.updateMany({ where: { orderId: order.id, providerPaymentId: paymentId }, data: { rawMetadata: { method } } });
      }
    } else if (event.event === 'payment_link.paid') {
      try {
        await this.topUpLinkPaid(event.payload?.payment_link?.entity, event.payload?.payment?.entity?.id);
      } catch (err) {
        // No browser reports this payment, so let Razorpay send it again.
        await this.prisma.paymentEvent.deleteMany({ where: { providerEventId: eventId } });
        throw err;
      }
    } else if (event.event === 'payment.failed') {
      // Nothing changes: the student can try again on the same order. Only kept
      // for the Student plans page.
      const failed = event.payload?.payment?.entity;
      const order = failed?.order_id ? await this.prisma.order.findUnique({ where: { providerOrderId: failed.order_id }, include: { product: { select: { kind: true } } } }) : null;
      if (order && (order.product.kind === 'STUDENT_PLAN' || order.product.kind === 'SUBSCRIPTION')) {
        await this.audit.record({ actorUserId: null, action: 'self_learning.payment_failed', targetType: 'User', targetId: order.userId, result: 'FAILED', after: { amountMinor: order.amountMinor, method: failed?.method, razorpayPaymentId: failed?.id } });
      }
    } else if (event.event.startsWith('subscription.')) {
      // Institution → platform recurring billing (distinct from student order
      // payments above). Dispatched alongside the direct-to-consumer student
      // plan handler (Phase 11) — each independently no-ops when the
      // razorpaySubscriptionId isn't its own, and Razorpay subscription ids
      // are globally unique, so there's no shared state to race on.
      await this.billing.handleSubscriptionEvent(event.event, event.payload ?? {});
      await this.studentSubscriptions.handleSubscriptionEvent(event.event, event.payload ?? {});
    } else if (event.event.startsWith('account.')) {
      // Razorpay Route linked-account KYC lifecycle for an institute's payouts.
      await this.settlements.handleAccountEvent(event.event, event.payload ?? {});
    } else if (event.event === 'settlement.processed') {
      // Real bank settlement of a Route linked account — distinct from (and
      // later than) the Transfer records created synchronously in markPaid().
      await this.settlements.handleSettlementProcessed(event.account_id, event.payload?.settlement?.entity);
    }
    await this.prisma.paymentEvent.updateMany({ where: { providerEventId: eventId }, data: { processedAt: new Date() } });
    return { received: true };
  }

  async listMyOrders(principal: Principal) {
    const orders = await this.prisma.order.findMany({
      where: { userId: principal.userId },
      include: { product: true },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map((o) => ({ id: o.id, status: o.status, amountMinor: o.amountMinor, product: o.product.titleEn, productHi: o.product.titleHi, createdAt: o.createdAt.toISOString() }));
  }

  /** Admin (payment.manage): recent orders across the platform, optionally
   *  filtered to a single institution (by the buyer's org). */
  async adminListOrders(orgId?: string) {
    const orders = await this.prisma.order.findMany({
      where: orgId ? { user: { orgId } } : {},
      include: {
        product: { select: { titleHi: true, titleEn: true } },
        user: { select: { displayName: true, email: true, phone: true, org: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return orders.map((o) => ({
      id: o.id,
      status: o.status,
      amountMinor: o.amountMinor,
      productHi: o.product.titleHi,
      productEn: o.product.titleEn,
      buyer: o.user.displayName ?? o.user.email ?? o.user.phone ?? '—',
      institution: o.user.org?.name ?? null,
      createdAt: o.createdAt.toISOString(),
    }));
  }

  /** Academic Head's "Student Payments" ledger — orders for THIS institute's
   *  courses (by course.orgId, i.e. who they were sold by), not by the
   *  buyer's own org — an institute's course can be bought by internal
   *  members and external marketplace students alike. */
  async academicListOrders(orgId: string) {
    // product.orgId (denormalized from whichever content path applies), not
    // product.course.orgId — the old course-only filter silently hid every
    // lesson/test/pack sale from an institute's own payments ledger.
    const orders = await this.prisma.order.findMany({
      where: { product: { orgId } },
      include: {
        product: { select: { titleHi: true, titleEn: true, audience: true } },
        user: { select: { displayName: true, email: true, phone: true, orgId: true } },
        payments: { where: { status: 'PAID' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return orders.map((o) => ({
      id: o.id,
      status: o.status,
      amountMinor: o.amountMinor,
      productHi: o.product.titleHi,
      productEn: o.product.titleEn,
      channel: o.product.audience,
      buyer: o.user.displayName ?? o.user.email ?? o.user.phone ?? '—',
      isInternal: o.user.orgId === orgId,
      paymentId: o.payments[0]?.id ?? null,
      createdAt: o.createdAt.toISOString(),
    }));
  }

  /** The institute's own AI-credit top-up purchase history — see the doc
   *  comment on AcademicPaymentsController.aiCreditPurchases for why this
   *  is scoped by the buyer's orgId, not product.orgId like the method
   *  above. */
  async academicListAiCreditPurchases(orgId: string) {
    const orders = await this.prisma.order.findMany({
      where: { user: { orgId }, product: { kind: 'AI_CREDIT_PACK' } },
      include: { product: { select: { titleHi: true, titleEn: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return orders.map((o) => ({
      id: o.id,
      status: o.status,
      amountMinor: o.amountMinor,
      productTitleHi: o.product.titleHi,
      productTitleEn: o.product.titleEn,
      createdAt: o.createdAt.toISOString(),
    }));
  }

  /** Shared lookup for receipt PDFs — callers enforce their own scope check
   *  (self, org-owning-the-course, or platform-wide for Super Admin) before
   *  rendering, since this returns full buyer/payment details. */
  async getOrderForReceipt(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        product: true,
        user: { select: { displayName: true, email: true, phone: true, orgId: true } },
        payments: { where: { status: 'PAID' }, orderBy: { paidAt: 'desc' }, take: 1 },
      },
    });
    if (!order) throw AppError.notFound('Order not found.');
    if (order.status !== 'PAID') throw AppError.conflict('Receipt is only available for paid orders.');
    return order;
  }

  async renderReceiptPdf(order: Awaited<ReturnType<PaymentsService['getOrderForReceipt']>>): Promise<Buffer> {
    const payment = order.payments[0] ?? null;
    return renderOrderReceiptPdf({
      receiptNumber: `RCPT-${order.id.slice(0, 8).toUpperCase()}`,
      sellerName: order.product.audience === 'INSTITUTE' ? 'RajyaRank (on behalf of the owning institute)' : 'RajyaRank',
      studentName: order.user.displayName ?? order.user.email ?? order.user.phone ?? 'Student',
      studentEmail: order.user.email,
      studentPhone: order.user.phone,
      productTitle: order.product.titleEn,
      amountMinor: order.amountMinor,
      paidAt: payment?.paidAt ?? order.updatedAt,
      providerPaymentId: payment?.providerPaymentId ?? null,
      kindLabel: order.product.kind === 'AI_CREDIT_PACK' ? 'AI-credit top-up receipt' : undefined,
    });
  }

  /** What can still be refunded on a payment. Locks the payment row until the
   *  transaction ends, so two refunds at the same moment can't both see the
   *  same money left. `open` also counts requests still waiting for approval. */
  private async refundable(tx: Prisma.TransactionClient, paymentId: string) {
    const [row] = await tx.$queryRaw<{ status: string; amount_minor: number }[]>`SELECT status, amount_minor FROM payments WHERE id = ${paymentId} FOR UPDATE`;
    if (!row) throw AppError.notFound('Payment not found.');
    if (row.status !== 'PAID' && row.status !== 'REFUNDED_PARTIAL') throw AppError.conflict('Only paid payments can be refunded.');
    const sums = await tx.refund.groupBy({ by: ['status'], where: { paymentId, status: { in: ['PROCESSED', 'PENDING_APPROVAL'] } }, _sum: { amountMinor: true } });
    const sum = (status: string) => sums.find((x) => x.status === status)?._sum.amountMinor ?? 0;
    const left = row.amount_minor - sum('PROCESSED');
    return { left, open: left - sum('PENDING_APPROVAL') };
  }

  private checkRefundAmount(amountMinor: number, left: number) {
    if (left <= 0) throw AppError.conflict('This payment has nothing left to refund.');
    if (amountMinor > left) throw AppError.conflict(`Only ₹${(left / 100).toFixed(2)} of this payment can still be refunded.`);
  }

  /** Records an approved refund: marks the payment and order refunded and ends
   *  the access on a full refund. `save` writes the Refund row in the same
   *  transaction. No money moves here: a Super Admin sends it by hand in
   *  Razorpay and saves the refund id with `markRefundPaid`. */
  private async approveAmount(paymentId: string, wanted: number | undefined, save: (tx: Prisma.TransactionClient, amountMinor: number) => Promise<Refund>) {
    const { orderId, full, refund } = await this.prisma.$transaction(async (tx) => {
      const { left } = await this.refundable(tx, paymentId);
      const amount = wanted ?? left;
      this.checkRefundAmount(amount, left);
      const full = amount === left;
      const status = full ? ('REFUNDED_FULL' as const) : ('REFUNDED_PARTIAL' as const);
      const refund = await save(tx, amount);
      const { orderId } = await tx.payment.update({ where: { id: paymentId }, data: { status } });
      await tx.order.update({ where: { id: orderId }, data: { status } });
      if (full) await tx.entitlement.updateMany({ where: { orderId }, data: { status: 'REFUNDED' } });
      return { orderId, full, refund };
    });
    if (full) await this.planPurchases.refunded(orderId);
    await this.settlements.reverseTransferForOrder(orderId);
    return { full, refund };
  }

  /** Direct Super Admin refund — approved immediately, no approval step.
   *  Also used for an auto-approved Academic Head request (see requestRefund
   *  below) — always creates a fresh Refund row, since neither path has a
   *  pre-existing pending one. */
  async refund(admin: Principal, dto: { paymentId: string; amountMinor?: number; reason?: string }, requestedBy?: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: dto.paymentId }, include: { order: true } });
    if (!payment) throw AppError.notFound('Payment not found.');
    const { full, refund } = await this.approveAmount(dto.paymentId, dto.amountMinor, (tx, amountMinor) =>
      tx.refund.create({
        data: { paymentId: payment.id, amountMinor, reason: dto.reason ?? null, status: 'PROCESSED', createdBy: admin.userId, requestedBy: requestedBy ?? null, approvedBy: admin.userId },
      }),
    );
    await this.tellRefundApproved(payment.order.userId, refund, payment.currency, full);
    await this.audit.record({
      actorUserId: admin.userId,
      actorRole: admin.roleKeys.join(','),
      action: 'payment.refunded',
      targetType: 'Payment',
      targetId: payment.id,
      result: 'SUCCESS',
      after: { refundId: refund.id, amountMinor: refund.amountMinor, full },
    });
    // Nobody at RajyaRank pressed a button for this one, so tell them there is money to send.
    if (requestedBy) {
      await this.notifications.tellSuperAdmins({
        category: 'PAYMENT',
        titleHi: 'भेजने के लिए एक धनवापसी है',
        titleEn: 'A refund is waiting to be sent',
        bodyHi: 'एक संस्थान ने धनवापसी स्वीकृत की है। Razorpay में पैसा भेजें और धनवापसी प्रबंधन में रिफ़ंड आईडी सहेजें।',
        bodyEn: 'An institute approved a refund. Send the money in Razorpay, then save the refund id in Refund Management.',
        data: { refundId: refund.id },
      });
    }
    return { id: refund.id, status: refund.status, full };
  }

  private async tellRefundApproved(userId: string, refund: Refund, currency: string, full: boolean) {
    await this.notifications.emit({
      userId,
      category: 'PAYMENT',
      titleHi: 'धनवापसी स्वीकृत',
      titleEn: 'Refund approved',
      bodyHi: 'आपकी धनवापसी स्वीकृत हो गई है। RajyaRank पैसा उसी माध्यम पर भेजेगा जिससे आपने भुगतान किया था।',
      bodyEn: 'Your refund is approved. RajyaRank will send the money to the way you paid.',
      data: { refundId: refund.id, paymentId: refund.paymentId },
      email: (locale) => refundApprovedEmail(locale, refund.amountMinor, currency, full),
    });
  }

  /** Academic Head requests a refund for one of their institute's orders.
   *  Auto-approved (executes immediately) when under the ceiling and the
   *  order hasn't already been settled to the institute; otherwise creates a
   *  PENDING_APPROVAL record that only Super Admin can act on. */
  async requestRefund(principal: Principal, dto: { paymentId: string; amountMinor?: number; reason?: string }) {
    if (!principal.orgId) throw AppError.permissionDenied('No institution assigned.');
    const payment = await this.prisma.payment.findUnique({
      where: { id: dto.paymentId },
      include: { order: { include: { product: true } } },
    });
    if (!payment) throw AppError.notFound('Payment not found.');
    // product.orgId (denormalized from whichever content path applies) fixes
    // a real pre-existing bug here: product.course?.orgId always evaluated to
    // undefined for any courseless product (TEST_SERIES/BUNDLE existed in the
    // schema but were unused until now), so an institute could never
    // self-service-refund one — this check always denied.
    if (payment.order.product.orgId !== principal.orgId) {
      throw AppError.permissionDenied('This order is not part of your institution.');
    }
    if (payment.status !== 'PAID' && payment.status !== 'REFUNDED_PARTIAL') {
      throw AppError.conflict('Only paid payments can be refunded.');
    }

    // Requests still waiting count too, so the same money can't be asked for twice.
    const { left, open } = await this.prisma.$transaction((tx) => this.refundable(tx, payment.id));
    if (open < left && open <= 0) throw AppError.conflict('A refund request for this payment is already waiting for approval.');
    const amount = dto.amountMinor ?? open;
    this.checkRefundAmount(amount, open);
    const alreadySettled = await this.settlements.hasProcessedTransfer(payment.orderId);
    const needsApproval = alreadySettled || amount > REFUND_AUTO_APPROVAL_CEILING_MINOR;

    if (!needsApproval) {
      return this.refund(principal, { ...dto, amountMinor: amount }, principal.userId);
    }

    const refund = await this.prisma.$transaction(async (tx) => {
      this.checkRefundAmount(amount, (await this.refundable(tx, payment.id)).open);
      return tx.refund.create({
        data: { paymentId: payment.id, amountMinor: amount, reason: dto.reason ?? null, status: 'PENDING_APPROVAL', requestedBy: principal.userId },
      });
    });
    const buyer = await this.prisma.user.findUnique({ where: { id: payment.order.userId }, select: { displayName: true, email: true, phone: true } });
    const buyerLabel = buyer?.displayName ?? buyer?.email ?? buyer?.phone ?? '—';
    await this.notifications.tellSuperAdmins({
      category: 'PAYMENT',
      titleHi: 'धनवापसी अनुरोध लंबित',
      titleEn: 'Refund request pending approval',
      bodyHi: `${buyerLabel} की ओर से एक धनवापसी अनुरोध आपकी स्वीकृति का इंतज़ार कर रहा है।`,
      bodyEn: `A refund request from ${buyerLabel} is awaiting your approval.`,
      data: { refundId: refund.id },
      email: (locale) => refundRequestReceivedEmail(locale, amount, payment.currency, buyerLabel, payment.order.product.titleEn),
    });
    await this.audit.record({
      actorUserId: principal.userId,
      actorRole: principal.roleKeys.join(','),
      action: 'payment.refund_requested',
      targetType: 'Payment',
      targetId: payment.id,
      result: 'SUCCESS',
      after: { amountMinor: amount, reason: alreadySettled ? 'already_settled' : 'above_ceiling' },
    });
    return { id: refund.id, status: refund.status, full: amount === left };
  }

  async approveRefund(admin: Principal, refundId: string) {
    const pending = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { payment: { include: { order: true } } } });
    if (!pending) throw AppError.notFound('Refund request not found.');
    if (pending.status !== 'PENDING_APPROVAL') throw AppError.conflict('This request is not awaiting approval.');

    const { full, refund: updated } = await this.approveAmount(pending.paymentId, pending.amountMinor, async (tx) => {
      // Someone else may have answered it since it was read above.
      const { count } = await tx.refund.updateMany({ where: { id: refundId, status: 'PENDING_APPROVAL' }, data: { status: 'PROCESSED', approvedBy: admin.userId } });
      if (!count) throw AppError.conflict('This request is not awaiting approval.');
      return tx.refund.findUniqueOrThrow({ where: { id: refundId } });
    });
    await this.tellRefundApproved(pending.payment.order.userId, updated, pending.payment.currency, full);
    await this.audit.record({
      actorUserId: admin.userId,
      actorRole: admin.roleKeys.join(','),
      action: 'payment.refund_approved',
      targetType: 'Refund',
      targetId: refundId,
      result: 'SUCCESS',
      after: { amountMinor: pending.amountMinor, full },
    });
    return { id: updated.id, status: updated.status, full };
  }

  async rejectRefund(admin: Principal, refundId: string, reason?: string) {
    const pending = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { payment: { include: { order: true } } } });
    if (!pending) throw AppError.notFound('Refund request not found.');
    if (pending.status !== 'PENDING_APPROVAL') throw AppError.conflict('This request is not awaiting approval.');
    const { count } = await this.prisma.refund.updateMany({ where: { id: refundId, status: 'PENDING_APPROVAL' }, data: { status: 'REJECTED', approvedBy: admin.userId, reason: reason ?? pending.reason } });
    if (!count) throw AppError.conflict('This request is not awaiting approval.');
    await this.notifications.emit({
      userId: pending.payment.order.userId,
      category: 'PAYMENT',
      titleHi: 'धनवापसी अनुरोध अस्वीकृत',
      titleEn: 'Refund request rejected',
      bodyHi: 'आपका धनवापसी अनुरोध अस्वीकृत कर दिया गया है।',
      bodyEn: 'Your refund request was rejected.',
      data: { refundId },
      email: (locale) => refundRejectedEmail(locale, reason ?? pending.reason ?? undefined),
    });
    await this.audit.record({ actorUserId: admin.userId, action: 'payment.refund_rejected', targetType: 'Refund', targetId: refundId, result: 'SUCCESS' });
    return { id: refundId, status: 'REJECTED' as const };
  }

  /** Saves the Razorpay refund id once a Super Admin has sent the money by
   *  hand, and tells the buyer it is on its way. Never calls Razorpay. */
  async markRefundPaid(admin: Principal, refundId: string, providerRefundId: string) {
    const refund = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { payment: { include: { order: true } } } });
    if (!refund) throw AppError.notFound('Refund not found.');
    if (await this.prisma.refund.count({ where: { providerRefundId, id: { not: refundId } } })) throw AppError.conflict('This Razorpay refund id is already saved on another refund.');
    const { count } = await this.prisma.refund.updateMany({ where: { id: refundId, status: 'PROCESSED', providerRefundId: null }, data: { providerRefundId } });
    if (!count) throw AppError.conflict('This refund is not waiting for a refund id.');
    await this.notifications.emit({
      userId: refund.payment.order.userId,
      category: 'PAYMENT',
      titleHi: 'धनवापसी भेज दी गई',
      titleEn: 'Refund sent',
      bodyHi: `पैसा भेज दिया गया है। Razorpay रिफ़ंड आईडी: ${providerRefundId}`,
      bodyEn: `The money has been sent. Razorpay refund id: ${providerRefundId}`,
      data: { refundId, paymentId: refund.paymentId },
      email: (locale) => refundSentEmail(locale, refund.amountMinor, refund.payment.currency, providerRefundId),
    });
    await this.audit.record({
      actorUserId: admin.userId,
      actorRole: admin.roleKeys.join(','),
      action: 'payment.refund_sent',
      targetType: 'Refund',
      targetId: refundId,
      result: 'SUCCESS',
      after: { amountMinor: refund.amountMinor, providerRefundId },
    });
    return { id: refundId, status: refund.status };
  }

  listPendingRefundApprovals(): Promise<PendingRefundView[]> {
    return this.refundViews({ status: 'PENDING_APPROVAL' }, 'desc');
  }

  /** Approved, but the money has not been sent yet. The oldest comes first. */
  listRefundsToSend(): Promise<PendingRefundView[]> {
    return this.refundViews({ status: 'PROCESSED', providerRefundId: null }, 'asc');
  }

  private async refundViews(where: Prisma.RefundWhereInput, createdAt: 'asc' | 'desc'): Promise<PendingRefundView[]> {
    const rows = await this.prisma.refund.findMany({
      where,
      include: {
        payment: {
          include: {
            order: {
              include: {
                product: true,
                user: { select: { displayName: true, email: true, phone: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt },
    });
    // Batched separately rather than an `include` on product (product.orgId
    // has no FK relation — it's a denormalized plain column, same convention
    // as LiveClass.orgId — so there's no Organization to include through it).
    const orgIds = [...new Set(rows.map((r) => r.payment.order.product.orgId).filter((id): id is string => !!id))];
    const orgs = orgIds.length ? await this.prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }) : [];
    const orgNameById = new Map(orgs.map((o) => [o.id, o.name]));
    return rows.map((r) => ({
      id: r.id,
      paymentId: r.paymentId,
      amountMinor: r.amountMinor,
      reason: r.reason,
      productTitle: r.payment.order.product.titleEn,
      buyer: r.payment.order.user.displayName ?? r.payment.order.user.email ?? r.payment.order.user.phone ?? '—',
      orgId: r.payment.order.product.orgId,
      orgName: r.payment.order.product.orgId ? (orgNameById.get(r.payment.order.product.orgId) ?? null) : null,
      providerPaymentId: r.payment.providerPaymentId,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /** An AI-credit link sent by auto top-up was paid (UF-06). A cancelled or
   *  expired link still counts: the money has been taken. */
  private async topUpLinkPaid(paid: { id?: string; status?: string; amount_paid?: number } | undefined, paymentId?: string) {
    const link = paid?.id ? await this.prisma.aiCreditTopUpLink.findUnique({ where: { providerLinkId: paid.id }, include: { order: true } }) : null;
    if (!link) return;
    if (paid?.status !== 'paid' || (paid.amount_paid ?? 0) < link.order.amountMinor) {
      this.logger.warn(`Payment link ${link.id} was reported paid without the full amount. No credits added.`);
      return;
    }
    await this.aiCredits.creditFromTopUp(link.orgId, link.credits, link.orderId);
    await this.markPaid(link.orderId, paymentId);
  }

  private async markPaid(orderId: string, providerPaymentId?: string, fbMeta?: ClientFbMeta) {
    // Row-lock the order for this check-and-transition. The client's /verify
    // call and Razorpay's payment.captured + order.paid webhooks (sent as two
    // SEPARATE events for one successful charge, so the PaymentEvent
    // idempotency table doesn't dedupe between them) can all reach markPaid
    // concurrently for the same order. Without serializing here, more than
    // one caller could see status !== 'PAID' before any of them commits, and
    // each would re-run the entitlement grant / notification / settlement
    // transfer below — the settlement transfer in particular calls
    // Razorpay's real payout API, so a duplicate run there pays the
    // institute twice for one sale. Mirrors the row-lock pattern already
    // used for coupon redemption in applyCoupon above.
    const result = await this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM orders WHERE id = ${orderId} FOR UPDATE`;
      if (!row) throw AppError.notFound('Order not found.');
      if (row.status === 'PAID') return null; // another concurrent caller already handled this order

      const order = await tx.order.update({ where: { id: orderId }, data: { status: 'PAID' }, include: { product: true, payments: true, topUpLink: { select: { id: true } } } });
      const payment = order.payments[0] ?? null;
      if (payment) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'PAID', providerPaymentId: providerPaymentId ?? payment.providerPaymentId, signatureVerifiedAt: new Date(), paidAt: new Date() },
        });
        // Note: redeemedCount is reserved at order-creation time (applyCoupon,
        // under a row lock) rather than here — incrementing again on payment
        // success would double-count the same redemption.
      }
      return { order, payment };
    });
    if (!result) return;
    const { order, payment } = result;

    // AI_CREDIT_PACK (Phase 11) credits the purchasing staff member's own
    // org's AI-credits ledger instead of granting an Entitlement — an
    // Entitlement row has no meaning for a top-up pack (no course/lesson/
    // test to attach it to). See AiCreditsService.creditFromTopUp.
    let plan: Awaited<ReturnType<StudentPlanPurchasesService['paid']>> = null;
    if (order.product.kind === 'STUDENT_PLAN') {
      plan = await this.planPurchases.paid(orderId);
    } else if (order.topUpLink) {
      // Credited by topUpLinkPaid, to the institute the link was sent to.
    } else if (order.product.kind === 'AI_CREDIT_PACK') {
      const buyerOrg = await this.prisma.user.findUnique({ where: { id: order.userId }, select: { orgId: true } });
      if (buyerOrg?.orgId && order.product.aiCreditAmount) {
        await this.aiCredits.creditFromTopUp(buyerOrg.orgId, order.product.aiCreditAmount);
      } else {
        this.logger.warn(`AI_CREDIT_PACK order ${order.id} paid but has no resolvable org/credit amount — no credits granted.`);
      }
    } else {
      await this.entitlements.grantFromOrder(order, order.product, payment);
    }
    await this.notifications.emit({
      userId: order.userId,
      category: 'PAYMENT',
      titleHi: 'भुगतान सफल',
      titleEn: 'Payment successful',
      bodyHi: plan?.startsAt && plan.endsAt ? `${order.product.titleHi}: ${dayOf(plan.startsAt)} से ${dayOf(plan.endsAt)} तक।` : `${order.product.titleHi} अब आपके खाते में सक्रिय है।`,
      bodyEn: plan?.startsAt && plan.endsAt ? `${order.product.titleEn}: ${dayOf(plan.startsAt)} to ${dayOf(plan.endsAt)}.` : `${order.product.titleEn} is now active in your account.`,
      data: { orderId },
      email: (locale) => paymentReceiptEmail(locale, order.product.titleHi, order.product.titleEn, order.amountMinor, order.currency),
    });
    await this.audit.record({ actorUserId: order.userId, action: 'payment.paid', targetType: 'Order', targetId: orderId, result: 'SUCCESS' });

    // Email/phone give the "Purchase" Conversions API event below real match
    // quality even on the webhook path, which has no browser context
    // (fbp/fbc/eventId) at all.
    const buyer = await this.prisma.user.findUnique({
      where: { id: order.userId },
      select: { razorpayCustomerId: true, email: true, phone: true },
    });

    if (providerPaymentId) {
      // Picks up Checkout's own "save this card" checkbox — createOrder()
      // always ensures a customer_id up front, so this can actually read
      // the resulting token back. Best-effort: the purchase above is already
      // final regardless of whether this succeeds.
      await this.paymentMethods.trySaveFromPayment(order.userId, buyer?.razorpayCustomerId ?? null, providerPaymentId);
    }

    // "Payment done" — this method is the single de-duped choke point for
    // both the browser /verify call and Razorpay's webhook, so exactly one
    // Purchase event fires per order no matter which caller wins the race.
    // Never thrown on failure — a Pixel outage must not affect a real sale.
    // Never fires for a minor's own account (DPDP Act — see InitiateCheckout above).
    if (!(await noAdTracking(this.prisma, this.features, order.userId))) {
      void this.metaCapi.send({
        eventName: 'Purchase',
        eventId: fbMeta?.eventId,
        user: {
          email: buyer?.email ?? undefined,
          phone: buyer?.phone ?? undefined,
          fbp: fbMeta?.fbp,
          fbc: fbMeta?.fbc,
          clientIp: fbMeta?.clientIp,
          userAgent: fbMeta?.userAgent,
        },
        value: order.amountMinor / 100,
        currency: order.currency,
        contentIds: [order.productId],
        contentName: order.product.titleEn,
      });
    }

    // Marketplace split/payout to the owning institute, if any — never lets a
    // settlement problem affect the payment/entitlement already granted above.
    await this.settlements.createTransferForOrder(orderId, providerPaymentId);
  }

  /** Read-only "Apply" button check, before an order exists — mirrors
   *  applyCoupon's validation (active/date window/course scope/redemption
   *  limits) but never locks the coupon row or reserves a redemption slot;
   *  only createOrder's transactional applyCoupon does that. So a coupon
   *  that looks valid here can still fail at checkout if it gets fully
   *  redeemed in between — same preview-vs-purchase tradeoff the
   *  institute-code verify step already accepts. */
  async previewCoupon(principal: Principal, dto: PreviewCoupon): Promise<PreviewCouponResponse> {
    if (principal.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const product = await this.prisma.product.findFirst({ where: { id: dto.productId, active: true } });
    if (!product) throw AppError.notFound('Product not available.');
    if (product.kind === 'SUBSCRIPTION') throw AppError.couponInvalid('Coupons are not available for subscription plans.');
    return this.couponPrice(principal.userId, product, dto.couponCode);
  }

  private async couponPrice(userId: string, product: Product, couponCode: string): Promise<PreviewCouponResponse> {
    const code = couponCode.trim();
    const coupon = await this.prisma.coupon.findUnique({ where: { code } });
    if (!coupon) throw AppError.couponInvalid();
    const now = new Date();
    if (!coupon.active) throw AppError.couponInvalid();
    if (coupon.validFrom && coupon.validFrom > now) throw AppError.couponInvalid('Coupon not yet active.');
    if (coupon.validTo && coupon.validTo < now) throw AppError.couponInvalid('Coupon expired.');
    if (coupon.courseId && coupon.courseId !== product.courseId) throw AppError.couponInvalid('Coupon not valid for this course.');
    if (coupon.maxRedemptions && coupon.redeemedCount >= coupon.maxRedemptions) throw AppError.couponInvalid('Coupon fully redeemed.');
    const usedByUser = await this.prisma.order.count({ where: { userId, couponId: coupon.id, status: 'PAID' } });
    if (usedByUser >= coupon.perUserLimit) throw AppError.couponInvalid('Coupon usage limit reached.');

    const discount = coupon.type === 'PERCENT' ? Math.round((product.priceMinor * coupon.value) / 100) : coupon.value;
    const finalPriceMinor = Math.max(0, product.priceMinor - discount);
    return { valid: true, originalPriceMinor: product.priceMinor, discountMinor: product.priceMinor - finalPriceMinor, finalPriceMinor };
  }

  private async applyCoupon(tx: Prisma.TransactionClient, userId: string, priceMinor: number, code: string | undefined, courseId: string | null) {
    if (!code) return { amountMinor: priceMinor, coupon: null };
    const found = await tx.coupon.findUnique({ where: { code } });
    if (!found) throw AppError.couponInvalid();
    // Row-lock the coupon for the rest of this transaction so concurrent
    // checkouts against the same coupon serialize here — required for
    // maxRedemptions/perUserLimit below to be race-safe (a plain SELECT +
    // later UPDATE, without this lock, lets concurrent transactions both
    // read the same pre-redemption state and both pass the checks).
    await tx.$queryRaw`SELECT id FROM coupons WHERE id = ${found.id} FOR UPDATE`;
    const coupon = await tx.coupon.findUniqueOrThrow({ where: { id: found.id } });
    const now = new Date();
    if (!coupon.active) throw AppError.couponInvalid();
    if (coupon.validFrom && coupon.validFrom > now) throw AppError.couponInvalid('Coupon not yet active.');
    if (coupon.validTo && coupon.validTo < now) throw AppError.couponInvalid('Coupon expired.');
    if (coupon.courseId && coupon.courseId !== courseId) throw AppError.couponInvalid('Coupon not valid for this course.');
    if (coupon.maxRedemptions && coupon.redeemedCount >= coupon.maxRedemptions) throw AppError.couponInvalid('Coupon fully redeemed.');
    const usedByUser = await tx.order.count({ where: { userId, couponId: coupon.id, status: 'PAID' } });
    if (usedByUser >= coupon.perUserLimit) throw AppError.couponInvalid('Coupon usage limit reached.');

    // Reserve the redemption slot now, at order-creation time, while still
    // holding the row lock — this (not the later payment-success increment
    // that used to live in markPaid) is what actually closes the race.
    await tx.coupon.update({ where: { id: coupon.id }, data: { redeemedCount: { increment: 1 } } });

    const discount = coupon.type === 'PERCENT' ? Math.round((priceMinor * coupon.value) / 100) : coupon.value;
    return { amountMinor: Math.max(0, priceMinor - discount), coupon };
  }
}

const dayOf = (d: Date) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(d);

/** Ties a parent's payment link to its one order. */
export const parentLinkKey = (linkId: string) => `parent-link:${linkId}`;
