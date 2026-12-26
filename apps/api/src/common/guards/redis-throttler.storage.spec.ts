import type Redis from 'ioredis';
import type { RedisService } from '../../redis/redis.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';

const RedisMock = jest.requireActual<new () => Redis>('ioredis-mock');
const server = (client: unknown) => new RedisThrottlerStorage({ client } as RedisService);
const hit = (s: RedisThrottlerStorage, key = 'login') => s.increment(key, 60_000, 5, 60_000, 'default');

describe('RedisThrottlerStorage', () => {
  let client: Redis;
  beforeEach(async () => {
    client = new RedisMock();
    await client.flushall();
  });

  it('counts one limit across all servers', async () => {
    const servers = [server(client), server(client), server(client)];
    const hits = await Promise.all(Array.from({ length: 12 }, (_, i) => hit(servers[i % 3]!)));
    expect(hits.filter((h) => !h.isBlocked)).toHaveLength(5);
    expect(hits.find((h) => h.isBlocked)).toMatchObject({ timeToBlockExpire: 60 });
    expect((await hit(servers[0]!, 'another')).isBlocked).toBe(false);
  });

  it('gives every count an end, even one left without', async () => {
    await client.set('rr:rate:login', 99);
    await hit(server(client));
    expect(await client.pttl('rr:rate:login')).toBeGreaterThan(0);
  });

  it('keeps limiting on its own while Redis is down, and does not ask it every time', async () => {
    const exec = jest.fn().mockRejectedValue(new Error('down'));
    const chain = { incr: () => chain, pttl: () => chain, exec };
    const s = server({ multi: () => chain });
    jest.spyOn(s['logger'], 'error').mockImplementation(() => undefined);
    const hits = [];
    for (let i = 0; i < 7; i++) hits.push((await hit(s)).isBlocked);
    expect(hits).toEqual([false, false, false, false, false, true, true]);
    expect(exec).toHaveBeenCalledTimes(1);
    s.onApplicationShutdown();
  });

  it('does not wait for a Redis that never answers', async () => {
    const chain = { incr: () => chain, pttl: () => chain, exec: () => new Promise(() => undefined) };
    const s = server({ multi: () => chain });
    jest.spyOn(s['logger'], 'error').mockImplementation(() => undefined);
    const start = Date.now();
    expect((await hit(s)).totalHits).toBe(1);
    expect(Date.now() - start).toBeLessThan(2000);
    s.onApplicationShutdown();
  });
});
