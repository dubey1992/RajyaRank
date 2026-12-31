import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// The client apps/api already generated, as in bulk-mock-test.spec.ts.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));

/** The public website: the demo form's two steps, the home page band that
 *  feeds it, and the promises the pages make. Needs DATABASE_URL. */
const prisma = new PrismaClient();
const API = process.env.API_URL ?? 'http://localhost:4000';
const RUN = `E2E demo ${Date.now()}`;
const SIZES = { mobile: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };
const WORDS = {
  en: {
    name: 'Your name', institute: 'Coaching or institute name', bandInstitute: 'Institute name', phone: 'Mobile number', city: 'City', range: '50 to 200', next: 'Continue',
    nine: 'Numbers for India (+91) have 10 digits. This one has 9.', uae: 'Numbers for UAE (+971) have 9 digits. This one has 8.', code: 'Country code', time: 'Tomorrow', interest: 'RajyaRank AI Tutor for my students', email: /^Email/, whatsapp: /WhatsApp too/, book: 'Book my demo', skip: 'Skip, just call me',
    done: /Thanks, Asha/, student: /student or parent/, signUp: 'Sign up free', known: /We have your number/,
  },
  hi: {
    name: 'आपका नाम', institute: 'कोचिंग या संस्थान का नाम', bandInstitute: 'संस्थान का नाम', phone: 'मोबाइल नंबर', city: 'शहर', range: '50 से 200', next: 'आगे बढ़ें',
    nine: 'भारत (+91) के नंबर में 10 अंक होते हैं। इसमें 9 हैं।', uae: 'यूएई (+971) के नंबर में 9 अंक होते हैं। इसमें 8 हैं।', code: 'देश कोड', time: 'कल', interest: 'मेरे छात्रों के लिए RajyaRank AI ट्यूटर', email: /^ईमेल/, whatsapp: /WhatsApp पर भी/, book: 'मेरा डेमो बुक करें', skip: 'छोड़ें, बस कॉल करें',
    done: /धन्यवाद, Asha/, student: /छात्र या अभिभावक/, signUp: 'मुफ़्त साइन अप करें', known: /आपका नंबर मिल गया/,
  },
} as const;

