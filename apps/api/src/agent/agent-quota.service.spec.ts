import { RedisService } from '../redis/redis.service';
import { AgentQuotaService, DEFAULT_DAILY_STUDENT_MESSAGES } from './agent-quota.service';

/**
 * AT-03 — "a Pro buyer's 6th question goes through" at the layer that
 * actually gates it (AgentQuotaService.consume, a real fixed-window Redis
 * counter via the in-memory ioredis-mock backend). This stands in for a live
 * e2e against POST /agent/chat: ANTHROPIC_API_KEY is unset in local dev, so
 * that endpoint always fails at its own "AI assistant is not available yet"
 * guard before ever reaching this quota check (same documented limitation
 * noted for AT-01/AT-02's chat-tool paths).
 */
function buildQuota() {
  process.env.REDIS_INMEMORY = 'true';
  const redis = new RedisService({ APP_ENV: 'development', REDIS_URL: 'redis://unused' } as never);
  return { quota: new AgentQuotaService(redis), redis };
}

describe('AgentQuotaService.consume — AT-03 Plus/Pro daily cap', () => {
  it("a Pro buyer's 50/day cap lets a 6th question through on the same day", async () => {
    const { quota, redis } = buildQuota();
    const userId = `pro-buyer-${Date.now()}`;
    for (let i = 0; i < 5; i++) {
      await expect(quota.consume(userId, 50)).resolves.toBe(true);
    }
    await expect(quota.consume(userId, 50)).resolves.toBe(true);
    expect(await quota.usedToday(userId)).toBe(6);
    await redis.onModuleDestroy();
  });

  it('the Free-tier default (5/day) blocks a 6th question, for contrast', async () => {
    const { quota, redis } = buildQuota();
    const userId = `free-${Date.now()}`;
    for (let i = 0; i < DEFAULT_DAILY_STUDENT_MESSAGES; i++) {
      await expect(quota.consume(userId)).resolves.toBe(true);
    }
    await expect(quota.consume(userId)).resolves.toBe(false);
    await redis.onModuleDestroy();
  });

  it('usedToday reads the counter without incrementing it', async () => {
    const { quota, redis } = buildQuota();
    const userId = `peek-${Date.now()}`;
    expect(await quota.usedToday(userId)).toBe(0);
    await quota.consume(userId, 50);
    await quota.consume(userId, 50);
    expect(await quota.usedToday(userId)).toBe(2);
    expect(await quota.usedToday(userId)).toBe(2);
    await redis.onModuleDestroy();
  });
});

describe('AgentQuotaService — giving a question back (OL-06)', () => {
  it('frees one question at the cap, and never invents one for a day that has gone', async () => {
    const { quota, redis } = buildQuota();
    const userId = `back-${Date.now()}`;
    const now = new Date();
    for (let i = 0; i < 5; i++) await quota.consume(userId);
    await quota.giveBack(userId, now);
    expect(await quota.usedToday(userId)).toBe(4);
    await expect(quota.consume(userId)).resolves.toBe(true);

    const fresh = `fresh-${Date.now()}`;
    await quota.giveBack(fresh, now);
    expect(await quota.usedToday(fresh)).toBe(0);

    await quota.consumeOrgStudentDaily('org-1', userId, 10);
    await quota.giveBackOrgStudentDaily('org-1', userId, now);
    expect(await quota.orgUsedToday('org-1', userId)).toBe(0);
    await redis.onModuleDestroy();
  });
});

describe('AgentQuotaService.takeAiTest — AU-01', () => {
  it('a plan’s own daily cap blocks a test past it, and never touches the tutor-chat counter', async () => {
    const { quota, redis } = buildQuota();
    const userId = `ai-test-${Date.now()}`;
    await expect(quota.takeAiTest(userId, 1)).resolves.toBe(true);
    await expect(quota.takeAiTest(userId, 1)).resolves.toBe(false);
    expect(await quota.aiTestsUsedToday(userId)).toBe(1);
    expect(await quota.usedToday(userId)).toBe(0);
    await redis.onModuleDestroy();
  });

  it('null is unlimited, same as every other plan limit here', async () => {
    const { quota, redis } = buildQuota();
    const userId = `ai-test-unlimited-${Date.now()}`;
    for (let i = 0; i < 10; i++) await expect(quota.takeAiTest(userId, null)).resolves.toBe(true);
    await redis.onModuleDestroy();
  });

  it('a failed generation gives today’s test back', async () => {
    const { quota, redis } = buildQuota();
    const userId = `ai-test-giveback-${Date.now()}`;
    const now = new Date();
    await quota.takeAiTest(userId, 1);
    await quota.giveBackAiTest(userId, now);
    expect(await quota.aiTestsUsedToday(userId)).toBe(0);
    await expect(quota.takeAiTest(userId, 1)).resolves.toBe(true);
    await redis.onModuleDestroy();
  });
});
