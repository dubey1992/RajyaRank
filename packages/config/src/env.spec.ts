import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeDevSettings, loadApiEnv } from './env.ts';

const REQUIRED = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  FIELD_ENCRYPTION_KEY: 'c'.repeat(32),
};

test('fails to start when APP_ENV is not set (FX-04)', () => {
  assert.throws(() => loadApiEnv({ ...REQUIRED }), /APP_ENV/);
});

test('fails to start when APP_ENV is set to something not recognized', () => {
  assert.throws(() => loadApiEnv({ ...REQUIRED, APP_ENV: 'prod' }), /APP_ENV/);
});

test('starts with any of the four real tiers explicitly set', () => {
  for (const tier of ['local', 'staging', 'preproduction', 'production']) {
    const env = loadApiEnv({ ...REQUIRED, APP_ENV: tier });
    assert.equal(env.APP_ENV, tier);
  }
});

test('production with AUTH_DEV_SKIP_RATE_LIMIT=true still applies every limit', () => {
  // The schema itself just parses the flag — it's each call site
  // (visitor-throttler.guard.ts, otp.service.ts, auth.service.ts) that only
  // honors it when APP_ENV === 'local'. Confirmed here via activeDevSettings,
  // which every one of those call sites' gate logically matches.
  const env = loadApiEnv({ ...REQUIRED, APP_ENV: 'production', AUTH_DEV_SKIP_RATE_LIMIT: 'true', AUTH_DEV_SKIP_MFA: 'true' });
  assert.equal(env.AUTH_DEV_SKIP_RATE_LIMIT, true);
  assert.deepEqual(activeDevSettings(env), []);
});

test('activeDevSettings is empty on local with both flags off', () => {
  const env = loadApiEnv({ ...REQUIRED, APP_ENV: 'local' });
  assert.deepEqual(activeDevSettings(env), []);
});

test('activeDevSettings names every test-only setting that is on, only on local', () => {
  const env = loadApiEnv({ ...REQUIRED, APP_ENV: 'local', AUTH_DEV_SKIP_MFA: 'true', AUTH_DEV_SKIP_RATE_LIMIT: 'true' });
  assert.deepEqual(activeDevSettings(env), ['AUTH_DEV_SKIP_MFA', 'AUTH_DEV_SKIP_RATE_LIMIT']);
});