let visitor = Math.floor(Math.random() * 60_000);
/** Each test is a different visitor to the API, which allows 5 leads a minute. */
async function asNewVisitor(page: Page) {
  visitor += 1;
  const ip = `10.9.${visitor >> 8}.${visitor & 255}`;
  await page.route(`${API}/api/v1/demo-requests`, (route) => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': ip } }));
}
const leads = (institutionName: string) => prisma.demoRequest.findMany({ where: { institutionName } });

test.beforeEach(({ page }) => asNewVisitor(page));
test.afterAll(async () => {
  await prisma.demoRequest.deleteMany({ where: { institutionName: { startsWith: RUN } } });
  await prisma.$disconnect();
});

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const locale of ['en', 'hi'] as const) {
    const w = WORDS[locale];
    test.describe(`${size}, ${locale}`, () => {
      test.use({ viewport });

      test('both demo steps save one lead, with errors under each field', async ({ page }) => {
        const institute = `${RUN} ${size} ${locale}`;
        const urls: string[] = [];
        page.on('request', (r) => urls.push(r.url()));
        await page.goto(`/${locale}/request-demo`);
        const next = page.getByRole('button', { name: w.next });

        await next.click();
        await expect(page.locator('[aria-invalid="true"]').first()).toBeFocused();
        for (const id of ['demo-name', 'demo-institute', 'demo-phone', 'demo-city', 'demo-students']) await expect(page.locator(`#${id}-error`)).toBeVisible();

        await page.getByLabel(w.name).fill('Asha');
        await page.getByLabel(w.institute).fill(institute);
        await page.getByLabel(w.phone).fill('98765 4321');
        await page.getByLabel(w.city).fill('Pune');
        await page.getByRole('radio', { name: w.range }).check();
        await next.click();
        await expect(page.locator('#demo-phone-error')).toHaveText(w.nine);
        await page.getByLabel(w.code).selectOption('971');
        await page.getByLabel(w.phone).fill('50123456');
        await next.click();
        await expect(page.locator('#demo-phone-error')).toHaveText(w.uae);
        await page.getByLabel(w.phone).fill('');
        await page.getByLabel(w.phone).pressSequentially('50a12-345678');
        await expect(page.getByLabel(w.phone)).toHaveValue('501234567');
        await page.getByLabel(w.code).selectOption('91');
        await page.getByLabel(w.phone).fill('');
        await page.getByLabel(w.phone).pressSequentially('+971 50 123 4567');
        await expect(page.getByLabel(w.code)).toHaveValue('971');
        await expect(page.getByLabel(w.phone)).toHaveValue('501234567');
        await page.getByLabel(w.code).selectOption('91');
        await page.getByLabel(w.phone).fill('98765 43210');
        await next.click();

        await expect(page.getByLabel(w.whatsapp)).not.toBeChecked();
        expect(await leads(institute)).toMatchObject([{ phone: '+919876543210', city: 'Pune', studentRange: '50_200', email: null, whatsappOptIn: false }]);
        await page.getByRole('radio', { name: w.time }).check();
        await page.getByLabel(w.interest).check();
        await page.getByLabel(w.email).fill('asha@example.com');
        await page.getByLabel(w.whatsapp).check();
        await page.getByRole('button', { name: w.book }).click();

        await expect(page.getByRole('heading', { name: w.done })).toBeFocused();
        expect(await leads(institute)).toMatchObject([{ preferredCallTime: 'TOMORROW', interests: ['AI_TUTOR'], email: 'asha@example.com', whatsappOptIn: true }]);
        expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
        expect(urls.filter((u) => /9876543210|98765|asha/i.test(decodeURIComponent(u)))).toEqual([]);
      });

      test('the home page band saves a lead and the form finishes the same one', async ({ page }) => {
        const institute = `${RUN} band ${size} ${locale}`;
        await page.goto(`/${locale}`);
        const band = page.locator('#book-demo');
        await band.getByLabel(w.name).fill('Asha');
        await band.getByLabel(w.phone).fill('9876543210');
        await band.getByLabel(w.bandInstitute).fill(institute);
        await band.getByRole('button', { name: w.book }).click();

        await page.waitForURL(`**/${locale}/request-demo`);
        await expect(page.getByText(w.known)).toBeVisible();
        expect(await leads(institute)).toMatchObject([{ city: null, studentRange: null }]);
        await expect(page.getByLabel(w.institute)).toHaveValue(institute);
        await page.getByLabel(w.city).fill('Pune');
        await page.getByRole('radio', { name: w.range }).check();
        await page.getByRole('button', { name: w.next }).click();
        await page.getByRole('button', { name: w.skip }).click();
        await expect(page.getByRole('heading', { name: w.done })).toBeVisible();
        expect(await leads(institute)).toMatchObject([{ city: 'Pune', studentRange: '50_200' }]);
      });

      test('students go to sign-up, and no page is wider than the screen', async ({ page }) => {
        await page.goto(`/${locale}/request-demo`);
        await page.getByRole('button', { name: w.student }).click();
        await expect(page.locator('main form')).toHaveCount(0);
        await expect(page.getByRole('link', { name: w.signUp })).toHaveAttribute('href', `/${locale}/signup`);
        for (const url of ['', '/ai-tutor', '/request-demo']) {
          await page.goto(`/${locale}${url}`);
          expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth), url).toBeLessThanOrEqual(0);
        }
      });
    });
  }
}

test('the pages say Live only when RajyaRank AI Tutor is on', async ({ page, request }) => {
  const { data } = await (await request.get(`${API}/api/v1/tutor-availability`)).json();
  await page.goto('/en');
  await expect(page.locator('#ai-tutor article', { hasText: 'Hints before answers' }).getByText(data.live ? 'Live' : 'Starting soon', { exact: true })).toBeVisible();
  await expect(page.locator('#ai-tutor article', { hasText: 'Ask by photo or voice' }).getByText('Coming soon', { exact: true })).toBeVisible();
  await page.goto('/en/ai-tutor');
  await expect(page.locator('#how li').nth(2).getByText('Coming soon', { exact: true })).toBeVisible();
  await expect(page.locator('#plans th', { hasText: 'planned, may change' })).toHaveCount(1);

  // The staff assistant needs the tutor's key and its own switch.
  const { data: features } = await (await request.get(`${API}/api/v1/features`)).json();
  const soon = !data.live || features.paused.includes('staff_assistant');
  await page.goto('/en/request-demo');
  await expect(page.getByText(`The staff assistant that drafts nudges and questions${soon ? ' (starting soon)' : ''}`, { exact: true })).toBeVisible();
  await page.goto('/hi/request-demo');
  await expect(page.getByText(`स्टाफ़ सहायक${soon ? ' (जल्द शुरू)' : ''}, जो संदेश और प्रश्न तैयार करता है`, { exact: true })).toBeVisible();

  // The FAQ never says the tutor can read a syllabus photo while the tutor
  // itself is off, and only promises teaching with examples once topic
  // sessions are live too (FX-01).
  const syllabusPhotoLive = data.live && !features.paused.includes('my_subjects');
  const topicLessonsLive = data.live && !features.paused.includes('topic_sessions');
  for (const [locale, q] of [['en', 'Can my child learn from a photo of the school syllabus?'], ['hi', 'क्या मेरा बच्चा स्कूल के सिलेबस की फ़ोटो से सीख सकता है?']] as const) {
    await page.goto(`/${locale}`);
    const answer = page.locator('#faq details', { hasText: q }).locator('p');
    if (!syllabusPhotoLive) {
      await expect(answer).toContainText(locale === 'hi' ? 'अभी नहीं' : 'Not yet');
    } else if (!topicLessonsLive) {
      await expect(answer).toContainText(locale === 'hi' ? 'हाँ' : 'Yes');
      await expect(answer).not.toContainText(locale === 'hi' ? 'उदाहरण और अभ्यास' : 'examples and practice');
    } else {
      await expect(answer).toContainText(locale === 'hi' ? 'उदाहरण और अभ्यास' : 'examples and practice');
    }
  }
});

