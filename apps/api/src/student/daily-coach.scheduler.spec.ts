import { DailyCoachScheduler } from './daily-coach.scheduler';

/** A morning tick inside the sweep's own 6-10am IST window, and a weekly
 *  tick on a Sunday that also falls in that window (so a single fixed `now`
 *  exercises every branch of sweep() without juggling several dates). */
const MORNING_SUNDAY = new Date('2027-01-17T02:30:00Z'); // 08:00 IST, a Sunday
const MORNING_WEEKDAY = new Date('2027-01-18T02:30:00Z'); // 08:00 IST, a Monday
const NIGHT = new Date('2027-01-18T20:00:00Z'); // 01:30 IST next day — outside the morning window

function build({ featureOn = true }: { featureOn?: boolean } = {}) {
  const redisSet = jest.fn(async (..._args: unknown[]) => '1' as const); // claims every key by default
  const prisma = {
    studyPlan: { findMany: jest.fn(async () => [{ id: 'plan1', studentId: 'student1' }]) },
    planItem: { findMany: jest.fn(async () => [] as { estimatedMinutes: number }[]), count: jest.fn(async () => 0) },
    mistakeRetest: { findMany: jest.fn(async () => [] as { studentId: string }[]) },
    attempt: { findMany: jest.fn(async () => [] as { score: number | null; maxScore: number }[]) },
    studentProfile: { findUnique: jest.fn(async () => null as unknown) },
    parentConsent: { findFirst: jest.fn(async () => null as unknown) },
  };
  const redis = { client: { set: redisSet } };
  const notifications = { emit: jest.fn(async () => ({ inApp: true, email: null })) };
  const notifier = { sendEmail: jest.fn(), sendSms: jest.fn() };
  const features = { isOn: jest.fn(async () => featureOn) };
  const scheduler = new DailyCoachScheduler(prisma as never, redis as never, notifications as never, notifier as never, features as never);
  return { scheduler, prisma, redis, notifications, notifier, features };
}

describe('DailyCoachScheduler', () => {
  it('does nothing at all with the daily_coach switch off', async () => {
    const { scheduler, prisma, notifications } = build({ featureOn: false });
    await scheduler.sweep();
    expect(prisma.studyPlan.findMany).not.toHaveBeenCalled();
    expect(notifications.emit).not.toHaveBeenCalled();
  });

  it('does nothing outside the morning window and off a Sunday', async () => {
    const { scheduler, notifications } = build();
    jest.useFakeTimers().setSystemTime(NIGHT);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifications.emit).not.toHaveBeenCalled();
  });

  it('sends a morning nudge for a plan with pending items today, once', async () => {
    const { scheduler, prisma, notifications, redis } = build();
    prisma.planItem.findMany.mockResolvedValueOnce([{ estimatedMinutes: 20 }, { estimatedMinutes: 15 }]);
    jest.useFakeTimers().setSystemTime(MORNING_WEEKDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifications.emit).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student1', category: 'DAILY_PLAN', bodyEn: expect.stringContaining('2 item(s)') }));
    expect(redis.client.set.mock.calls[0]![0]).toContain('rr:coach:nudge:plan1:');
  });

  it('sends no morning nudge when nothing is pending today', async () => {
    const { scheduler, notifications } = build();
    jest.useFakeTimers().setSystemTime(MORNING_WEEKDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifications.emit).not.toHaveBeenCalledWith(expect.objectContaining({ category: 'DAILY_PLAN' }));
  });

  it('a claimed dedupe key is never acted on twice', async () => {
    const { scheduler, redis, notifications } = build();
    redis.client.set.mockResolvedValue(null as never); // another tick already claimed it
    jest.useFakeTimers().setSystemTime(MORNING_WEEKDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifications.emit).not.toHaveBeenCalled();
  });

  it('sends a re-test reminder the morning before a checkpoint comes due', async () => {
    const { scheduler, prisma, notifications } = build();
    prisma.mistakeRetest.findMany.mockResolvedValueOnce([{ studentId: 'student1' }, { studentId: 'student1' }, { studentId: 'student2' }]);
    jest.useFakeTimers().setSystemTime(MORNING_WEEKDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifications.emit).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student1', category: 'TEST_REMINDER', bodyEn: expect.stringContaining('2 topic(s)') }));
    expect(notifications.emit).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student2', category: 'TEST_REMINDER', bodyEn: expect.stringContaining('1 topic(s)') }));
  });

  it('sends the student a weekly report on Sunday', async () => {
    const { scheduler, prisma, notifications } = build();
    prisma.planItem.count.mockResolvedValueOnce(4);
    prisma.attempt.findMany.mockResolvedValueOnce([{ score: 8, maxScore: 10 }]);
    jest.useFakeTimers().setSystemTime(MORNING_SUNDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifications.emit).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student1', category: 'WEEKLY_REPORT', bodyEn: expect.stringContaining('4 item(s)') }));
  });

  it('skips the weekly report when nothing happened that week', async () => {
    const { scheduler, notifications } = build();
    jest.useFakeTimers().setSystemTime(MORNING_SUNDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifications.emit).not.toHaveBeenCalledWith(expect.objectContaining({ category: 'WEEKLY_REPORT' }));
  });

  it('also emails a verified parent for a non-self-learning minor', async () => {
    const { scheduler, prisma, notifier } = build();
    prisma.planItem.count.mockResolvedValueOnce(4);
    prisma.studentProfile.findUnique.mockResolvedValueOnce({ isMinor: true, fullName: 'Aarav', learningGoal: 'EXAM_PREP', user: { locale: 'en' } });
    prisma.parentConsent.findFirst.mockResolvedValueOnce({ parentEmail: 'parent@example.com', parentPhone: '+919999999999', verifiedBy: 'EMAIL' });
    jest.useFakeTimers().setSystemTime(MORNING_SUNDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifier.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'parent@example.com' }));
    // Consent was proved by email, not the phone, so no SMS to an unproven number.
    expect(notifier.sendSms).not.toHaveBeenCalled();
  });

  it('never double-reports a self-learning minor already covered by the worker’s own weekly summary', async () => {
    const { scheduler, prisma, notifier } = build();
    prisma.planItem.count.mockResolvedValueOnce(4);
    prisma.studentProfile.findUnique.mockResolvedValueOnce({ isMinor: true, fullName: 'Aarav', learningGoal: 'SELF_LEARNING', user: { locale: 'en' } });
    jest.useFakeTimers().setSystemTime(MORNING_SUNDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(prisma.parentConsent.findFirst).not.toHaveBeenCalled();
    expect(notifier.sendEmail).not.toHaveBeenCalled();
  });

  it('never emails a parent with no verified consent', async () => {
    const { scheduler, prisma, notifier } = build();
    prisma.planItem.count.mockResolvedValueOnce(4);
    prisma.studentProfile.findUnique.mockResolvedValueOnce({ isMinor: true, fullName: 'Aarav', learningGoal: 'EXAM_PREP', user: { locale: 'en' } });
    jest.useFakeTimers().setSystemTime(MORNING_SUNDAY);
    await scheduler.sweep();
    jest.useRealTimers();
    expect(notifier.sendEmail).not.toHaveBeenCalled();
  });
});
