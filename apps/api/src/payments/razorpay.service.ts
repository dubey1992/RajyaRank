import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';

/** Payouts run while holding a row lock, so they must not wait forever. */
const TRANSFER_TIMEOUT_MS = 10_000;
const LINK_TIMEOUT_MS = 10_000;

interface RazorpayTransfer {
  id: string;
  recipient: string;
  status: string;
}

/**
 * Razorpay provider. Order creation calls the Razorpay REST API when keys are
 * configured; signature/webhook verification is pure HMAC (no SDK). All
 * verification is FAIL-CLOSED: without a secret it returns false, so a payment
 * can never be accepted un-verified. We never mock payment success.
 */
@Injectable()
export class RazorpayService {
  private readonly logger = new Logger('Razorpay');

  constructor(@Inject(ENV) private readonly env: ApiEnv) {}

  get keyId(): string {
    return this.env.RAZORPAY_KEY_ID;
  }

  get configured(): boolean {
    return Boolean(this.env.RAZORPAY_KEY_ID && this.env.RAZORPAY_KEY_SECRET);
  }

  /** Create a Razorpay order. In dev (no keys) returns a clearly-marked dev id. */
  async createOrder(amountMinor: number, currency: string, receipt: string): Promise<string> {
    if (!this.configured) {
      this.logger.warn('Razorpay keys not set — returning a dev order id; live checkout is disabled.');
      return `order_dev_${receipt}`;
    }
    const data = await this.request<{ id: string }>('POST', '/orders', { amount: amountMinor, currency, receipt });
    return data.id;
  }

  /** A page on Razorpay where the customer pays once. We send the link
   *  ourselves. Only its payment_link.paid webhook says it was paid. */
  async createPaymentLink(input: { amountMinor: number; currency: string; reference: string; description: string; customer: { name: string; email?: string }; expiresAt: Date; returnUrl: string }): Promise<{ id: string; url: string }> {
    const data = await this.request<{ id: string; short_url: string }>('POST', '/payment_links', {
      amount: input.amountMinor,
      currency: input.currency,
      accept_partial: false,
      reference_id: input.reference,
      description: input.description,
      customer: input.customer,
      expire_by: Math.floor(input.expiresAt.getTime() / 1000),
      notify: { sms: false, email: false },
      reminder_enable: false,
      callback_url: input.returnUrl,
      callback_method: 'get',
    }, LINK_TIMEOUT_MS);
    return { id: data.id, url: data.short_url };
  }

  /** Throws when the link was already paid: Razorpay refuses. */
  async cancelPaymentLink(id: string): Promise<void> {
    await this.request('POST', `/payment_links/${id}/cancel`, {}, LINK_TIMEOUT_MS);
  }

  // ── Subscriptions (institution → platform recurring billing) ──────────────

  /** Create (or re-create) a Razorpay Plan for one billing cycle of a
   *  SubscriptionPlan. Razorpay plans are period-specific, so monthly and
   *  annual cycles of the same logical plan are separate Razorpay plan
   *  objects, created on demand rather than cached — cheap and idempotent
   *  enough for this scale. Dev fallback mirrors createOrder. */
  async createSubscriptionPlan(input: { nameEn: string; amountMinor: number; cycle: 'MONTHLY' | 'ANNUAL' }): Promise<string> {
    if (!this.configured) {
      this.logger.warn('Razorpay keys not set — returning a dev plan id; no recurring billing will occur.');
      return `plan_dev_${input.nameEn.replace(/\s+/g, '_')}_${input.cycle}`;
    }
    const data = await this.request<{ id: string }>('POST', '/plans', {
      period: input.cycle === 'MONTHLY' ? 'monthly' : 'yearly',
      interval: 1,
      item: { name: input.nameEn, amount: input.amountMinor, currency: 'INR' },
    });
    return data.id;
  }

