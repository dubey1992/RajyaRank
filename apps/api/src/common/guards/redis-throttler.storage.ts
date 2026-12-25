import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ThrottlerStorageService, type ThrottlerStorage } from '@nestjs/throttler';
import { RedisService } from '../../redis/redis.service';

type Hit = Awaited<ReturnType<ThrottlerStorage['increment']>>;
/** Redis normally answers in a millisecond or two. */
const WAIT_MS = 500;
const RETRY_AFTER_MS = 10_000;

/**
 * Keeps rate-limit counts in Redis, so a limit is the same however many API
 * servers are running (SEC-06). If Redis is unreachable, each server counts by
 * itself for a while: limits get looser, but the site stays up.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly logger = new Logger('RateLimit');
  private readonly local = new ThrottlerStorageService();
  private localUntil = 0;

  constructor(private readonly redis: RedisService) {}

  async increment(key: string, ttl: number, limit: number, blockDuration: number, name: string): Promise<Hit> {
    if (Date.now() >= this.localUntil) {
      let timer: NodeJS.Timeout | undefined;
      try {
        const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Redis is slow')), WAIT_MS); });
        return await Promise.race([this.count(`rr:rate:${key}`, ttl, limit), late]);
      } catch (e) {
        this.localUntil = Date.now() + RETRY_AFTER_MS;
        this.logger.error(`Counting rate limits on this server only: ${(e as Error).message}`);
      } finally {
        clearTimeout(timer);
      }
    }
    return this.local.increment(key, ttl, limit, blockDuration, name);
  }

  private async count(key: string, ttl: number, limit: number): Promise<Hit> {
    const [[hitError, hits], [ttlError, left]] = (await this.redis.client.multi().incr(key).pttl(key).exec()) as [[Error | null, number], [Error | null, number]];
    if (hitError ?? ttlError) throw hitError ?? ttlError;
    // A new count has no end yet; nor has one whose server stopped before setting it.
    if (left < 0) await this.redis.client.pexpire(key, ttl);
    const seconds = Math.ceil((left < 0 ? ttl : left) / 1000);
    const isBlocked = hits > limit;
    return { totalHits: hits, timeToExpire: seconds, isBlocked, timeToBlockExpire: isBlocked ? seconds : 0 };
  }

  onApplicationShutdown() {
    this.local.onApplicationShutdown();
  }
}
