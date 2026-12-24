import type { FeatureKey, MeResponse } from '@rajyarank/contracts';

/**
 * UI-only permission hints. These improve UX (hide/disable controls) but are
 * NEVER trusted for security — the backend re-checks every protected action via
 * the central policy engine and returns 403 PERMISSION_DENIED regardless of
 * what the client renders.
 */
export function can(me: MeResponse | null, code: string): boolean {
  if (!me) return false;
  return me.permissionCodes.includes(code);
}

/** `pausedFeatures` can be missing: this portal is deployed before the API. */
export function isPaused(me: MeResponse, key: FeatureKey): boolean {
  return me.pausedFeatures?.includes(key) ?? false;
}