  /** Create a Razorpay Subscription against a plan id (see above). Returns
   *  `shortUrl` — Razorpay's own hosted page where the customer actually
   *  enters payment details to authorize the subscription. Callers that skip
   *  redirecting the customer there (e.g. an administrative grant, not a
   *  real self-serve purchase) must not treat the subscription as paid —
   *  creating this object alone moves no money. */
  /** `start` (days from now, or a date) delays the first charge via Razorpay's own `start_at` —
   *  the customer still authorizes the mandate now, but isn't charged until
   *  the trial ends (used for the self-learning Class plan's 7-day trial;
   *  see StudentSubscriptionsService.subscribe). Omit for an immediate
   *  first charge, same as before this param existed. */
  async createSubscription(razorpayPlanId: string, totalCount: number, start?: number | Date): Promise<{ id: string; shortUrl: string | null }> {
    if (!this.configured || razorpayPlanId.startsWith('plan_dev_')) {
      this.logger.warn('Razorpay Subscriptions not configured — returning a dev subscription id; the institution will not actually be charged.');
      return { id: `sub_dev_${razorpayPlanId.replace(/^plan_dev_/, '')}`, shortUrl: null };
    }
    const data = await this.request<{ id: string; short_url?: string }>('POST', '/subscriptions', {
      plan_id: razorpayPlanId,
      customer_notify: 1,
      total_count: totalCount,
      ...(start ? { start_at: Math.floor((typeof start === 'number' ? Date.now() + start * 86_400_000 : start.getTime()) / 1000) } : {}),
    });
    return { id: data.id, shortUrl: data.short_url ?? null };
  }

  async cancelSubscription(razorpaySubscriptionId: string): Promise<void> {
    if (!this.configured || razorpaySubscriptionId.startsWith('sub_dev_')) {
      this.logger.warn('Razorpay Subscriptions not configured — dev cancel is a no-op.');
      return;
    }
    await this.request('POST', `/subscriptions/${razorpaySubscriptionId}/cancel`, {});
  }

  // ── Route (marketplace settlement / institute payouts) ────────────────────

  /** Onboard an institute as a Razorpay Route linked account. Real onboarding
   *  needs full KYC (business docs, bank proof) submitted via the Razorpay
   *  dashboard/API — this creates the account shell; `kycStatus` on our side
   *  tracks whether Razorpay has since verified it (set via the admin KYC
   *  action once Razorpay confirms, not automated here). */
  async createLinkedAccount(input: { orgName: string; contactEmail: string; contactPhone: string }): Promise<string> {
    if (!this.configured) {
      this.logger.warn('Razorpay keys not set — returning a dev linked-account id; no real payouts will occur.');
      return `acc_dev_${input.orgName.replace(/\s+/g, '_')}`;
    }
    const data = await this.request<{ id: string }>('POST', '/accounts', {
      email: input.contactEmail,
      phone: input.contactPhone,
      legal_business_name: input.orgName,
      business_type: 'educational_institute',
      contact_name: input.orgName,
      profile: { category: 'education', subcategory: 'coaching_institute' },
    });
    return data.id;
  }

  /** Best-effort sync of a Head's self-service KYC submission onto the
   *  Razorpay linked account (PATCH /accounts/{id}) — legal name, PAN, GSTIN,
   *  registered address, and the settlement bank account. This covers the
   *  structured fields Razorpay's account API takes directly; the actual
   *  stakeholder KYC documents (PAN card scan, address/bank proof) are NOT
   *  forwarded here — Razorpay's stakeholder/document upload endpoints need a
   *  real sandbox to integrate against correctly (wrong field names fail
   *  silently against a live account), so that's left as a known gap: this
   *  app stores + lets Super Admin review those documents, who forwards them
   *  to Razorpay (dashboard or a follow-up integration pass) before the real
   *  KYC decision is made. Never throws — caller decides how to handle a
   *  sync failure (submission itself must never be blocked by it). */
  async updateLinkedAccountKyc(
    razorpayAccountId: string,
    input: {
      legalBusinessName: string;
      pan: string;
      gstin?: string;
      addressLine1: string;
      addressLine2?: string;
      addressCity: string;
      addressState: string;
      addressPincode: string;
      bankAccountNumber: string;
      bankIfsc: string;
      beneficiaryName: string;
    },
  ): Promise<{ synced: boolean; error?: string }> {
    if (!this.configured || razorpayAccountId.startsWith('acc_dev_')) {
      this.logger.warn('Razorpay Route not configured — KYC details saved locally only, not synced to Razorpay.');
      return { synced: false, error: 'not_configured' };
    }
    try {
      await this.request('PATCH', `/accounts/${razorpayAccountId}`, {
        legal_business_name: input.legalBusinessName,
        legal_info: { pan: input.pan, gst: input.gstin || undefined },
        profile: {
          addresses: {
            registered: {
              street1: input.addressLine1,
              street2: input.addressLine2 || undefined,
              city: input.addressCity,
              state: input.addressState,
              postal_code: input.addressPincode,
              country: 'IN',
            },
          },
        },
      });
      await this.request('POST', `/accounts/${razorpayAccountId}/products`, {
        product_name: 'route',
        tnc_accepted: true,
        settlements: {
          account_number: input.bankAccountNumber,
          ifsc_code: input.bankIfsc,
          beneficiary_name: input.beneficiaryName,
        },
      });
      return { synced: true };
    } catch (e) {
      this.logger.error(`Razorpay KYC sync failed for ${razorpayAccountId}: ${(e as Error).message}`);
      return { synced: false, error: (e as Error).message };
    }
  }

