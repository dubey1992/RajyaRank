import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { opensWhileWaiting, waitingPageFor } from './approval';

const PAGES = path.resolve(__dirname, '../app/[locale]');

/** Pages for signed-in students. A new page goes here, or in the list in
 *  approval.ts if a student whose account isn't open yet may see it. */
const SIGNED_IN = [
  '[...catchAll]', 'account', 'dashboard', 'doubts', 'exam-notices', 'explore', 'join-family', 'learn', 'live-classes', 'my-batch',
  'my-courses', 'my-exam', 'my-papers', 'my-quizzes', 'my-subjects', 'notifications', 'onboarding', 'practice', 'pyq', 'revision',
  'self-learning', 'start', 'study-plan', 'support', 'tests', 'tutor', 'wishlist',
];

const pages = (readdirSync(PAGES, { recursive: true }) as string[])
  .map((f) => f.replace(/\\/g, '/'))
  .filter((f) => f === 'page.tsx' || f.endsWith('/page.tsx'));
const sectionOf = (file: string) => (file.includes('/') ? file.split('/')[0]! : '');

test('every page is either open while waiting or for signed-in students, never both', () => {
  assert.ok(pages.length > 50);
  for (const file of pages) {
    const section = sectionOf(file);
    assert.notEqual(opensWhileWaiting(`/en/${section}`), SIGNED_IN.includes(section), `${file}: list it in approval.ts or in this test`);
  }
});

test('every signed-in page asks getMe, which sends a waiting student away', () => {
  for (const file of pages) {
    const section = sectionOf(file);
    if (!SIGNED_IN.includes(section) || section === '[...catchAll]') continue;
    const layout = path.join(PAGES, section, 'layout.tsx');
    const source = readFileSync(path.join(PAGES, file), 'utf8') + (existsSync(layout) ? readFileSync(layout, 'utf8') : '');
    assert.match(source, /\bgetMe\(/, `${file} must call getMe`);
  }
});

test('nothing but getMe asks the server for /auth/me', () => {
  for (const file of pages) assert.doesNotMatch(readFileSync(path.join(PAGES, file), 'utf8'), /apiFetchServer<[^(]*>\('\/auth\/me'/, file);
});

test('the waiting page is in the language being read, and never leads to itself', () => {
  assert.equal(waitingPageFor('/hi/dashboard'), '/hi/waiting');
  assert.equal(waitingPageFor('/en/tests/abc/review'), '/en/waiting');
  for (const open of ['/hi/waiting', '/en/waiting/', '/en', '/hi/', '/en/login', '/hi/courses/abc', '/en/exams/abc/syllabus', '/en/pay']) assert.equal(waitingPageFor(open), null, open);
  assert.equal(waitingPageFor('/en/my-courses'), '/en/waiting');
  assert.equal(waitingPageFor(null), null);
});