test('the numbers row is hidden with fewer than three numbers', async ({ page, request }) => {
  const { data } = await (await request.get(`${API}/api/v1/platform-stats`)).json();
  const floors = { students: 100, institutes: 5, exams: 10, lessons: 50, questions: 500, tests: 10 };
  const { data: features } = await (await request.get(`${API}/api/v1/features`)).json();
  const shown = Object.entries(floors).filter(([key, floor]) => data[key] >= floor).length + (features.paused.includes('simple_start') ? 0 : 1) + 1;
  await page.goto('/en');
  await expect(page.getByText('Languages, Hindi and English')).toHaveCount(shown >= 3 ? 1 : 0);
});

test('the header stays the same while the page scrolls, and Pricing, Blog and FAQ are in the footer', async ({ page, request }) => {
  test.setTimeout(120_000);
  // The inline nav (checked below) only shows at 1200px and up — below that
  // it's behind the hamburger menu instead (PublicHeaderMobileMenu's job,
  // covered by its own spec) — so pin a desktop width for these assertions
  // regardless of which project (phone or desktop default) runs this file.
  await page.setViewportSize(SIZES.desktop);
  // Current affairs is in the menu only while there is some (IX-01). The
  // website keeps the API's answer for a minute.
  const { data: affairs } = await (await request.get(`${API}/api/v1/current-affairs`)).json();
  await expect(async () => {
    await page.goto('/en');
    for (const part of ['header', 'footer']) await expect(page.locator(part).first().getByRole('link', { name: /^Current Affairs$/i })).toHaveCount(affairs.length ? 1 : 0, { timeout: 1000 });
  }).toPass({ timeout: 75_000 });
  for (const path of ['', '/courses']) {
    await page.goto(`/en${path}`);
    const header = page.locator('header').first();
    for (const name of ['RajyaRank AI Tutor', 'Courses', 'Exams', 'Log in']) await expect(header.getByRole('link', { name, exact: true })).toBeVisible();
    for (const name of ['Pricing', 'Blog', 'FAQ']) {
      await expect(header.getByRole('link', { name })).toHaveCount(0);
      await expect(page.locator('footer').getByRole('link', { name, exact: true })).toHaveCount(1);
    }
    const text = await header.innerText();
    await page.evaluate(() => window.scrollTo(0, 1500));
    await expect.poll(async () => (await header.boundingBox())!.y).toBe(0);
    expect(await header.innerText()).toBe(text);
  }
  // On a phone: the links and one row of controls, no overlap, no sideways scrolling.
  for (const width of [340, 360, 390, 500]) {
    await page.setViewportSize({ width, height: 700 });
    for (const locale of ['en', 'hi']) {
      await page.goto(`/${locale}`);
      await page.evaluate(() => window.scrollTo(0, 900));
      const header = page.locator('header').first();
      await expect.poll(async () => (await header.boundingBox())!.y).toBe(0);
      expect((await header.boundingBox())!.height).toBeLessThan(120);
      const login = header.getByRole('link', { name: locale === 'hi' ? 'लॉगिन' : 'Log in', exact: true });
      const logo = header.getByRole('link', { name: locale === 'hi' ? 'RajyaRank, होमपेज पर जाएँ' : 'RajyaRank, go to homepage', exact: true });
      const row = await Promise.all([logo, header.getByRole('group', { name: 'Language' }), login].map(async (x) => (await x.boundingBox())!));
      expect(row[0]!.x + row[0]!.width).toBeLessThanOrEqual(row[1]!.x);
      expect(row[1]!.x + row[1]!.width).toBeLessThanOrEqual(row[2]!.x);
      expect(row[2]!.x + row[2]!.width).toBeLessThanOrEqual(width);
      const middles = row.map((r) => r.y + r.height / 2);
      expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(4);
      // One line of text in the button.
      expect(await login.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getClientRects().length; })).toBe(1);
      await expect(header.locator('a[href$="/request-demo"]')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    }
  }
});

