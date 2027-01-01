import { z } from 'zod';

/**
 * Central, zod-validated environment schema. The API validates process.env at
 * boot and fails fast on misconfiguration. Frontends read only NEXT_PUBLIC_*.
 */
export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  // Deployment tier — distinct from NODE_ENV (staging/preprod run with NODE_ENV=production).
  // No default (FX-04): a server that starts without this set must fail, not
  // silently run as 'local' — that tier is the only one where test-only
  // shortcuts like AUTH_DEV_SKIP_MFA/AUTH_DEV_SKIP_RATE_LIMIT are honored.
  // Every real place the API boots (scripts/dev-up.sh, ci.yml,
  // ops-staging.yml, ops-production.yml, .env.example and its per-tier
  // copies) already sets it explicitly.
  APP_ENV: z.enum(['local', 'staging', 'preproduction', 'production']),
  API_PORT: z.coerce.number().int().positive().default(4000),
  /** Proxies in front of the API whose X-Forwarded-For entry is trusted. One
   *  load balancer = 1. Too high lets callers fake their address; 0 makes
   *  every visitor look like the load balancer. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  WEB_PUBLIC_URL: z.string().url().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL: z.coerce.number().int().positive().default(600),
  REFRESH_TOKEN_TTL: z.coerce.number().int().positive().default(2_592_000),
  // How long a staff "trust this device" MFA-skip lasts. Independent of
  // REFRESH_TOKEN_TTL — a device can stay trusted for MFA well past when its
  // refresh session naturally expires.
  TRUSTED_DEVICE_TTL: z.coerce.number().int().positive().default(60 * 24 * 60 * 60),
  // Empty means "host-only" (no shared-subdomain cookie scoping) — the safe
  // default for a schema meant to serve every environment. Local dev sets
  // this explicitly to 'localhost' in .env.
  COOKIE_DOMAIN: z.string().optional().default(''),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  // 'none' only when the frontend and API don't share a parent domain (see
  // cookies.ts for the full explanation). Defaults to 'lax' — the more
  // secure choice — everywhere except where explicitly overridden.
  COOKIE_SAME_SITE: z.enum(['lax', 'none']).default('lax'),

  FIELD_ENCRYPTION_KEY: z.string().min(32),

  SMS_PROVIDER: z.enum(['log', 'msg91', 'twilio']).default('log'),
  SMS_API_KEY: z.string().optional().default(''),
  OTP_TTL: z.coerce.number().int().positive().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  // Text messages a day (SEC-05): in all, outside India, and to one number.
  // An Academic Head is told when one person uses more than this many times
  // their own daily average, and at least this many credits in a day (CL-03).
  AI_UNUSUAL_USE_TIMES: z.coerce.number().positive().default(3),
  AI_UNUSUAL_USE_MIN_CREDITS: z.coerce.number().int().positive().default(30),
  SMS_DAILY_BUDGET: z.coerce.number().int().positive().default(2000),
  SMS_ABROAD_DAILY_BUDGET: z.coerce.number().int().positive().default(200),
  SMS_PER_NUMBER_DAILY: z.coerce.number().int().positive().default(10),
  SMS_PER_NUMBER_ABROAD_DAILY: z.coerce.number().int().positive().default(5),
  // Number ranges never texted, as the SMS provider lists them: "+4470,+97150123".
  SMS_BLOCKED_PREFIXES: z.string().default(''),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('RajyaRank <no-reply@rajyarank.dev>'),
  // Internal inbox that "Contact Us" submissions are emailed to. Optional —
  // if unset, submissions are still persisted (visible in the staff admin
  // queue) but no notification email is sent.
  CONTACT_NOTIFY_EMAIL: z.string().optional().default(''),
  // Internal inbox that "Request a Demo" submissions are emailed to — same
  // optional pattern as CONTACT_NOTIFY_EMAIL, kept separate since demo
  // requests are sales leads a different team may want routed differently.
  DEMO_NOTIFY_EMAIL: z.string().optional().default(''),

  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_CALLBACK_URL: z.string().optional().default(''),

  // S3_ENDPOINT/S3_ACCESS_KEY/S3_SECRET_KEY are only set for local dev (MinIO),
  // which has no concept of IAM roles. Left unset in staging/production — real
  // AWS S3 access there comes from the ECS task's IAM role instead (see
  // S3Service), never a long-lived access key.
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('ap-south-1'),
  S3_ACCESS_KEY: z.string().optional().default(''),
  S3_SECRET_KEY: z.string().optional().default(''),
  S3_BUCKET_PRIVATE: z.string().default('rajyarank-private'),

  INVITATION_TTL_HOURS: z.coerce.number().int().positive().default(48),
  ADMIN_PUBLIC_URL: z.string().url().default('http://localhost:3001'),

  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),

  LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),
  // 1 = single active session per account; a new login evicts every other
  // device (see SessionService.enforceConcurrentSessionLimit, which already
  // revokes oldest-first past this count — this is a policy value, not new
  // mechanism). Override upward per-environment if concurrent devices are
  // ever wanted again.
  MAX_CONCURRENT_SESSIONS: z.coerce.number().int().positive().default(1),

  // TESTING ONLY: skip the staff MFA step and issue an AAL2 session directly.
  // Only honored when APP_ENV=local — never staging/preproduction/production.
  AUTH_DEV_SKIP_MFA: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  // TESTING ONLY: skip per-IP request throttling. Every e2e spec's sign-ins
  // share one address (the test runner), so the real per-route limits
  // (e.g. 10/min on email-code/verify) are exhausted well before a full CI
  // run finishes — this isn't a limit any real visitor would ever hit, so
  // raising it for everyone isn't the fix. Only honored when APP_ENV=local.
  AUTH_DEV_SKIP_RATE_LIMIT: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  SENTRY_DSN: z.string().optional().default(''),

  // Web Push (VAPID). Empty → push disabled; the endpoints degrade gracefully.
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default('mailto:no-reply@rajyarank.com'),

  // FCM (native mobile push). Same degrade-gracefully-when-empty contract as
  // VAPID above — a full Firebase service-account JSON document, as issued
  // by the Firebase console (Project settings → Service accounts).
  FCM_SERVICE_ACCOUNT_JSON: z.string().optional().default(''),

  // Meta (Facebook) Conversions API — server-side half of the web Pixel.
  // Same degrade-gracefully-when-empty contract as FCM/VAPID above. The
  // Pixel ID itself isn't secret (apps/web also has it, as
  // NEXT_PUBLIC_META_PIXEL_ID, baked into the client-side snippet) — only
  // the access token is.
  META_PIXEL_ID: z.string().optional().default(''),
  META_CONVERSIONS_API_ACCESS_TOKEN: z.string().optional().default(''),

  // Anthropic Messages API (AI tutor/assistant agent, Phase 9+). Same
  // degrade-gracefully-when-empty contract as the integrations above — the
  // agent module reports itself unavailable rather than failing boot.
  ANTHROPIC_API_KEY: z.string().optional().default(''),
  ANTHROPIC_AGENT_MODEL: z.string().default('claude-haiku-5-5'),
  // For jobs where being right matters more than cost. Which job uses which
  // model is in apps/api/src/agent/models.ts.
  ANTHROPIC_STRONG_MODEL: z.string().default('claude-sonnet-5-6'),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
}).refine((env) => !(env.COOKIE_SAME_SITE === 'none' && !env.COOKIE_SECURE), {
  message: 'COOKIE_SAME_SITE=none requires COOKIE_SECURE=true — browsers silently reject SameSite=None cookies that are not Secure.',
  path: ['COOKIE_SECURE'],
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

/** Every test-only setting that's honored only when APP_ENV='local' (FX-04).
 *  Keep in sync with the AUTH_DEV_SKIP_* gates in auth.service.ts,
 *  otp.service.ts and visitor-throttler.guard.ts. */
export function activeDevSettings(env: ApiEnv): string[] {
  if (env.APP_ENV !== 'local') return [];
  const names: (keyof ApiEnv)[] = ['AUTH_DEV_SKIP_MFA', 'AUTH_DEV_SKIP_RATE_LIMIT'];
  return names.filter((name) => env[name] === true);
}

export function loadApiEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  const parsed = apiEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
