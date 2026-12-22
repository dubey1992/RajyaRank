/**
 * Least-data-to-model redaction (Phase 9). Every tool's return value passes
 * through this before it becomes part of the conversation sent to Anthropic —
 * the model only ever sees what a tool explicitly chose to hand it, but this
 * is defense in depth: a tool reusing an existing service's return type (e.g.
 * AnalyticsService.atRiskStudents, whose AtRiskStudentView includes `phone`)
 * must not leak a field the service was never asked to withhold.
 *
 * ALWAYS_STRIP applies to every caller. MINOR_STRIP applies in addition when
 * the acting student is a minor (StudentProfile.isMinor) — no real name,
 * school, phone, or photo reference ever reaches the model for a child, only
 * class/topic/answer content (see the approved Phase 9-13 plan).
 */
const ALWAYS_STRIP = new Set([
  'phone',
  'email',
  'password',
  'passwordHash',
  'otp',
  'token',
  'accessToken',
  'refreshToken',
  'razorpayKeyId',
  'razorpayCustomerId',
  'providerOrderId',
  'kycDocument',
  'cardLast4',
]);

const MINOR_STRIP = new Set([
  'fullName',
  'displayName',
  'name',
  'schoolName',
  'imageAssetId',
  'photoAssetId',
  'faceAssetId',
]);

function redactValue(value: unknown, strip: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) return value.map((v) => redactValue(v, strip));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (strip.has(key)) continue;
      out[key] = redactValue(v, strip);
    }
    return out;
  }
  return value;
}

export function redactForModel(payload: unknown, opts: { isMinor: boolean }): unknown {
  const strip = opts.isMinor ? new Set([...ALWAYS_STRIP, ...MINOR_STRIP]) : ALWAYS_STRIP;
  return redactValue(payload, strip);
}
