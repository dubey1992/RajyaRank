'use client';
import { useState } from 'react';
import type { AiCreditAutoTopUpView, ProductView } from '@rajyarank/contracts';
import { Alert, Button } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { istDateTime } from '@/lib/format-date';

/** Auto top-up (UF-06): a payment link for the chosen pack when credits are
 *  low. Nothing is ever charged without the Head paying. */
export function AiCreditAutoTopUp({ initial, packs, locale }: { initial: AiCreditAutoTopUpView; packs: ProductView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [view, setView] = useState(initial);
  const [packId, setPackId] = useState(initial.packProductId ?? packs[0]?.id ?? '');
  const [busy, setBusy] = useState<'on' | 'off' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { enabled, link } = view;
  const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN')}`;
  const unsold = enabled && !view.packProductId;

  async function save(on: boolean) {
    setBusy(on ? 'on' : 'off');
    setError(null);
    try {
      setView(await apiFetch<AiCreditAutoTopUpView>('/academic/ai-credits/auto-top-up', { method: 'POST', body: JSON.stringify({ enabled: on, packProductId: on ? packId : null }) }));
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="auto-top-up" aria-labelledby="auto-top-up-title" className="mb-4 scroll-mt-24 rounded-lg border border-line bg-white p-5">
      <h2 id="auto-top-up-title" className="text-sm font-bold text-navy-900">
        {L('ऑटो टॉप-अप', 'Auto top-up')} · {enabled ? L('चालू', 'On') : L('बंद', 'Off')}
      </h2>
      <p className="mt-1 text-xs text-muted">
        {L(
          '80% क्रेडिट इस्तेमाल होने पर और क्रेडिट खत्म होने पर हम आपको चुने हुए पैक का भुगतान लिंक ईमेल करते हैं। जब तक आप भुगतान नहीं करते, कोई पैसा नहीं कटता।',
          'When 80% of your credits are used, and when they run out, we email you a payment link for the pack you choose. Nothing is charged unless you pay.',
        )}
      </p>
      {error ? <div className="mt-3"><Alert tone="error">{error}</Alert></div> : null}
      {link ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface-soft p-3 text-sm">
          <div>
            <p className="font-bold text-navy-900">
              {hi ? link.titleHi : link.titleEn} · {link.credits.toLocaleString('en-IN')} {L('क्रेडिट', 'credits')}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {L(`लिंक भेजा गया: ${istDateTime(link.sentAt)} · ${istDateTime(link.expiresAt)} तक मान्य`, `Link sent ${istDateTime(link.sentAt)} · works until ${istDateTime(link.expiresAt)}`)}
            </p>
            <p className="mt-0.5 text-xs text-muted">{L('Razorpay से भुगतान की पुष्टि होते ही क्रेडिट जुड़ जाएँगे।', 'Credits are added as soon as Razorpay confirms the payment.')}</p>
          </div>
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="rounded-md bg-navy-900 px-4 py-2 text-sm font-bold text-white">
            {L(`${rupees(link.amountMinor)} का भुगतान करें`, `Pay ${rupees(link.amountMinor)}`)}
          </a>
        </div>
      ) : null}
      {unsold ? <p className="mt-3 text-xs text-danger">{L('आपका चुना हुआ पैक अब नहीं मिलता। दूसरा पैक चुनें।', 'The pack you chose is no longer sold. Choose another.')}</p> : null}
      {packs.length ? (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-0">
            <label htmlFor="auto-top-up-pack" className="mb-1 block text-xs font-bold text-muted">{L('पैक', 'Pack')}</label>
            <select id="auto-top-up-pack" className="max-w-full rounded-md border border-line bg-white px-3 py-2 text-sm" value={packId} onChange={(e) => setPackId(e.target.value)}>
              {packs.map((p) => (
                <option key={p.id} value={p.id}>{hi ? p.titleHi : p.titleEn} · {rupees(p.priceMinor)}</option>
              ))}
            </select>
          </div>
          {!enabled || packId !== view.packProductId ? (
            <Button type="button" loading={busy === 'on'} disabled={busy !== null} onClick={() => void save(true)}>
              {enabled ? L('पैक बदलें', 'Change pack') : L('ऑटो टॉप-अप चालू करें', 'Turn on auto top-up')}
            </Button>
          ) : null}
          {enabled ? (
            <Button type="button" variant="secondary" loading={busy === 'off'} disabled={busy !== null} onClick={() => void save(false)}>
              {L('ऑटो टॉप-अप बंद करें', 'Turn off auto top-up')}
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">{L('अभी कोई पैक उपलब्ध नहीं है।', 'No packs are available right now.')}</p>
      )}
    </section>
  );
}
