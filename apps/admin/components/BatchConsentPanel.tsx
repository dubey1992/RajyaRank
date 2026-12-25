'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, ConfirmDialog } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { BatchConsentResult } from '@rajyarank/contracts';

/** Lets an Academic Head say, for a whole batch, that the institute already
 *  has the parents' consent. */
export function BatchConsentPanel({ batchId, locale }: { batchId: string; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [preview, setPreview] = useState<BatchConsentResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const path = `/admin/batches/${batchId}/parent-consent`;

  useEffect(() => {
    apiFetch<BatchConsentResult>(path).then(setPreview).catch(() => setPreview(null));
  }, [path]);

  async function record() {
    setBusy(true);
    setError(null);
    try {
      const done = await apiFetch<BatchConsentResult>(path, { method: 'POST' });
      setSaved(done.recorded);
      setPreview(await apiFetch<BatchConsentResult>(path));
    } catch (e) {
      setError((e as ApiError).message ?? L('सहेजा नहीं जा सका।', 'Could not save.'));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (!preview) return null;
  const notes = [
    preview.alreadyRecorded ? L(`पहले से दर्ज: ${preview.alreadyRecorded}`, `Already recorded: ${preview.alreadyRecorded}`) : null,
    preview.withdrawn ? L(`सहमति वापस ली गई: ${preview.withdrawn}। इन्हें "छात्र प्रबंधन" पेज से एक-एक करके दर्ज करें।`, `Consent withdrawn: ${preview.withdrawn}. Record these one by one in Manage Students.`) : null,
    preview.adults ? L(`18 या ज़्यादा उम्र के: ${preview.adults}`, `18 or over: ${preview.adults}`) : null,
    preview.otherInstitute ? L(`आपके संस्थान के नहीं: ${preview.otherInstitute}`, `Not in your institute: ${preview.otherInstitute}`) : null,
  ].filter(Boolean);

  return (
    <section className="mb-4 rounded-md border border-line bg-white p-4" data-testid="batch-consent">
      <h2 className="text-sm font-extrabold text-ink">{L('RajyaRank AI ट्यूटर के लिए अभिभावक की सहमति', 'Parent consent for RajyaRank AI Tutor')}</h2>
      <p className="mb-3 mt-1 max-w-2xl text-xs text-muted">{L('18 साल से कम उम्र के छात्रों को RajyaRank AI ट्यूटर के लिए अभिभावक की सहमति चाहिए। अगर आपके संस्थान के पास सहमति है, तो यहाँ दर्ज करें।', 'Students under 18 need a parent’s consent to use RajyaRank AI Tutor. If your institute already has it, record it here.')}</p>
      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
      {saved !== null ? <div className="mb-3"><Alert tone="success">{L(`${saved} छात्रों की सहमति दर्ज हुई।`, `Consent recorded for ${saved} student(s).`)}</Alert></div> : null}
      {preview.recorded ? (
        <Button onClick={() => setConfirming(true)} loading={busy} className="text-sm">{L(`${preview.recorded} छात्रों की सहमति दर्ज करें`, `Record consent for ${preview.recorded} student(s)`)}</Button>
      ) : saved === null ? <p className="text-xs font-bold text-ink">{L('अभी दर्ज करने के लिए कोई छात्र नहीं।', 'No students left to record.')}</p> : null}
      {notes.length ? <ul className="mt-3 list-disc pl-4 text-xs text-muted">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      <ConfirmDialog
        open={confirming}
        title={L('क्या आपके पास अभिभावकों की सहमति है?', 'Do you have the parents’ consent?')}
        message={L(`आप पुष्टि कर रहे हैं कि इन ${preview.recorded} छात्रों के अभिभावकों ने आपके संस्थान को RajyaRank AI ट्यूटर के लिए सहमति दी है। यह आपके नाम से दर्ज होगा।`, `You confirm that a parent of each of these ${preview.recorded} student(s) agreed, to your institute, that their child may use RajyaRank AI Tutor. This is saved with your name.`)}
        confirmLabel={L('हाँ, दर्ज करें', 'Yes, record it')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        busy={busy}
        onConfirm={() => void record()}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}
