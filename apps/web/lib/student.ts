import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { offFeatures, type FeatureKey, type MeResponse, type TutorStatusView } from '@rajyarank/contracts';
import type { PhotoGate } from '@/components/MySubjects';
import { apiFetchServer } from '@/lib/api';
import { waitingPageFor } from '@/lib/approval';

/** Two-letter avatar initials from a display name (falls back to "S"). */
export function initialsOf(name: string | null): string {
  if (!name) return 'S';
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || 'S';
}

/** Authenticated identity for the student shell. Null when unauthenticated.
 *  Shared within one page render, so the page and the shell make one request.
 *
 *  Every signed-in page must ask through here, never /auth/me directly: this
 *  is the one place that sends a student whose account isn't open yet to the
 *  waiting page (docs/sign-up-approval.md). */
export const getMe = cache(async (cookie: string): Promise<MeResponse | null> => {
  const me = await apiFetchServer<MeResponse>('/auth/me', cookie);
  const waiting = me?.approval ? waitingPageFor((await headers()).get('x-pathname')) : null;
  if (waiting) redirect(waiting);
  return me;
});

export function isPaused(me: MeResponse | null, key: FeatureKey): boolean {
  return offFeatures(me).includes(key);
}

/** Why the AI can't read a photo for this student yet; null when it can. */
export function photoGate(me: MeResponse, tutor: TutorStatusView | null): PhotoGate {
  if (isPaused(me, 'student_tutor') || tutor?.off) return 'off';
  if (me.ageUnknown && !isPaused(me, 'tutor_parent_consent')) return 'age';
  return me.parentConsentNeeded ? 'consent' : null;
}
