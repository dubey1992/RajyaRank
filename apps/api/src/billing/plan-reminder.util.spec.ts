import { daysUntil, freeReminder, planReminder, reminderText } from './plan-reminder.util';

describe('plan reminders', () => {
  it('counts days by the calendar in India', () => {
    // 23:00 in India to 01:00 the next day: tomorrow, though only two hours on.
    expect(daysUntil(new Date('2027-01-10T19:30:00Z'), new Date('2027-01-10T17:30:00Z'))).toBe(1);
    expect(daysUntil(new Date('2027-01-10T18:00:00Z'), new Date('2027-01-09T19:00:00Z'))).toBe(0);
  });
  it('sends the nearest reminder, never one that has passed', () => {
    expect([10, 4, 3, 2, 1, 0, -2].map(freeReminder)).toEqual([null, null, 'FREE_3', 'FREE_3', 'FREE_1', 'FREE_0', 'FREE_0']);
    expect([8, 7, 5, 3, 2, 1, 0].map(planReminder)).toEqual([null, 'PLAN_7', 'PLAN_7', 'PLAN_3', 'PLAN_3', 'PLAN_1', 'PLAN_1']);
  });
  it('mentions the parent only to a student under 18', () => {
    const facts = { kind: 'FREE_1' as const, endsAt: new Date(Date.now() + 86_400_000), days: 1, pauses: true };
    expect(reminderText({ ...facts, isMinor: true }, 'en')).toMatchObject({ title: 'Your free days end tomorrow', body: expect.stringContaining('Your parent can pay') });
    expect(reminderText({ ...facts, isMinor: false }, 'hi').body).not.toContain('अभिभावक');
  });
});
