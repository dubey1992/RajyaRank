// Buys, changes and cancels self-learning plans by clicking, against a LOCAL
// stack whose API was started with razorpay-stand-in.cjs and these made-up
// values: RAZORPAY_KEY_ID=rzp_test_local RAZORPAY_KEY_SECRET=local-secret
// RAZORPAY_WEBHOOK_SECRET=local-hook. No real payment is made.
import { chromium, request } from '@playwright/test';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/plan-payment-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const DAY = 86_400_000;
const hmac = (secret, text) => createHmac('sha256', secret).update(text).digest('hex');
const razorpay = async (path = '') => (await fetch(`http://127.0.0.1:4555/${path}`)).json();
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };

async function call(ctx, method, path, data) {
  const csrf = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx.fetch(`${API}${path}`, { method, headers: { 'x-csrf-token': csrf }, ...(data ? { data } : {}) });
  const body = await res.json().catch(() => ({}));
  return { status: res.status(), code: body.error?.code, data: body.data };
}
async function hook(event, id, endInDays, eventId = `evt_${Date.now()}_${Math.random()}`, secret = 'local-hook') {
  const raw = JSON.stringify({ event: `subscription.${event}`, payload: { subscription: { entity: { id, current_end: endInDays ? Math.floor((Date.now() + endInDays * DAY) / 1000) : null } } } });
  const res = await fetch(`${API}/webhooks/razorpay`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac(secret, raw), 'x-razorpay-event-id': eventId }, body: raw });
  return res.status;
}
async function student() {
  const ctx = await request.newContext();
  const phone = `94${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  await call(ctx, 'POST', '/auth/student/otp/request', { phone });
  const r = await call(ctx, 'POST', '/auth/student/otp/verify', { phone, code: '555555' });
  if (r.status >= 400) throw new Error(JSON.stringify(r));
  return ctx;
}
const mine = async (ctx) => (await call(ctx, 'GET', '/self-learning/plans/mine')).data;
const days = (m) => Math.round((new Date(m.currentPeriodEnd) - Date.now()) / DAY);
const browser = await chromium.launch();
// A made-up payment window with the same shape as Razorpay's.
const WINDOW = `window.Razorpay = function (o) { this.open = () => {
  const d = document.createElement('div');
  d.style = 'position:fixed;inset:0;background:#0008;display:grid;place-items:center;z-index:99';
  d.innerHTML = '<div style="background:#fff;padding:32px;border-radius:12px;display:grid;gap:12px"><b>Made-up payment window</b><button id="pay">Approve payment</button><button id="shut">Close without paying</button></div>';
  document.body.append(d);
  window.subId = o.subscription_id;
  d.querySelector('#shut').onclick = () => d.remove();
  d.querySelector('#pay').onclick = async () => { d.remove(); const razorpay_payment_id = 'pay_t' + Date.now(); o.handler({ razorpay_payment_id, razorpay_signature: await window.sign(razorpay_payment_id + '|' + o.subscription_id) }); };
}; };`;
async function plansPage(ctx, locale = 'en', viewport = { width: 1100, height: 1000 }) {
  const c = await browser.newContext({ storageState: await ctx.storageState(), viewport });
  await c.exposeFunction('sign', (text) => hmac('local-secret', text));
  await c.route('**/checkout.razorpay.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: WINDOW }));
  const page = await c.newPage();
  await page.goto(`${WEB}/${locale}/self-learning/plans`, { waitUntil: 'networkidle' });
  return page;
}
/** Press the button under one plan's heading. */
async function choose(page, plan, button) {
  await page.getByRole('heading', { name: plan, exact: true }).locator('xpath=ancestor::*[.//button][1]').getByRole('button', { name: button }).first().click();
}
const open = async (page, plan) => {
  await choose(page, plan, 'Subscribe monthly');
  await page.getByText('Made-up payment window').waitFor();
  return page.evaluate(() => window.subId);
};
const pay = async (page) => {
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Approve payment' }).click()]);
  await page.waitForLoadState('networkidle');
};

try {
  const a = await student();
  const page = await plansPage(a);
  const first = await open(page, 'Subject');
  await page.screenshot({ path: `${SHOTS}/1-payment-window.png` });
  await page.getByRole('button', { name: 'Close without paying' }).click();
  await page.reload({ waitUntil: 'networkidle' });
  await page.screenshot({ path: `${SHOTS}/2-closed-without-paying.png` });
  check('closed window: no plan', (await mine(a)) == null, await mine(a));
  check('closed window: page shows no plan', (await page.getByText("You're currently on").count()) === 0);
  check('approval without a trial does not start it', (await hook('authenticated', first)) < 300 && (await mine(a)) == null);

  check('trying again uses the same subscription', (await open(page, 'Subject')) === first);
  await pay(page);
  await page.getByText("You're currently on the Subject plan").waitFor();
  await page.screenshot({ path: `${SHOTS}/3-subject-active.png` });
  check('payment starts Subject', (await mine(a)).planCode === 'SUBJECT' && (await mine(a)).status === 'ACTIVE', await mine(a));
  check('webhook accepted', (await hook('charged', first, 30, 'evt_same_' + first)) < 300);
  check('same webhook again accepted', (await hook('charged', first, 30, 'evt_same_' + first)) < 300);
  check('one payment gives one month', days(await mine(a)) >= 28 && days(await mine(a)) <= 31, await mine(a));
  check('wrong webhook signature refused', (await hook('charged', first, 300, undefined, 'wrong')) >= 400 && days(await mine(a)) <= 31);

  const second = await open(page, 'Class');
  await page.getByRole('button', { name: 'Close without paying' }).click();
  check('abandoned upgrade keeps Subject', (await mine(a)).planCode === 'SUBJECT' && !(await razorpay()).cancelled.includes(first));
  const b = await student();
  const theft = await call(b, 'POST', '/self-learning/plans/subscribe/verify', { subscriptionId: second, razorpayPaymentId: 'pay_x', razorpaySignature: hmac('local-secret', `pay_x|${second}`) });
  check('another student cannot claim it', theft.status === 404 && (await mine(b)) == null, theft);
  const forged = await call(a, 'POST', '/self-learning/plans/subscribe/verify', { subscriptionId: second, razorpayPaymentId: 'pay_x', razorpaySignature: 'nope' });
  check('forged signature refused', forged.code === 'PAYMENT_SIGNATURE_INVALID', forged);

  await open(page, 'Class');
  await pay(page);
  await page.getByText('Class plan (trial)').waitFor();
  await page.screenshot({ path: `${SHOTS}/4-class-trial.png` });
  check('Class trial lasts 7 days', (await mine(a)).status === 'TRIALING' && days(await mine(a)) === 7, await mine(a));
  check('Subject is cancelled at Razorpay', (await razorpay()).cancelled.filter((x) => x === first).length === 1, await razorpay());
  await hook('cancelled', first);
  check('late news about Subject changes nothing', (await mine(a)).planCode === 'CLASS');
  await hook('charged', second, 37);
  check('first charge makes Class active', (await mine(a)).status === 'ACTIVE' && days(await mine(a)) === 37, await mine(a));

  await choose(page, 'Free', 'Choose');
  await page.getByText("You're currently on the Free plan").waitFor();
  await page.screenshot({ path: `${SHOTS}/5-free.png` });
  check('choosing Free cancels Class at Razorpay', (await razorpay()).cancelled.includes(second));

  // Paid in the window, but the browser never came back.
  const pageB = await plansPage(b, 'hi', { width: 390, height: 844 });
  await pageB.getByRole('button', { name: 'मासिक लें' }).first().click();
  await pageB.getByText('Made-up payment window').waitFor();
  const lost = await pageB.evaluate(() => window.subId);
  await hook('charged', lost, 30);
  await pageB.reload({ waitUntil: 'networkidle' });
  await pageB.screenshot({ path: `${SHOTS}/6-hindi-phone.png` });
  check('webhook alone starts the plan', (await mine(b))?.status === 'ACTIVE', await mine(b));
  await razorpay('fail');
  await pageB.getByRole('button', { name: 'प्लान रद्द करें' }).click();
  await pageB.getByRole('button', { name: 'हाँ, रद्द करें' }).click();
  await pageB.getByText('आपका प्लान रद्द कर दिया गया है।').waitFor();
  check('cancel works even if Razorpay is down', (await mine(b)).status === 'CANCELED');
  await razorpay('ok');
  await hook('charged', lost, 60);
  check('a later charge does not bring it back, and cancels again', (await mine(b)).status === 'CANCELED' && (await razorpay()).cancelled.includes(lost));
  check('signed out refused', (await call(await request.newContext(), 'POST', '/self-learning/plans/subscribe', { planId: 'x', billingCycle: 'MONTHLY' })).status === 401);
} catch (e) {
  failures++;
  console.log('STOPPED', e.message);
} finally {
  await browser.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
