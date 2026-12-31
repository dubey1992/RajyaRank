import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import sitemap from '../app/sitemap';
import { affairsAreEmpty, affairsText, listPageMeta, suitsClass } from './public-lists';
import { syllabusLanguages } from './public-syllabus';

/** A stand-in for the API. A path with no answer behaves as the test says:
 *  "down" can't be reached at all, a number is that status. */
type Answers = Record<string, unknown>;
let answers: Answers = {};
let otherwise: 'down' | number = 404;
globalThis.fetch = (async (url: string) => {
  const path = String(url).split('/api/v1')[1]!;
  if (path in answers) return new Response(JSON.stringify({ data: answers[path] }));
  if (otherwise === 'down') throw new TypeError('fetch failed');
  return new Response('{}', { status: otherwise });
}) as typeof fetch;

const DAY = 24 * 60 * 60 * 1000;
const course = { id: 'c1', examId: 'e1', createdAt: '2026-12-01T00:00:00.000Z' };
const product = { id: 'p1', kind: 'COURSE', courseId: 'c1', priceMinor: 100 };
const affair = { id: 'a1', publishedAt: '2026-12-01T00:00:00.000Z' };
const EMPTY: Answers = { '/exams': [], '/courses': [], '/products': [], '/blog': [], '/current-affairs/sitemap-ids': [], '/syllabus-exam-ids?dates=1': [] };

function api(given: Answers, rest: typeof otherwise = 404) {
  // Forget the answers kept for a minute.
  delete (globalThis as { __rrPublic?: unknown }).__rrPublic;
  answers = given;
  otherwise = rest;
}
beforeEach(() => api({}));
const paths = async () => (await sitemap()).map((e) => new URL(e.url).pathname);

test('an empty courses or current affairs page is not in the sitemap, and comes back with its first item', async () => {
  api(EMPTY);
  let listed = await paths();
  for (const p of ['/courses', '/current-affairs']) for (const l of ['hi', 'en']) assert.ok(!listed.includes(`/${l}${p}`), p);
  assert.ok(listed.includes('/en/exams') && listed.includes('/hi/blog'));

  api({ ...EMPTY, '/courses': [course], '/products': [product], '/current-affairs/sitemap-ids': [affair] });
  listed = await paths();
  for (const p of ['/courses', '/current-affairs', '/courses/c1', '/current-affairs/a1']) for (const l of ['hi', 'en']) assert.ok(listed.includes(`/${l}${p}`), p);

  // A course nobody can buy is not on the courses page.
  api({ ...EMPTY, '/courses': [course] });
  assert.ok(!(await paths()).includes('/en/courses'));
});

test('an API that does not answer never shortens the menu or the sitemap', async () => {
  for (const failure of ['down', 404] as const) {
    api({}, failure);
    const listed = await paths();
    for (const p of ['/courses', '/current-affairs']) for (const l of ['hi', 'en']) assert.ok(listed.includes(`/${l}${p}`), `${p}, ${failure}`);
  }
  api({ ...EMPTY, '/courses': [course], '/products': null });
  assert.ok((await paths()).includes('/en/courses'));
  for (const failure of ['down', 404, 500, 429] as const) {
    api({}, failure);
    assert.equal(await affairsAreEmpty(), false);
  }
});

test('the menu hears that current affairs is empty only from a real, empty answer', async () => {
  api(EMPTY);
  assert.equal(await affairsAreEmpty(), true);
  api({ '/current-affairs/sitemap-ids': [affair] });
  assert.equal(await affairsAreEmpty(), false);
});

test('the current affairs page says "daily" only in a week with something new', () => {
  const now = Date.parse('2027-01-10T00:00:00.000Z');
  const at = (days: number) => [{ publishedAt: new Date(now - days * DAY).toISOString() }];
  const all = (items: { publishedAt: string | null }[] | null) => (['hi', 'en'] as const).map((l) => Object.values(affairsText(items, l, now)).join(' '));
  for (const items of [null, [], at(8), [{ publishedAt: null }]]) for (const text of all(items)) assert.doesNotMatch(text, /daily|every day|रोज़|दैनिक/i);
  for (const text of all(at(6))) assert.match(text, /daily|रोज़ाना/i);
});

test('current affairs with a class range suit only a school student in it, and nobody else', () => {
  const noRange = { minClassLevel: null, maxClassLevel: null };
  const for10to12 = { minClassLevel: '10', maxClassLevel: '12' };
  const upToClass8 = { minClassLevel: null, maxClassLevel: '8' };
  // No classLevel at all (exam-prep path, or institute student) — everything suits, same as today.
  for (const item of [noRange, for10to12, upToClass8]) assert.equal(suitsClass(item, null), true);
  // A range-free item suits every school class too.
  for (const level of ['NURSERY', '6', '12', 'COLLEGE']) assert.equal(suitsClass(noRange, level), true);
  // A class 6 student is outside [10, 12] but inside [..., 8].
  assert.equal(suitsClass(for10to12, '6'), false);
  assert.equal(suitsClass(upToClass8, '6'), true);
  // A class 11 student is inside [10, 12] but outside [..., 8].
  assert.equal(suitsClass(for10to12, '11'), true);
  assert.equal(suitsClass(upToClass8, '11'), false);
  // The boundary classes themselves are included.
  assert.equal(suitsClass(for10to12, '10'), true);
  assert.equal(suitsClass(for10to12, '12'), true);
  assert.equal(suitsClass(upToClass8, '8'), true);
});

test('a list page names its own address when shared, and an empty one asks to be left out of search', () => {
  const page = { locale: 'hi', path: '/blog', title: 't', description: 'd' } as const;
  const listed = listPageMeta(page);
  assert.match(String(listed.openGraph!.url), /\/hi\/blog$/);
  assert.equal(listed.robots, undefined);
  assert.deepEqual(listPageMeta({ ...page, index: false }).robots, { index: false, follow: true });
});

test('a syllabus is in search only in a language with ten topics', async () => {
  const row = (hi: number, en: number) => ({ id: 'e1', updatedAt: null, topics: { hi, en } });
  assert.deepEqual(syllabusLanguages([row(1, 1)], 'e1'), []);
  assert.deepEqual(syllabusLanguages([row(9, 10)], 'e1'), ['en']);
  assert.deepEqual(syllabusLanguages([row(10, 10)], 'e1'), ['hi', 'en']);
  assert.deepEqual(syllabusLanguages([], 'e1'), []);
  // No answer, and an API from before the counts: as it was.
  for (const rows of [null, ['e1'], [{ id: 'e1', updatedAt: null }]]) assert.deepEqual(syllabusLanguages(rows, 'e1'), ['hi', 'en']);

  api({ ...EMPTY, '/syllabus-exam-ids?dates=1': [row(0, 12), { ...row(1, 1), id: 'e2' }] });
  const entries = (await sitemap()).filter((e) => e.url.endsWith('/syllabus'));
  assert.deepEqual(entries.map((e) => new URL(e.url).pathname), ['/en/exams/e1/syllabus']);
  assert.deepEqual(Object.keys(entries[0]!.alternates!.languages!), ['en-IN', 'x-default']);
});
