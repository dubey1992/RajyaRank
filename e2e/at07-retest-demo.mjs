import { PrismaClient } from '@prisma/client';

const API_BASE = 'http://localhost:4000/api/v1';

const TEST_VERSION_ID = '31b491d0-6a08-4103-8131-a6997fc391b2'; // BPSC Prelims — Free Practice Test (Fundamental Rights)
const WRONG_QUESTION_VERSION_ID = '7dde17c6-2799-4a99-a79c-4fee460e2b34'; // correctAnswer ["A"]
const WRONG_CONCEPT_ID = '96144dd6-04d1-4f9f-83db-5009a99c7338';

const prisma = new PrismaClient();

// Minimal manual cookie jar — no Playwright needed for a pure API walk.
const jar = new Map();
function cookieHeader() {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}
function storeCookies(res) {
  for (const raw of res.headers.getSetCookie?.() ?? []) {
    const [pair] = raw.split(';');
    const [k, v] = pair.split('=');
    jar.set(k.trim(), v);
  }
}
async function call(method, path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      cookie: cookieHeader(),
      ...(jar.has('rr_csrf') ? { 'x-csrf-token': jar.get('rr_csrf') } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  storeCookies(res);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json.data ?? json };
}

await call('POST', '/auth/student/otp/request', { phone: '9876543210' });
await call('POST', '/auth/student/otp/verify', { phone: '9876543210', code: '555555' });

const start = await call('POST', `/student/tests/${TEST_VERSION_ID}/attempts`);
console.log('start attempt status:', start.status);
const attemptId = start.body.attemptId ?? start.body.id;
console.log('attemptId:', attemptId);

const save = await call('PUT', `/student/attempts/${attemptId}/answers/${WRONG_QUESTION_VERSION_ID}`, { response: ['B'], sequenceNo: 0, timeSpentMs: 5000 });
console.log('save wrong answer status:', save.status);

const submit = await call('POST', `/student/attempts/${attemptId}/submit`);
console.log('submit status:', submit.status);

const attemptAnswer = await prisma.attemptAnswer.findFirst({ where: { attemptId, questionVersionId: WRONG_QUESTION_VERSION_ID } });
console.log('attemptAnswer.isCorrect (expect false):', attemptAnswer?.isCorrect, 'mistakeType:', attemptAnswer?.mistakeType);

const retest = await prisma.mistakeRetest.findUnique({ where: { attemptAnswerId: attemptAnswer.id } });
console.log('MistakeRetest row:', JSON.stringify({ stage: retest?.stage, conceptIds: retest?.conceptIds, nextDueAt: retest?.nextDueAt }));
console.log('nextDueAt ~3 days out (expect true):', retest && retest.nextDueAt.getTime() - Date.now() > 2.9 * 86_400_000);

const revisionBefore = await call('GET', '/student/revision');
console.log('dueRetests BEFORE backdating (expect 0):', revisionBefore.body.dueRetests.length);

// Simulate "3 days later" by backdating nextDueAt — same clock-move
// technique the backlog's own test plan calls for.
await prisma.mistakeRetest.update({ where: { id: retest.id }, data: { nextDueAt: new Date(Date.now() - 60_000) } });

const revisionAfter = await call('GET', '/student/revision');
console.log('dueRetests AFTER backdating (expect 1):', revisionAfter.body.dueRetests.length);
console.log('due concept matches the wrong answer (expect true):', revisionAfter.body.dueRetests[0]?.conceptIds.includes(WRONG_CONCEPT_ID));
console.log('concept name resolved:', revisionAfter.body.dueRetests[0]?.conceptNames.map((c) => c.nameEn));

// Clean up: undo the DB mutations this demo made so the dev DB stays tidy.
await prisma.mistakeRetest.delete({ where: { id: retest.id } });
await prisma.attempt.delete({ where: { id: attemptId } });
await prisma.$disconnect();