test('on a wide screen the header lines up with the page and its links are evenly spaced', async ({ page }) => {
  for (const [locale, width] of [['en', 1905], ['hi', 1905], ['en', 1200], ['hi', 1200]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/${locale}`);
    await page.evaluate(() => document.fonts.ready);
    const header = page.locator('header').first();
    const logo = header.getByRole('link', { name: locale === 'hi' ? 'RajyaRank, होमपेज पर जाएँ' : 'RajyaRank, go to homepage', exact: true });
    const parts = [logo, ...(await header.getByRole('navigation').getByRole('link').all()), header.getByRole('group', { name: 'Language' })];
    const boxes = await Promise.all(parts.map(async (x) => (await x.boundingBox())!));
    const gaps = boxes.slice(1).map((b, i) => b.x - (boxes[i]!.x + boxes[i]!.width));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(4);
    expect(Math.abs(boxes[0]!.x - (await page.locator('h1').first().boundingBox())!.x)).toBeLessThan(2);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/header-${locale}-${width}.png`, clip: { x: 0, y: 0, width, height: 620 } });
  }
});

test('the header has one Log in button and no Book a demo link', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  for (const [locale, demo, login] of [['en', 'Book a demo', 'Log in'], ['hi', 'डेमो बुक करें', 'लॉगिन']]) {
    const header = page.locator('header').first();
    for (const path of ['', 'ai-tutor', 'request-demo', 'request-demo/ai-pricing']) {
      await page.goto(`/${locale}/${path}`);
      await expect(header.getByRole('link', { name: login, exact: true })).toBeVisible();
      await expect(header.getByRole('link', { name: demo })).toHaveCount(0);
    }
    await header.getByRole('link', { name: login, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/login$`));
  }
  // Log in opens on the Sign in tab; staff get their own screen, linked from here.
  const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
  await page.goto('/en/login');
  await expect(page.getByRole('tab', { name: 'Sign in', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('link', { name: 'Institute staff? Log in here' }).click();
  await page.waitForURL(`${ADMIN}/en/admin/login`);
  // Old bookmarks still land on that same staff screen.
  await page.goto('/en/login?tab=staff');
  await page.waitForURL(`${ADMIN}/en/admin/login`);
});

test('the language switch keeps the page, and search engines get both languages and the visible questions', async ({ page }) => {
  await page.goto('/en/ai-tutor');
  await page.locator('header').getByRole('button', { name: 'हिं' }).click();
  await expect(page).toHaveURL(/\/hi\/ai-tutor$/);
  await expect(page.locator('link[rel="alternate"][hreflang="en-IN"]')).toHaveAttribute('href', /\/en\/ai-tutor$/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/hi\/ai-tutor$/);
  expect(await (await page.request.get('/sitemap.xml')).text()).toContain('/hi/ai-tutor');

  await page.goto('/hi');
  await expect(page).toHaveTitle(/सरकारी परीक्षा/);
  await page.goto('/en');
  await expect(page).toHaveTitle('RajyaRank: Government exam prep in Hindi and English');
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const faq = blocks.map((b) => JSON.parse(b)).find((b) => b['@type'] === 'FAQPage');
  expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(await page.locator('#faq summary span').allTextContents());
});

test('a shared link has a picture', async ({ page }) => {
  await page.goto('/hi');
  const image = await page.locator('meta[property="og:image"]').first().getAttribute('content');
  const res = await page.request.get(new URL(image!).pathname, { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
});

test('a page works for the second visitor too, not only the first', async ({ page }) => {
  const blocked: string[] = [];
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy/.test(m.text()) && blocked.push(m.text()));
  for (const url of ['/en/request-demo', '/en/contact', '/en/request-demo/ai-pricing', '/en/privacy']) {
    await page.goto(url);
    await page.goto(url);
  }
  expect(blocked).toEqual([]);
});
