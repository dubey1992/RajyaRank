'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, Alert } from '@rajyarank/ui';
import type { LiveClassAudience } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { LiveClassAudienceField } from '@/components/LiveClassAudienceField';

/** Teacher Today's "Go live" action (Phase 2) — a short modal (paste the
 *  YouTube Live URL/ID and say who it is for; title/duration/startsAt are all derived server-side
 *  from the session). Once live, attendance auto-marks itself (source=
 *  LIVE_CLASS) once the class ends via the worker sweep — reviewable/
 *  correctable on the existing, unchanged "Take roll call" screen. */
export function GoLiveButton({
  sessionId,
  locale,
  liveClassPhase,
  defaultAudience = null,
  canChooseAudience = false,
}: {
  sessionId: string;
  locale: 'hi' | 'en';
  liveClassPhase: 'LIVE_NOW' | 'ENDED' | null;
  /** Null for RajyaRank's own batch: its classes are for everyone with the course. */
  defaultAudience?: LiveClassAudience | null;
  canChooseAudience?: boolean;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [youtubeUrlOrId, setYoutubeUrlOrId] = useState('');
  const [audience, setAudience] = useState<LiveClassAudience>(defaultAudience ?? 'PUBLIC');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/teacher/sessions/${sessionId}/go-live`, { method: 'POST', body: JSON.stringify({ youtubeUrlOrId, audience: defaultAudience && canChooseAudience ? audience : undefined }) });
      setOpen(false);
      setYoutubeUrlOrId('');
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (liveClassPhase === 'LIVE_NOW') {
    return (
      <span className="flex items-center gap-1.5 rounded-md bg-danger/10 px-3 py-1.5 text-xs font-extrabold text-danger">
        <span className="h-1.5 w-1.5 rounded-full bg-danger" />
        {L('लाइव', 'Live')}
      </span>
    );
  }
  if (liveClassPhase === 'ENDED') {
    return <span className="rounded-md border border-line px-3 py-1.5 text-xs font-bold text-muted">{L('लाइव क्लास समाप्त', 'Live class ended')}</span>;
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-line px-3 py-1.5 text-xs font-extrabold text-navy-900 hover:bg-surface-soft">
        {L('गो लाइव', 'Go live')}
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-xl">
            <h3 className="mb-3 text-lg font-black text-navy-900">{L('लाइव क्लास शुरू करें', 'Go live')}</h3>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Field
              label={L('YouTube Live लिंक', 'YouTube Live URL')}
              name="youtubeUrl"
              value={youtubeUrlOrId}
              onChange={(e) => setYoutubeUrlOrId(e.target.value)}
              placeholder="https://youtube.com/watch?v=... or youtu.be/..."
            />
            {defaultAudience ? <div className="mt-3"><LiveClassAudienceField value={audience} onChange={setAudience} canChoose={canChooseAudience} locale={locale} /></div> : null}
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)} className="min-h-[40px] px-4 text-sm">{L('रद्द करें', 'Cancel')}</Button>
              <Button onClick={() => void submit()} loading={busy} disabled={!youtubeUrlOrId.trim()} className="min-h-[40px] px-4 text-sm">{L('लाइव शुरू करें', 'Go live')}</Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
