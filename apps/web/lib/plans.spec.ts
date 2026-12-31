import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planIncludes } from './plans';

const base = { code: 'SUBJECT', priceMonthlyMinor: 19900, examAccess: 'NONE' as const, dailyTutorQuestionCap: 40, freeDays: null };

test('a count of exactly 1 reads in the singular in English, plural for 2 or more', () => {
  const one = planIncludes({ ...base, lookupsPerDay: 1, dailyTutorQuestionCap: 1 }, false, false);
  assert.ok(one.some((x) => x === '1 look-up on official sites a day'), one.join(' | '));
  assert.ok(one.some((x) => x === '1 RajyaRank AI Tutor question a day'), one.join(' | '));

  const many = planIncludes({ ...base, lookupsPerDay: 5, dailyTutorQuestionCap: 40 }, false, false);
  assert.ok(many.some((x) => x === '5 look-ups on official sites a day'), many.join(' | '));
  assert.ok(many.some((x) => x === '40 RajyaRank AI Tutor questions a day'), many.join(' | '));
});

test('a single free day reads in the singular in English', () => {
  const oneDay = planIncludes({ ...base, priceMonthlyMinor: 0, freeDays: 1 }, false, false);
  assert.ok(oneDay.some((x) => x.startsWith('Free for 1 day.')), oneDay.join(' | '));

  const manyDays = planIncludes({ ...base, priceMonthlyMinor: 0, freeDays: 30 }, false, false);
  assert.ok(manyDays.some((x) => x.startsWith('Free for 30 days.')), manyDays.join(' | '));
});

test('Hindi counted lines stay the same regardless of count (no singular/plural in these nouns)', () => {
  const one = planIncludes({ ...base, lookupsPerDay: 1, dailyTutorQuestionCap: 1 }, false, true);
  assert.ok(one.some((x) => x === 'रोज़ 1 बार आधिकारिक साइटों पर खोज'), one.join(' | '));
  assert.ok(one.some((x) => x === 'रोज़ 1 RajyaRank AI ट्यूटर सवाल'), one.join(' | '));
});

test('a Family plan says the questions are for each child, from its own settings', () => {
  const lines = (cap: number | null, maxChildren: number, hi: boolean) => planIncludes({ ...base, dailyTutorQuestionCap: cap, maxChildren }, false, hi);
  assert.ok(lines(12, 2, false).includes('12 RajyaRank AI Tutor questions a day for each child, up to 2 children'));
  assert.ok(lines(12, 2, true).includes('हर बच्चे को रोज़ 12 RajyaRank AI ट्यूटर सवाल, 2 बच्चों तक'));
  assert.ok(lines(1, 3, false).includes('1 RajyaRank AI Tutor question a day for each child, up to 3 children'));
  assert.ok(lines(null, 2, false).includes('Unlimited RajyaRank AI Tutor questions for each child, up to 2 children'));
  assert.ok(planIncludes(base, false, false).every((x) => !x.includes('child')));
});