  /** Split a captured payment to an institute's linked account. */
  async createTransfer(razorpayPaymentId: string, razorpayAccountId: string, amountMinor: number): Promise<string> {
    if (!this.configured || razorpayAccountId.startsWith('acc_dev_')) {
      this.logger.warn('Razorpay Route not configured — returning a dev transfer id; no real payout will occur.');
      return `trf_dev_${razorpayPaymentId}_${amountMinor}`;
    }
    // Razorpay answers with a collection, even for a single transfer.
    const data = await this.request<{ items?: RazorpayTransfer[] }>(
      'POST',
      `/payments/${razorpayPaymentId}/transfers`,
      { transfers: [{ account: razorpayAccountId, amount: amountMinor, currency: 'INR', on_hold: 0 }] },
      TRANSFER_TIMEOUT_MS,
    );
    const transfer = data.items?.[0];
    if (!transfer?.id || transfer.status === 'failed') throw new Error(`Razorpay did not create a transfer for ${razorpayPaymentId}`);
    return transfer.id;
  }

  /** The transfer already made from this payment to this account, if any.
   *  Razorpay has no idempotency key for payment transfers, so this is how a
   *  retry finds out that an earlier attempt, whose answer never reached us,
   *  did pay. A reversed transfer throws: a person has to decide that one. */
  async findTransfer(razorpayPaymentId: string, razorpayAccountId: string): Promise<string | null> {
    if (!this.configured || razorpayAccountId.startsWith('acc_dev_')) return null;
    const data = await this.request<{ items?: RazorpayTransfer[] }>(
      'GET',
      `/payments/${razorpayPaymentId}/transfers`,
      {},
      TRANSFER_TIMEOUT_MS,
    );
    if (!Array.isArray(data.items)) throw new Error(`Could not read the transfers of ${razorpayPaymentId}`);
    const transfer = data.items.find((t) => t.recipient === razorpayAccountId && t.status !== 'failed');
    if (!transfer) return null;
    if (transfer.status === 'reversed' || transfer.status === 'partially_reversed') {
      throw new Error(`Transfer ${transfer.id} was ${transfer.status} at Razorpay — not paying again`);
    }
    return transfer.id;
  }

  // ── Saved payment methods (card tokenization) ──────────────────────────────

  /** One Razorpay Customer per RajyaRank user, created lazily on first "add
   *  card" and reused for every saved card after that. */
  async createCustomer(input: { name?: string; email?: string; contact?: string }): Promise<string> {
    if (!this.configured) {
      this.logger.warn('Razorpay keys not set — returning a dev customer id; card saving is disabled.');
      return `cust_dev_${Date.now()}`;
    }
    const data = await this.request<{ id: string }>('POST', '/customers', {
      name: input.name || 'RajyaRank user',
      email: input.email,
      contact: input.contact,
      fail_existing: 0, // Razorpay dedupes on email/contact — reuse rather than error if one already exists.
    });
    return data.id;
  }

  /** Fetches a payment to read the token_id a save-card checkout produced —
   *  Checkout's own success handler only returns payment_id/signature, not
   *  the token, so this is the one authoritative way to get it. */
  async getPaymentTokenId(paymentId: string): Promise<string | null> {
    if (!this.configured || paymentId.startsWith('pay_dev_')) return null;
    const data = await this.request<{ token_id?: string }>('GET', `/payments/${paymentId}`, {});
    return data.token_id ?? null;
  }

