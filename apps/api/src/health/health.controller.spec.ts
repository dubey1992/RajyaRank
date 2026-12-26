import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import { HealthController } from './health.controller';

const controller = (db: () => Promise<unknown>, redis: () => Promise<unknown>) =>
  new HealthController({ $queryRaw: db } as unknown as PrismaService, { client: { ping: redis } } as unknown as RedisService);
const up = async () => 1;
const down = async () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.1'));

it('tells the public only whether all is well, and the log which part is down', async () => {
  const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  expect(await controller(up, up).readiness()).toEqual({ status: 'ok' });
  expect(log).not.toHaveBeenCalled();
  expect(await controller(up, down).readiness()).toEqual({ status: 'degraded' });
  expect(log).toHaveBeenLastCalledWith('Not ready: redis down');
  expect(await controller(down, down).readiness()).toEqual({ status: 'degraded' });
  expect(log).toHaveBeenLastCalledWith('Not ready: database and redis down');
});
