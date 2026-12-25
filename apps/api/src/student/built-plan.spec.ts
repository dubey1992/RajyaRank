import { interleave, layOutPlan, type PlanUnit } from './built-plan';

const topic = (subject: string, id: string, minutes = 30): PlanUnit => ({ kind: 'CUSTOM', subject, minutes, customTopicId: id });
const many = (subject: string, n: number, minutes = 30) => Array.from({ length: n }, (_, i) => topic(subject, `${subject}${i + 1}`, minutes));
const base = { revise: [] as PlanUnit[], tests: [], days: 28, minutesPerDay: 60 };

it('moves every subject forward together, each in its own order', () => {
  expect(interleave([...many('A', 4), ...many('B', 2)]).map((u) => u.customTopicId)).toEqual(['A1', 'A2', 'B1', 'A3', 'A4', 'B2'].sort((a, b) => ['A1', 'B1', 'A2', 'A3', 'B2', 'A4'].indexOf(a) - ['A1', 'B1', 'A2', 'A3', 'B2', 'A4'].indexOf(b)));
});

it('never goes over the minutes given, except for one item that is longer by itself', () => {
  const { slots, placed } = layOutPlan({ ...base, learn: [...many('A', 10, 25), topic('B', 'long', 90)] });
  expect(placed).toBe(11);
  const perDay = new Map<number, number[]>();
  slots.forEach((s) => perDay.set(s.day, [...(perDay.get(s.day) ?? []), s.minutes]));
  for (const minutes of perDay.values()) expect(minutes.length === 1 || minutes.reduce((a, b) => a + b, 0) <= 60).toBe(true);
});

it('says how many fit when there isn’t time for all, and leaves revision out', () => {
  const learn = many('A', 100);
  const { slots, placed } = layOutPlan({ ...base, learn, revise: learn, days: 10 });
  expect(placed).toBe(20);
  expect(slots.every((s) => s.day < 10 && !s.revision)).toBe(true);
});

it('revises everything after learning it, at most once a week, until the last day', () => {
  const learn = many('A', 4);
  const { slots } = layOutPlan({ ...base, learn, revise: learn, days: 21 });
  const days = slots.filter((s) => s.customTopicId === 'A1').map((s) => [s.day, s.revision, s.minutes]);
  expect(days).toEqual([[0, false, 30], [2, true, 15], [9, true, 15], [16, true, 15]]);
});

it('puts one test in each week, each test once', () => {
  const tests = [{ testId: 't1', minutes: 120 }, { testId: 't2', minutes: 30 }];
  const { slots } = layOutPlan({ ...base, learn: many('A', 40), tests });
  expect(slots.filter((s) => s.kind === 'TEST').map((s) => [s.testId, s.day, s.minutes])).toEqual([['t1', 6, 60], ['t2', 13, 30]]);
  expect(slots.filter((s) => s.day === 6)).toHaveLength(1);
});

it('has nothing to do with nothing to learn', () => {
  expect(layOutPlan({ ...base, learn: [] })).toEqual({ slots: [], placed: 0 });
});
