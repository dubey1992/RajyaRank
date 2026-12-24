// Checks that school classes stay out of every public list, and stay in staff
// and self-learning screens. LOCAL stack, database with seed-school-content run.
import { chromium, request } from '@playwright/test';
import fs from 'node:fs';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/school-hidden-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
const anon = await request.newContext();
const get = async (path, ctx = anon) => (await (await ctx.get(`${API}${path}`)).json()).data;
const school = (row) => /^CBSE_CLASS_/.test(row.code);
const browser = await chromium.launch();
try {
  const classes = await get('/self-learning/exam-options');
  check('self-learning still lists six classes', classes.length === 6, String(classes.length));
  const all = await get('/exams?school=1');
  check('staff exam list has the classes', all.filter(school).length === 6);
  const exams = await get('/exams');
  check('public exam list hides only the classes', exams.length > 0 && !exams.some(school) && exams.length === all.length - 6, `${exams.length}/${all.length}`);
  const courses = await get('/courses');
  check('public courses hide classes and keep the rest', courses.length > 0 && !courses.some(school));
  const found = await get('/search?q=CBSE');
  check('search hides classes', found.exams.length === 0 && found.courses.length === 0, JSON.stringify(found));
  check('search still finds a normal course', (await get('/search?q=BPSC')).courses.length > 0);
  check('a normal course page still opens', (await get(`/courses/${courses[0].id}/outline`))?.id === courses[0].id);
  const schoolExams = new Set(classes.map((c) => c.examId));
  check('syllabus list hides classes', !(await get('/syllabus-exam-ids')).some((id) => schoolExams.has(id)));

  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  for (const [name, path] of [['courses', '/en/courses'], ['courses-hi', '/hi/courses'], ['exams', '/en/exams'], ['home', '/en']]) {
    await page.goto(`${WEB}${path}`);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
    check(`website ${name}: no school class`, !/CBSE Class|सीबीएसई कक्षा/.test(await page.content()));
  }
  const map = await (await anon.get(`${WEB}/sitemap.xml`)).text();
  check('sitemap has no class page', map.includes(courses[0].id) && !classes.some((c) => map.includes(c.examId)));

  const staff = await request.newContext();
  await staff.post(`${API}/auth/staff/login`, { data: { workEmail: 'content-admin@rajyarank.dev', password: 'RajyaRank@Dev1' } });
  const admin = await (await browser.newContext({ storageState: await staff.storageState(), viewport: { width: 1280, height: 900 } })).newPage();
  await admin.goto(`${ADMIN}/en/admin/courses/studio/new`);
  check('Course Studio still offers a class', (await admin.content()).includes('CBSE Class 3'));
  await admin.goto(`${ADMIN}/en/admin/self-learning-readiness`);
  check('School Content Readiness still lists classes', /CBSE Class 3/.test(await admin.locator('body').innerText()));
  await admin.screenshot({ path: `${SHOTS}/readiness.png` });
} catch (e) {
  check('no crash', false, e.stack);
} finally {
  await browser.close();
  process.exitCode = failures ? 1 : 0;
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
}
