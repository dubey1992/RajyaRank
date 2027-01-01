import { Logger } from '@nestjs/common';
import { LiveClassReminderScheduler } from './live-class-reminder.scheduler';

it('a lost connection while sending reminders is logged, and never stops the API', async () => {
  const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  const uncaught = jest.fn();
  process.on('unhandledRejection', uncaught);
  const prisma = { liveClass: { findMany: jest.fn().mockRejectedValue(new Error('Connection is closed.')) } };
  const scheduler = new LiveClassReminderScheduler(prisma as never, {} as never, {} as never, {} as never);
  scheduler.onModuleInit();
  await new Promise((r) => setTimeout(r, 20));
  scheduler.onModuleDestroy();
  process.off('unhandledRejection', uncaught);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('Connection is closed.'));
  expect(uncaught).not.toHaveBeenCalled();
});