  /** Card display metadata for a freshly-created token — last4/network/type/
   *  expiry, never the PAN or CVV (Razorpay's token vault never returns
   *  those to a merchant, by design). */
  async getTokenCard(
    customerId: string,
    tokenId: string,
  ): Promise<{ last4: string; network: string; type: string; issuer: string | null; expiryMonth: number; expiryYear: number } | null> {
    if (!this.configured || customerId.startsWith('cust_dev_')) return null;
    const data = await this.request<{
      card?: { last4: string; network: string; type: string; issuer?: string; expiry_month: number; expiry_year: number };
    }>('GET', `/customers/${customerId}/tokens/${tokenId}`, {});
    if (!data.card) return null;
    return {
      last4: data.card.last4,
      network: data.card.network,
      type: data.card.type,
      issuer: data.card.issuer ?? null,
      expiryMonth: data.card.expiry_month,
      expiryYear: data.card.expiry_year,
    };
  }

  /** Refunds the nominal ₹1 authorization used to mint a card token — the
   *  user's saved card ends up net-charged ₹0 (the hold clears in a few
   *  days per normal card-network refund timelines). */
  async refundPayment(paymentId: string, amountMinor: number): Promise<void> {
    if (!this.configured || paymentId.startsWith('pay_dev_')) {
      this.logger.warn('Razorpay keys not set — dev refund is a no-op.');
      return;
    }
    await this.request('POST', `/payments/${paymentId}/refund`, { amount: amountMinor });
  }

  /** Removes a saved card from Razorpay's token vault — the local
   *  SavedPaymentMethod row is soft-deleted by the caller regardless of
   *  whether this succeeds, matching the resilience pattern already used for
   *  Route linked-account/subscription cancellation. */
  async deleteToken(customerId: string, tokenId: string): Promise<void> {
    if (!this.configured || customerId.startsWith('cust_dev_')) {
      this.logger.warn('Razorpay keys not set — dev token delete is a no-op.');
      return;
    }
    await this.request('DELETE', `/customers/${customerId}/tokens/${tokenId}`, {});
  }

  private async request<T>(method: string, path: string, body: Record<string, unknown>, timeoutMs?: number): Promise<T> {
    const auth = Buffer.from(`${this.env.RAZORPAY_KEY_ID}:${this.env.RAZORPAY_KEY_SECRET}`).toString('base64');
    // fetch (undici) throws on a GET/HEAD request carrying a body — every
    // caller so far passed one anyway (harmless for POST/PATCH/DELETE), but
    // the new GET-based token/payment lookups below need it actually omitted.
    const hasBody = method !== 'GET' && Object.keys(body).length > 0;
    const res = await fetch(`https://api.razorpay.com/v1${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Basic ${auth}` },
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
      ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Razorpay ${method} ${path} failed: ${res.status} ${body}`);
    }
    return (await res.json()) as T;
  }

  /** HMAC of `${orderId}|${paymentId}` with key secret === signature. */
  verifyPaymentSignature(providerOrderId: string, paymentId: string, signature: string): boolean {
    if (!this.env.RAZORPAY_KEY_SECRET) return false;
    const expected = createHmac('sha256', this.env.RAZORPAY_KEY_SECRET)
      .update(`${providerOrderId}|${paymentId}`)
      .digest('hex');
    return safeEqual(expected, signature);
  }

  /** HMAC of `${paymentId}|${subscriptionId}` with key secret === signature —
   *  a different formula from order payments (verifyPaymentSignature above),
   *  per Razorpay's Checkout-for-Subscriptions contract. */
  verifySubscriptionPaymentSignature(subscriptionId: string, paymentId: string, signature: string): boolean {
    if (!this.env.RAZORPAY_KEY_SECRET) return false;
    const expected = createHmac('sha256', this.env.RAZORPAY_KEY_SECRET)
      .update(`${paymentId}|${subscriptionId}`)
      .digest('hex');
    return safeEqual(expected, signature);
  }

  /** HMAC of the raw request body with the webhook secret === signature. */
  verifyWebhookSignature(rawBody: string, signature: string): boolean {
    if (!this.env.RAZORPAY_WEBHOOK_SECRET) return false;
    const expected = createHmac('sha256', this.env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex');
    return safeEqual(expected, signature);
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
