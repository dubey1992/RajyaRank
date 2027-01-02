import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';

/** The New sign-ups page in the admin portal (docs/sign-up-approval.md): the
 *  menu entry, the three tabs, approving and rejecting, students who came by an
 *  institute's link, and notifications on a phone. Needs the API without VAPID
 *  keys, the admin site, AUTH_DEV_SKIP_MFA=true on the API, and DATABASE_URL
 *  set to the database it uses (a copy: this adds students). It turns
 *  student_sign_up_approval and sign_in_options on, and puts both back. Set SHOTS to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';
const LIST = 'admin/sign-up-approvals';
// A made-up public key of the right length.
const KEY = `B${'A'.repeat(86)}`;
let admin: APIRequestContext;
const SWITCHES = ['sign_in_options', 'student_sign_up_approval'] as const;
const before: Record<string, boolean> = {};
let run = '';

const TEXT = {
  hi: {
    title: 'नए साइन अप', menu: 'मेन्यू खोलें', noNumber: 'अभी नंबर नहीं दिया', waited: '3 घंटे से इंतज़ार में', call: 'कॉल करें', approve: 'मंज़ूर करें', reject: 'अस्वीकार करें',
    approved: 'को मंज़ूर किया गया।', rejected: 'को अस्वीकार किया गया।', rejectedTab: /^अस्वीकृत/, approvedTab: /^मंज़ूर/, note: /^नोट/, how: 'कैसे मंज़ूर हुए', byUs: 'हमारी टीम ने मंज़ूर किया', none: 'अभी कोई छात्र इंतज़ार में नहीं है।',
    message: (n: string) => `नमस्ते! यह RajyaRank की टीम है। हम ${n} के RajyaRank खाते के बारे में बात करना चाहते हैं।`,
  },
  en: {
    title: 'New sign-ups', menu: 'Open navigation menu', noNumber: 'No number yet', waited: 'Waiting for 3 hours', call: 'Call', approve: 'Approve', reject: 'Reject',
    approved: 'is approved.', rejected: 'is rejected.', rejectedTab: /^Rejected/, approvedTab: /^Approved/, note: /^Note/, how: 'How they were approved', byUs: 'Approved by our team', none: 'No students are waiting right now.',
    message: (n: string) => `Hello! This is the RajyaRank team. We’d like to talk about ${n}’s RajyaRank account.`,
  },
};

async function setSwitch(enabled: boolean, key: string = 'student_sign_up_approval') {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function signIn(page: Page, who = 'super-admin@rajyarank.dev') {
  const res = await page.request.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: who, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBe(true);
}
/** A real sign-up, whose own session then shows whether they can come in. */
async function newStudent(name: string, { phone, referralCode, hoursAgo = 0 }: { phone?: string; referralCode?: string; hoursAgo?: number } = {}) {
  const email = `${name.toLowerCase()}-${run}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const session = await request.newContext();
  const res = await session.post(`${API}/api/v1/auth/student/email-code/verify`, { data: { email, code: '555555', referralCode } });
  expect(res.ok(), await res.text()).toBe(true);
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  const displayName = `${name} ${run}`;
  await prisma.user.update({ where: { id }, data: { displayName } });
  await prisma.studentSignUpApproval.update({ where: { userId: id }, data: { contactPhone: phone ?? null, requestedAt: new Date(Date.now() - hoursAgo * 3_600_000 - 5000) } });
  const status = async () => (await (await session.get(`${API}/api/v1/auth/me`)).json()).data.approval?.status ?? null;
  return { id: id as string, name: displayName, email, status };
}
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });
const onPhone = () => test.info().project.name === 'admin';
/** Every page is also checked for sideways scrolling. */
async function look(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${test.info().project.name}-${name}.png`), caret: 'initial' });
}

test.beforeAll(async () => {
  run = Date.now().toString().slice(-8);
  admin = await request.newContext();
  expect((await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: PASSWORD } })).ok()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  for (const key of SWITCHES) {
    before[key] = flags.find((f) => f.key === key)!.enabled;
    await setSwitch(true, key);
  }
});
test.afterAll(async () => {
  for (const key of SWITCHES) await setSwitch(before[key]!, key);
  await admin.dispose();
  await prisma.$disconnect();
});
test.beforeEach(() => test.setTimeout(90_000));

