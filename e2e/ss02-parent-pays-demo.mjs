// Walks SS-02 (a parent pays for a child under 18) against a LOCAL stack, by
// clicking. Start the API as described in plan-payment-demo.mjs, and send its
// output to the file named in API_LOG so the log can be checked for tokens.
// No real payment is made. Puts the switch back at the end.
import { chromium, request } from '@playwright/test';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/ss02-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const hmac = (secret, text) => createHmac('sha256', secret).update(text).digest('hex');
const razorpay = async () => (await fetch('http://127.0.0.1:4555/')).json();
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };

// Catches the emails a local API sends to port 1025.
const mails = [];
const smtp = net.createServer((sock) => {
  let buf = '', data = false;
  sock.write('220 local\r\n');
  sock.on('error', () => {});
  sock.on('data', (d) => {
    buf += d.toString('utf8');
    for (;;) {
      const end = data ? '\r\n.\r\n' : '\r\n';
      const i = buf.indexOf(end);
      if (i < 0) return;
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + end.length);
      if (data) { mails.push(decode(chunk.replace(/\r\n\.\./g, '\r\n.'))); data = false; sock.write('250 ok\r\n'); }
      else if (/^DATA/i.test(chunk)) { data = true; sock.write('354 go\r\n'); }
      else if (/^QUIT/i.test(chunk)) sock.end('221 bye\r\n');
      else sock.write('250 ok\r\n');
    }
  });
}).listen(1025);
function decode(raw) {
  const [head, ...rest] = raw.split('\r\n\r\n');
  const body = rest.join('\r\n\r\n');
  const html = /base64/i.test(head)
    ? Buffer.from(body, 'base64').toString('utf8')
    : Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
  return { head, html };
}
/** The nth email to this address that has what we look for. */
async function mail(address, pattern, nth = 1) {
  for (let i = 0; i < 60; i++) {
    const hit = mails.filter((m) => m.head.includes(address) && pattern.test(m.html))[nth - 1];
    if (hit) return { html: hit.html, found: hit.html.match(pattern)[1] };
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email to ${address} matching ${pattern}`);
}
const CODE = />(\d{6})</;
const LINK = /href="([^"]+\/pay#[\w-]+)"/;

async function call(ctx, method, path, data) {
  const csrf = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx.fetch(`${API}${path}`, { method, headers: { 'x-csrf-token': csrf }, ...(data ? { data } : {}) });
  const body = await res.json().catch(() => ({}));
  return { status: res.status(), code: body.error?.code, message: body.error?.message, data: body.data };
}
async function student(dob, name, locale = 'en') {
  const ctx = await request.newContext();
  const phone = `94${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  await call(ctx, 'POST', '/auth/student/otp/request', { phone });
  await call(ctx, 'POST', '/auth/student/otp/verify', { phone, code: '555555' });
  const [exam] = (await call(ctx, 'GET', '/self-learning/exam-options')).data;
  await call(ctx, 'PATCH', '/auth/me/profile', { displayName: name });
  const r = await call(ctx, 'POST', '/self-learning/onboard', { dateOfBirth: dob, targetExamId: exam.examId, locale });
  if (r.status >= 400) throw new Error(JSON.stringify(r));
  return ctx;
}
const browser = await chromium.launch();
// A made-up payment window with the same shape as Razorpay's.
const WINDOW = `window.Razorpay = function (o) { this.open = () => {
  window.opened = o;
  const d = document.createElement('div');
  d.style = 'position:fixed;inset:0;background:#0008;display:grid;place-items:center;z-index:99';
  d.innerHTML = '<div style="background:#fff;padding:32px;border-radius:12px;display:grid;gap:12px"><b>Made-up payment window</b><button id="pay">Approve payment</button><button id="shut">Close without paying</button></div>';
  document.body.append(d);
  d.querySelector('#shut').onclick = () => d.remove();
  d.querySelector('#pay').onclick = async () => { d.remove(); const id = 'pay_t' + Date.now(); o.handler({ razorpay_payment_id: id, razorpay_signature: await window.sign(o.order_id ? o.order_id + '|' + id : id + '|' + o.subscription_id) }); };
}; };`;
async function pageFor(ctx, viewport = { width: 1100, height: 950 }) {
  const c = await browser.newContext({ ...(ctx ? { storageState: await ctx.storageState() } : {}), viewport });
  await c.exposeFunction('sign', (text) => hmac('local-secret', text));
  await c.route('**/checkout.razorpay.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: WINDOW }));
  return c.newPage();
}
const PHONE = { width: 390, height: 844 };
const planCard = (page, plan) => page.getByRole('heading', { name: plan, exact: true }).locator('xpath=ancestor::*[.//button][1]');
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function giveEmail(page, address) {
  await page.getByLabel("Parent's email").fill(address);
  await page.getByLabel("Parent's mobile number").fill('9812345678');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the email').fill((await mail(address, CODE)).found);
  await page.getByRole('button', { name: 'Confirm' }).click();
}

const boss = await request.newContext();
await call(boss, 'POST', '/auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: 'RajyaRank@Dev1' });
const flag = async () => (await call(boss, 'GET', '/admin/feature-flags')).data.find((f) => f.key === 'parent_pays');
const set = (enabled) => call(boss, 'PUT', '/admin/feature-flags/parent_pays', { enabled });
const before = await flag();
try {
  await set(false);
  const products = (await call(boss, 'GET', '/products')).data;
  const plus = products.find((p) => p.kind === 'SUBSCRIPTION');
  const child = await student('2014-05-01', 'Asha Rani');
  const adult = await student('1995-05-01', 'Ravi Das');
  check('switch off: a child still gets the payment', (await call(child, 'POST', '/orders', { productId: plus.id })).data?.providerOrderId);

  const admin = await pageFor(boss);
  await admin.goto(`${ADMIN}/en/admin/feature-switches`);
  const card = admin.locator('[data-feature="parent_pays"]');
  await card.getByRole('button', { name: 'Turn on' }).click();
  await card.getByText('On for everyone').waitFor();
  await card.scrollIntoViewIfNeeded();
  await admin.screenshot({ path: `${SHOTS}/01-switch.png` });

  // The server refuses, whatever the page does
  const plans = (await call(child, 'GET', '/self-learning/plans')).data;
  const id = (code) => plans.find((p) => p.code === code).id;
  const made = (await razorpay()).orders.length;
  for (const [what, path, body] of [['an item', '/orders', { productId: plus.id }], ['a plan', '/self-learning/plans/subscribe', { planId: id('SUBJECT'), billingCycle: 'MONTHLY' }], ['a saved card', '/payment-methods/setup-intent']]) {
    const r = await call(child, 'POST', path, body);
    check(`child refused: ${what}`, r.status === 409 && r.code === 'PARENT_PAYMENT_REQUIRED', r);
  }
  check('nothing reached Razorpay', (await razorpay()).orders.length === made);
  check('adult pays as before', !!(await call(adult, 'POST', '/orders', { productId: plus.id })).data?.razorpayCustomerId);
  check('adult can’t send a parent link', (await call(adult, 'POST', '/student/parent-payments', { productId: plus.id })).code === 'CONFLICT');
  check('child can take the free plan', (await call(child, 'POST', '/self-learning/plans/subscribe', { planId: id('FREE'), billingCycle: 'MONTHLY' })).status < 300);
  check('signed out can’t ask', (await call(await request.newContext(), 'POST', '/student/parent-payments', { productId: plus.id })).status === 401);

  // A plan, by clicking. No parent email yet, so the child is asked for one
  const address = `mum${Date.now()}@example.com`;
  const page = await pageFor(child);
  await page.goto(`${WEB}/en/self-learning/plans`, { waitUntil: 'networkidle' });
  check('no tracking for a child', await page.evaluate(() => 'noTracking' in document.body.dataset));
  await planCard(page, 'Class').getByRole('button', { name: 'Subscribe monthly' }).click();
  await page.getByRole('button', { name: 'Ask my parent to pay' }).waitFor();
  await page.screenshot({ path: `${SHOTS}/02-ask-my-parent.png` });
  check('child never sees the payment window', (await page.evaluate(() => window.opened)) === undefined);
  await page.getByRole('button', { name: 'Ask my parent to pay' }).click();
  await page.getByText('First, confirm your parent’s email').waitFor();
  await page.screenshot({ path: `${SHOTS}/03-parent-email.png` });
  await giveEmail(page, address);
  await page.getByText('Waiting for your parent').waitFor();
  await page.screenshot({ path: `${SHOTS}/04-waiting.png` });
  await page.reload({ waitUntil: 'networkidle' });
  check('still waiting after a reload', await page.getByText(`link sent to ${address}`).isVisible());
  await page.goto(`${WEB}/en/account`, { waitUntil: 'networkidle' });
  check('waiting shows on the account page', await page.getByText(`link sent to ${address}`).isVisible());
  const listed = await call(child, 'GET', '/student/parent-payments');
  const first = await mail(address, LINK);
  const token = first.found.split('#')[1];
  check('the child is never given the token', !JSON.stringify(listed).includes(token) && listed.data.length === 1);
  check('email: name, price, trial, renewal, 7 days', /Asha asked you to pay/.test(first.html) && /₹349\.00/.test(first.html) && /first 7 days are free/.test(first.html) && /every month until the plan is cancelled/.test(first.html) && /works for 7 days/.test(first.html));
  const show = await browser.newPage({ viewport: { width: 640, height: 760 } });
  await show.setContent(first.html);
  await show.screenshot({ path: `${SHOTS}/05-email.png`, fullPage: true });

  // The parent, on their own phone, not signed in
  const mum = await pageFor(null, PHONE);
  const seen = [];
  mum.on('request', (r) => seen.push(r.url()));
  await mum.goto(first.found);
  await mum.getByRole('heading', { name: 'Asha asked you to pay' }).waitFor();
  await mum.screenshot({ path: `${SHOTS}/06-parent-page.png`, fullPage: true });
  check('parent page fits a phone', await fits(mum));
  check('token leaves the address bar', !mum.url().includes(token), mum.url());
  check('token is in no web address', !seen.some((u) => u.includes(token)));
  check('hidden from search, no tracking, no WhatsApp', (await mum.locator('meta[name="robots"]').getAttribute('content')).includes('noindex') && (await mum.evaluate(() => 'noTracking' in document.body.dataset)) && (await mum.locator('a[href*="wa.me"]').count()) === 0);
  await mum.reload();
  await mum.getByRole('button', { name: 'Start the free trial' }).click();
  await mum.getByRole('button', { name: 'Close without paying' }).click();
  check('closed window: no plan', (await call(child, 'GET', '/self-learning/plans/mine')).data?.planCode !== 'CLASS');
  await mum.getByRole('button', { name: 'Start the free trial' }).click();
  await mum.getByText('Made-up payment window').waitFor();
  check('no card is offered to save on the child', (await mum.evaluate(() => 'customer_id' in window.opened)) === false);
  await mum.getByRole('button', { name: 'Approve payment' }).click();
  await mum.getByRole('heading', { name: 'Thank you, payment received' }).waitFor();
  await mum.screenshot({ path: `${SHOTS}/07-thank-you.png` });
  const mine = (await call(child, 'GET', '/self-learning/plans/mine')).data;
  check('the plan starts for the child', mine?.planCode === 'CLASS' && mine.status === 'TRIALING', mine);
  await page.goto(`${WEB}/en/self-learning/plans`, { waitUntil: 'networkidle' });
  check('child no longer waiting', (await page.getByText('Waiting for your parent').count()) === 0);
  await page.screenshot({ path: `${SHOTS}/08-child-has-plan.png` });
  const again = await pageFor(null, PHONE);
  await again.goto(first.found);
  await again.getByRole('heading', { name: 'This link has expired' }).waitFor();
  await again.screenshot({ path: `${SHOTS}/09-used-link.png` });
  check('a used link has expired', true);
  await again.goto(`${WEB}/en/pay#short`);
  await again.getByRole('heading', { name: 'This link has expired' }).waitFor();
  check('a cut-off link says the same', true);

  // An item: consent is known now. The parent closes the browser after paying,
  // so only Razorpay's message to the server finishes it
  await page.goto(`${WEB}/en/pricing`, { waitUntil: 'networkidle' });
  await page.locator('article', { hasText: plus.titleEn }).getByRole('button', { name: 'Buy now' }).click();
  await page.getByRole('button', { name: 'Ask my parent to pay' }).click();
  await page.getByText('Waiting for your parent').waitFor();
  await page.screenshot({ path: `${SHOTS}/10-item-waiting.png` });
  const old = await mail(address, LINK, 2);
  await page.getByRole('button', { name: 'Send a new link' }).click();
  const fresh = await mail(address, LINK, 3);
  await again.goto(old.found);
  await again.getByRole('heading', { name: 'This link has expired' }).waitFor();
  check('a newer link ends the older one', old.found !== fresh.found);
  await again.goto(fresh.found);
  await again.getByRole('button', { name: /^Pay ₹/ }).click();
  await again.getByText('Made-up payment window').waitFor();
  const order = await again.evaluate(() => window.opened.order_id);
  const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: `pay_h${Date.now()}`, order_id: order } } } });
  const hook = await fetch(`${API}/webhooks/razorpay`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac('local-hook', raw), 'x-razorpay-event-id': `evt_${Date.now()}` }, body: raw });
  const owned = (await call(child, 'GET', '/student/entitlements')).data;
  check('the webhook alone starts the item', hook.status < 300 && owned.some((e) => e.productId === plus.id && e.status === 'ACTIVE'), owned);
  check('no customer or saved card on the child', (await call(child, 'GET', '/payment-methods')).data.length === 0);

  // Hindi, on a phone
  const child2 = await student('2013-05-01', 'अनीता कुमारी', 'hi');
  const address2 = `papa${Date.now()}@example.com`;
  await call(child2, 'POST', '/student/parent-consent/request', { parentPhone: '9812345678', parentEmail: address2 });
  await call(child2, 'POST', '/student/parent-consent/verify', { code: (await mail(address2, CODE)).found });
  const hi = await pageFor(child2, PHONE);
  await hi.goto(`${WEB}/hi/self-learning/plans`, { waitUntil: 'networkidle' });
  await hi.getByRole('button', { name: 'मासिक लें' }).first().click();
  await hi.getByRole('button', { name: 'अभिभावक से भुगतान कराएँ' }).click();
  await hi.getByText('अभिभावक के भुगतान का इंतज़ार है').waitFor();
  await hi.screenshot({ path: `${SHOTS}/11-hindi-child.png` });
  check('Hindi child page fits a phone', await fits(hi));
  const papa = await pageFor(null, PHONE);
  const hiMail = await mail(address2, LINK);
  await papa.goto(hiMail.found);
  await papa.getByRole('heading', { name: /अनीता ने आपसे/ }).waitFor();
  await papa.screenshot({ path: `${SHOTS}/12-hindi-parent.png`, fullPage: true });
  check('Hindi parent page fits a phone', await fits(papa));

  await set(false);
  check('switch off: a link already sent still opens', (await call(await request.newContext(), 'POST', '/parent-payments/view', { token: hiMail.found.split('#')[1] })).data?.open === true);
  if (process.env.API_LOG) {
    const log = fs.readFileSync(process.env.API_LOG, 'utf8');
    check('no token in the API log', log.length > 1000 && ![first, old, fresh, hiMail].some((m) => log.includes(m.found.split('#')[1])));
  }
} catch (e) {
  check('no crash', false, e.stack);
} finally {
  await set(before.enabled);
  await browser.close();
  smtp.close();
  process.exitCode = failures ? 1 : 0;
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
}
