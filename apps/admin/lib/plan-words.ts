import type { PlanStudentEvent, PlanStudentRow, PlanStudentStatus } from '@rajyarank/contracts';
import { formatDate } from '@rajyarank/ui';

export const inr = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { maximumFractionDigits: minor % 100 && minor < 10_000 ? 2 : 0 })}`;

export const PLAN_STATUS: Record<PlanStudentStatus, { hi: string; en: string; tone: string }> = {
  FREE: { hi: 'मुफ़्त दिन', en: 'Free days', tone: 'bg-teal-100 text-success' },
  FREE_ENDED: { hi: 'मुफ़्त दिन पूरे', en: 'Free ended', tone: 'bg-line text-ink' },
  ACTIVE: { hi: 'चालू', en: 'Active', tone: 'bg-teal-100 text-success' },
  ENDING: { hi: '7 दिन में खत्म', en: 'Ends in 7 days', tone: 'bg-amber-100 text-amber-900' },
  GRACE: { hi: '3 अतिरिक्त दिन', en: '3 extra days', tone: 'bg-orange-100 text-danger' },
  PAYMENT_FAILED: { hi: 'भुगतान विफल', en: 'Payment failed', tone: 'bg-orange-100 text-danger' },
  ENDED: { hi: 'प्लान खत्म', en: 'Plan ended', tone: 'bg-line text-ink' },
};

const METHOD: Record<string, { hi: string; en: string }> = {
  upi: { hi: 'UPI', en: 'UPI' }, card: { hi: 'कार्ड', en: 'card' }, netbanking: { hi: 'नेट बैंकिंग', en: 'net banking' }, wallet: { hi: 'वॉलेट', en: 'wallet' }, emandate: { hi: 'बैंक मैंडेट', en: 'bank mandate' },
};
const methodName = (m: unknown, hi: boolean) => (typeof m === 'string' ? (METHOD[m]?.[hi ? 'hi' : 'en'] ?? m) : null);

export function paidByText(row: Pick<PlanStudentRow, 'paidBy'>, hi: boolean): string {
  if (!row.paidBy) return hi ? 'अभी नहीं' : 'Not yet';
  const who = { STUDENT: hi ? 'छात्र' : 'Student', PARENT: hi ? 'अभिभावक' : 'Parent', AUTOPAY: hi ? 'ऑटोपे' : 'Autopay' }[row.paidBy.who];
  return [who, methodName(row.paidBy.method, hi)].filter(Boolean).join(', ');
}

const REMINDER: Record<string, { hi: string; en: string }> = {
  FREE_3: { hi: 'मुफ़्त दिन जल्द पूरे होंगे', en: 'free days end soon' }, FREE_1: { hi: 'मुफ़्त दिन कल पूरे होंगे', en: 'free days end tomorrow' }, FREE_0: { hi: 'मुफ़्त दिन पूरे', en: 'free days end or have ended' },
  PLAN_7: { hi: 'प्लान जल्द खत्म होगा', en: 'plan ends soon' }, PLAN_3: { hi: 'प्लान 2 या 3 दिन में खत्म', en: 'plan ends in 2 or 3 days' }, PLAN_1: { hi: 'प्लान आज या कल खत्म', en: 'plan ends today or tomorrow' },
  GRACE: { hi: '3 अतिरिक्त दिन शुरू', en: '3 extra days started' }, PAUSED: { hi: 'प्लान रुक गया', en: 'plan paused' },
};

export function whoText(e: PlanStudentEvent, hi: boolean): string {
  if (e.who === 'STAFF') return e.staffName ?? (hi ? 'स्टाफ़' : 'Staff');
  return { STUDENT: hi ? 'छात्र' : 'Student', PARENT: hi ? 'अभिभावक' : 'Parent', SYSTEM: hi ? 'सिस्टम' : 'System', RAZORPAY: 'Razorpay' }[e.who];
}

/** What a timeline row adds to its title: amount, length, dates, reason. */
export function eventFacts(e: PlanStudentEvent, planName: (code: string) => string, hi: boolean): string[] {
  const f = e.facts;
  const L = (h: string, en: string) => (hi ? h : en);
  const date = (v: unknown) => formatDate(String(v));
  const months = Number(f.months);
  const EMAIL: Record<string, string> = { QUEUED: L('ईमेल: भेजा जा रहा है', 'Email: on its way'), NO_ADDRESS: L('ईमेल: पता नहीं है', 'Email: no address'), TURNED_OFF: L('ईमेल: छात्र ने बंद किया है', 'Email: turned off by the student') };
  const out = [
    f.titleEn ? String(hi ? f.titleHi : f.titleEn) : null,
    f.planCodeBefore && f.planCodeBefore !== f.planCode ? `${planName(String(f.planCodeBefore))} → ${planName(String(f.planCode))}` : f.planCode ? planName(String(f.planCode)) : null,
    typeof f.amountMinor === 'number' ? inr(f.amountMinor) : null,
    months ? L(`${months} महीने`, `${months} ${months === 1 ? 'month' : 'months'}`) : null,
    f.days ? L(`${f.days} दिन`, `${f.days} days`) : null,
    methodName(f.method, hi),
    f.via === 'CODE' ? L('कोड से', 'With a code') : f.via === 'REQUEST' ? L('पूछने पर, अभिभावक की हाँ से', 'Asked, and the parent said yes') : null,
    f.waiting ? L('मौजूदा प्लान के बाद शुरू होगा', 'Starts after the current plan') : null,
    f.kind ? (REMINDER[String(f.kind)]?.[hi ? 'hi' : 'en'] ?? String(f.kind)) : null,
    e.action === 'student_plan.reminder_email' ? (e.ok ? L('पहुँचा', 'Delivered') : L('नहीं पहुँचा', 'Not delivered')) : null,
    f.inApp === true ? L('ऐप में: दिखाया गया', 'In the app: shown') : f.inApp === false ? L('ऐप में: छात्र ने बंद किया है', 'In the app: turned off by the student') : null,
    f.email ? (EMAIL[String(f.email)] ?? null) : null,
    f.endedAtBefore && f.endsAt ? L(`${date(f.endedAtBefore)} से ${date(f.endsAt)} तक`, `End date ${date(f.endedAtBefore)} → ${date(f.endsAt)}`) : f.endsAt ? L(`${date(f.endsAt)} तक`, `Until ${date(f.endsAt)}`) : null,
    f.firstChargeAt ? L(`पहला भुगतान ${date(f.firstChargeAt)}`, `First charge ${date(f.firstChargeAt)}`) : null,
    f.razorpayPaymentId ? String(f.razorpayPaymentId) : null,
    f.reason ? L(`कारण: ${f.reason}`, `Reason: ${f.reason}`) : null,
  ];
  return out.filter((x): x is string => Boolean(x));
}