for (const locale of ['hi', 'en'] as const) {
  test(`${locale}: the menu shows how many wait, and students are approved and rejected`, async ({ page }) => {
    const t = TEXT[locale];
    const asha = await newStudent(`Asha${locale}`, { phone: '9876543210', hoursAgo: 3 });
    const ravi = await newStudent(`Ravi${locale}`, { hoursAgo: 1 });
    await signIn(page);
    await page.goto(`/${locale}/admin/independent-students`);
    const waiting = await prisma.studentSignUpApproval.count({ where: { status: 'WAITING', user: { deletedAt: null } } });
    const entry = page.locator(`a[href="/${locale}/${LIST}"]:visible`);
    if (onPhone()) {
      // A tap before the page is ready does nothing.
      await expect(async () => {
        await page.getByRole('button', { name: t.menu }).click({ timeout: 1000 });
        await expect(entry).toBeInViewport({ timeout: 1000 });
      }).toPass({ timeout: 20_000 });
    }
    await expect(entry).toHaveText(`${t.title}${waiting}`);
    await look(page, `menu-${locale}`);
    await entry.click();
    await page.waitForURL(`**/${locale}/${LIST}`);

    await expect(row(page, asha.name).getByText('+91 9876543210')).toBeVisible();
    await expect(row(page, asha.name).getByText(asha.email)).toBeVisible();
    await expect(row(page, asha.name).getByText(t.waited)).toBeVisible();
    await expect(row(page, asha.name).getByRole('link', { name: t.call, exact: true })).toHaveAttribute('href', 'tel:+919876543210');
    await expect(row(page, asha.name).getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', `https://wa.me/919876543210?text=${encodeURIComponent(t.message(asha.name))}`);
    await expect(row(page, ravi.name).getByText(t.noNumber)).toBeVisible();
    await expect(row(page, ravi.name).getByRole('link')).toHaveCount(0);
    // Oldest first.
    const names = await page.getByRole('listitem').getByRole('heading').allTextContents();
    expect(names.indexOf(asha.name)).toBeLessThan(names.indexOf(ravi.name));
    for (const button of await page.getByRole('listitem').getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await look(page, `waiting-${locale}`);

    expect(await asha.status()).toBe('WAITING');
    await row(page, asha.name).getByRole('button', { name: t.approve }).click();
    await expect(page.getByText(`${asha.name} ${t.approved}`)).toBeVisible();
    await expect(row(page, asha.name)).toHaveCount(0);
    expect(await asha.status()).toBeNull();

    // Reject asks first, and Cancel leaves the student waiting.
    await row(page, ravi.name).getByRole('button', { name: t.reject }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await ravi.status()).toBe('WAITING');
    await row(page, ravi.name).getByRole('button', { name: t.reject }).click();
    await page.getByRole('dialog').getByLabel(t.note).fill('Wrong number');
    await look(page, `reject-${locale}`);
    await page.getByRole('dialog').getByRole('button', { name: t.reject }).click();
    await expect(page.getByText(`${ravi.name} ${t.rejected}`)).toBeVisible();
    await expect(row(page, ravi.name)).toHaveCount(0);
    expect(await ravi.status()).toBe('REJECTED');

    await page.getByRole('link', { name: t.rejectedTab }).click();
    await expect(row(page, ravi.name).getByText('Wrong number')).toBeVisible();
    await look(page, `rejected-${locale}`);
    await row(page, ravi.name).getByRole('button', { name: t.approve }).click();
    await expect(row(page, ravi.name)).toHaveCount(0);
    expect(await ravi.status()).toBeNull();

    await page.getByRole('link', { name: t.approvedTab }).click();
    await expect(row(page, ravi.name).getByText(t.byUs)).toBeVisible();
    await expect(row(page, ravi.name).getByRole('button')).toHaveCount(0);
  });
}

test('students who came by an institute’s link can be filtered, and a search finds one', async ({ page }) => {
  const org = await prisma.organization.create({ data: { name: `Sunrise ${run}`, code: `SIGN${run}`, accessCode: `SIGN${run}` } });
  const meena = await newStudent('Meena', { referralCode: org.accessCode });
  const ours = await newStudent('Ours', { phone: '9123456780' });
  await admin.post(`${API}/api/v1/${LIST}/${ours.id}/approve`, { headers: { 'x-csrf-token': (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')!.value }, data: {} });
  await signIn(page);
  await page.goto(`/en/${LIST}?tab=approved`);
  await expect(row(page, ours.name)).toBeVisible();
  await page.getByLabel(TEXT.en.how).selectOption({ label: `${org.name}: 1 student, 1 in the last 7 days` });
  await expect(page).toHaveURL(new RegExp(`link=${org.id}`));
  await expect(row(page, ours.name)).toHaveCount(0);
  await expect(row(page, meena.name).getByText('Came by an institute’s link')).toBeVisible();
  await expect(row(page, meena.name).getByText(org.name)).toBeVisible();
  await look(page, 'approved-by-link-en');
  await page.getByLabel(TEXT.en.how).selectOption({ label: 'Approved by our team' });
  await expect(row(page, meena.name)).toHaveCount(0);
  await page.getByLabel('Name, email or mobile').fill('91234 56780');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(row(page, ours.name)).toBeVisible();
  await expect(page).toHaveURL(/how=ADMIN/);
});

test('a sign-up someone else decided meanwhile is explained, and the list is refreshed', async ({ page }) => {
  const late = await newStudent('Late');
  await signIn(page);
  await page.goto(`/en/${LIST}`);
  await expect(row(page, late.name)).toBeVisible();
  await prisma.studentSignUpApproval.update({ where: { userId: late.id }, data: { status: 'APPROVED', decidedHow: 'ADMIN', decidedAt: new Date() } });
  await row(page, late.name).getByRole('button', { name: 'Reject' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByText('This sign-up was already decided. The list is now up to date.')).toBeVisible();
  await expect(row(page, late.name)).toHaveCount(0);
});

test('only a Super Admin can open it, and the menu entry goes when it isn’t needed', async ({ page, browser }) => {
  await newStudent('Hidden');
  const other = await browser.newPage();
  await signIn(other, 'teacher@rajyarank.dev');
  await other.goto(`/en/${LIST}`);
  await expect(other.getByText(`Hidden ${run}`)).toHaveCount(0);
  await expect(other.locator(`a[href="/en/${LIST}"]`)).toHaveCount(0);
  await other.close();

  // Turning the switch off lets everyone waiting in. Students other specs left
  // rejected are put aside for a moment.
  const rejected = ((await prisma.studentSignUpApproval.findMany({ where: { status: 'REJECTED' }, select: { userId: true } })) as { userId: string }[]).map((r) => r.userId);
  const mark = (status: string) => prisma.studentSignUpApproval.updateMany({ where: { userId: { in: rejected } }, data: { status } });
  await setSwitch(false);
  await mark('APPROVED');
  try {
    await signIn(page);
    await page.goto('/en/admin/explore/all');
    await expect(page.getByText('Independent Students').first()).toBeVisible();
    await expect(page.getByText('New sign-ups', { exact: true })).toHaveCount(0);
    // The address in an old email still opens.
    await page.goto(`/en/${LIST}`);
    await expect(page.getByText('Approval is off, so new students can start as soon as they sign up.')).toBeVisible();
    await expect(page.getByText(TEXT.en.none)).toBeVisible();
    await look(page, 'switch-off-en');
  } finally {
    await mark('REJECTED');
    await setSwitch(true);
  }
});

test('the language a staff member picks is saved, so their notifications come in it', async ({ page }) => {
  const who = { email: 'super-admin@rajyarank.dev' };
  const { locale: was } = await prisma.user.findFirstOrThrow({ where: who });
  const saved = async () => (await prisma.user.findFirstOrThrow({ where: who })).locale;
  try {
    await signIn(page);
    await page.goto(`/en/${LIST}`);
    for (const [from, to, label] of [['en', 'hi', 'हिंदी में बदलें'], ['hi', 'en', 'Switch to English']] as const) {
      await expect(async () => {
        await page.getByRole('button', { name: label }).click({ timeout: 1000 });
        await page.waitForURL(`**/${to}/${LIST}`, { timeout: 5000 });
      }, from).toPass({ timeout: 30_000 });
      await expect.poll(saved).toBe(to);
    }
  } finally {
    await prisma.user.updateMany({ where: who, data: { locale: was } });
  }
});

test.describe('notifications on this phone', () => {
  const box = (page: Page) => page.getByRole('region', { name: 'Phone notifications' });
  const turnOn = (page: Page) => page.getByRole('button', { name: 'Turn on notifications on this phone' });
  const withKeys = (page: Page) => page.route('**/push/vapid-key', (r) => r.fulfill({ json: { data: { key: KEY, enabled: true } }, headers: { 'access-control-allow-origin': new URL(page.url() === 'about:blank' ? (process.env.ADMIN_URL ?? 'http://localhost:3001') : page.url()).origin, 'access-control-allow-credentials': 'true' } }));
  /** The browser's own push service can't be reached here; the rest is real. */
  const fakePushService = (page: Page, endpoint: string) => page.addInitScript((address) => {
    const sub = () => (sessionStorage.getItem('sub') ? { endpoint: address, options: {}, toJSON: () => ({ endpoint: address, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { sessionStorage.removeItem('sub'); return true; } } : null);
    PushManager.prototype.subscribe = async () => { sessionStorage.setItem('sub', '1'); return sub() as unknown as PushSubscription; };
    PushManager.prototype.getSubscription = async () => sub() as unknown as PushSubscription;
  }, endpoint);
  const permission = (page: Page, value: string, asks = value) => page.addInitScript(([now, then]) => {
    Object.defineProperty(Notification, 'permission', { get: () => (sessionStorage.getItem('asked') ? then : now) });
    Notification.requestPermission = async () => { sessionStorage.setItem('asked', '1'); return then as NotificationPermission; };
  }, [value, asks]);

  test('turns on only once the API has saved it, sends a test, and turns off', async ({ page }) => {
    const endpoint = `https://push.example.com/${run}-${test.info().project.name}`;
    const saved = () => prisma.pushSubscription.count({ where: { endpoint } });
    await fakePushService(page, endpoint);
    await permission(page, 'default', 'granted');
    await withKeys(page);
    await signIn(page);
    await page.goto(`/en/${LIST}`);
    await expect(turnOn(page)).toBeVisible();
    await look(page, 'push-off-en');

    await page.route('**/push/subscribe', (r) => r.abort());
    await turnOn(page).click();
    await expect(box(page).getByText('The notification setting wasn’t saved.')).toBeVisible();
    await expect(box(page).getByText('Notifications are on')).toHaveCount(0);
    expect(await saved()).toBe(0);

    await page.unroute('**/push/subscribe');
    await turnOn(page).click();
    await expect(box(page).getByText('Notifications are on for this phone.')).toBeVisible();
    expect(await saved()).toBe(1);
    // The API here has no keys, so nothing can go out.
    await box(page).getByRole('button', { name: 'Send a test' }).click();
    await expect(box(page).getByText('The test didn’t go.')).toBeVisible();
    await page.route('**/test-notification', async (r) => r.fulfill({ response: await r.fetch(), json: { data: { sent: true } } }));
    await box(page).getByRole('button', { name: 'Send a test' }).click();
    await expect(box(page).getByText('Test sent.')).toBeVisible();
    await look(page, 'push-on-en');

    // Opening the page again saves the phone again if the API has lost it.
    await prisma.pushSubscription.deleteMany({ where: { endpoint } });
    await page.reload();
    await expect(box(page).getByText('Notifications are on for this phone.')).toBeVisible();
    expect(await saved()).toBe(1);
    await box(page).getByRole('button', { name: 'Turn off' }).click();
    await expect(turnOn(page)).toBeVisible();
    expect(await saved()).toBe(0);
  });

  test('the worker shows a notice, opens our own page only, and keeps no admin page', async ({ page, context }) => {
    await fakePushService(page, `https://push.example.com/${run}-worker`);
    await permission(page, 'granted');
    await withKeys(page);
    await signIn(page);
    await page.goto(`/en/${LIST}`);
    await turnOn(page).click();
    await expect(box(page).getByText('Notifications are on for this phone.')).toBeVisible();
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    expect(new URL(worker.url()).pathname).toBe('/sw.js');
    const tell = (data: string) => worker.evaluate(async (text) => {
      const scope = self as any;
      let shown: unknown[] = [];
      scope.registration.showNotification = async (...args: unknown[]) => { shown = args; };
      scope.dispatchEvent(new scope.PushEvent('push', { data: text }));
      return shown;
    }, data);
    expect(await tell(JSON.stringify({ title: 'New student', body: 'Asha', url: '/x' }))).toEqual(['New student', { body: 'Asha', icon: '/icon-192.png', data: { url: '/x' } }]);
    expect((await tell('not json'))[0]).toBe('RajyaRank Admin');

    await page.goto('/en/admin/independent-students');
    const tap = (url: string) => worker.evaluate(async (address) => {
      const scope = self as any;
      let opened = '';
      scope.clients.openWindow = async (to: string) => { opened = to; };
      const event = new Event('notificationclick') as any;
      let work: Promise<unknown> = Promise.resolve();
      event.notification = { close() {}, data: { url: address } };
      event.waitUntil = (p: Promise<unknown>) => { work = p; };
      scope.dispatchEvent(event);
      await work;
      return opened;
    }, url);
    const origin = new URL(page.url()).origin;
    expect(await tap(`${origin}/${LIST}`)).toBe(`${origin}/${LIST}`);
    expect(await tap('https://example.com/bad')).toBe(`${origin}/`);
    expect(await page.evaluate(() => caches.keys())).toEqual([]);
    expect(await (await page.request.get('/sw.js')).text()).not.toMatch(/addEventListener\('fetch'|caches\./);
    const manifest = await (await page.request.get('/manifest.webmanifest')).json();
    for (const icon of [...manifest.icons.map((i: { src: string }) => i.src), '/icon-180.png']) expect((await page.request.get(icon)).status(), icon).toBe(200);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  });

  test('says when it is blocked, not supported, or not set up on the server', async ({ page }) => {
    await signIn(page);
    await page.goto(`/hi/${LIST}`);
    await expect(page.getByText('फ़ोन की सूचनाएँ सर्वर पर अभी सेट नहीं हैं। ईमेल फिर भी आएगा।')).toBeVisible();
    await expect(page.getByRole('button', { name: 'इस फ़ोन पर सूचना चालू करें' })).toHaveCount(0);

    await withKeys(page);
    await permission(page, 'default', 'denied');
    await page.goto(`/en/${LIST}`);
    await turnOn(page).click();
    await expect(box(page).getByText('Notifications are blocked in this browser.')).toBeVisible();
    await page.reload();
    await expect(box(page).getByText('Notifications are blocked in this browser.')).toBeVisible();
    await expect(turnOn(page)).toHaveCount(0);

    await page.addInitScript(() => { delete (window as { PushManager?: unknown }).PushManager; });
    await page.reload();
    await expect(box(page).getByText('This browser can’t show notifications.')).toBeVisible();
  });

  test('on an iPhone, explains Add to Home Screen first', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', baseURL: process.env.ADMIN_URL ?? 'http://localhost:3001' });
    const page = await context.newPage();
    await page.addInitScript(() => { delete (window as { PushManager?: unknown }).PushManager; });
    await withKeys(page);
    await signIn(page);
    await page.goto(`/en/${LIST}`);
    await expect(box(page).getByText('then Add to Home Screen')).toBeVisible();
    await look(page, 'push-iphone-en');
    await context.close();
  });
});
