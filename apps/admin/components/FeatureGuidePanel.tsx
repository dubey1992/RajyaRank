'use client';
import Link from 'next/link';
import { Button } from '@rajyarank/ui';
import { FEATURE_GUIDES } from '@/lib/feature-guide';
import type { Locale } from '@/lib/i18n';

export interface GuidePanelItem {
  href: string;
  label: { hi: string; en: string };
}

/** "Read more" side panel for an Explore card — shows the feature's full
 *  guide (summary/who-uses/what-you-can-do/first-steps/good-to-know/
 *  related) without navigating away from Explore. `labelByHref` resolves
 *  `related` hrefs back to a display name — only the subset of nav items
 *  the caller already has in hand, not a global lookup, so it never needs
 *  to import the (function-valued, non-serializable) NAV array itself. */
export function FeatureGuidePanel({
  item,
  locale,
  labelByHref,
  onClose,
}: {
  item: GuidePanelItem | null;
  locale: Locale;
  labelByHref: Map<string, { hi: string; en: string }>;
  onClose: () => void;
}) {
  if (!item) return null;
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const guide = FEATURE_GUIDES[item.href as keyof typeof FEATURE_GUIDES];
  if (!guide) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-navy-950/40"
      role="dialog"
      aria-modal="true"
      aria-label={hi ? item.label.hi : item.label.en}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-lg font-black text-navy-900">{hi ? item.label.hi : item.label.en}</h2>
          <button type="button" onClick={onClose} aria-label={L('बंद करें', 'Close')} className="text-xl leading-none text-muted hover:text-ink">
            ×
          </button>
        </div>

        <p className="mb-4 text-sm text-ink">{hi ? guide.summary.hi : guide.summary.en}</p>

        <div className="mb-4">
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted">{L('कौन उपयोग करता है', 'Who uses it')}</h3>
          <p className="text-sm text-ink">{hi ? guide.whoUses.hi : guide.whoUses.en}</p>
        </div>

        <div className="mb-4">
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted">{L('आप क्या कर सकते हैं', 'What you can do')}</h3>
          <ul className="grid gap-1 text-sm text-ink">
            {(hi ? guide.whatYouCanDo.hi : guide.whatYouCanDo.en).map((line, i) => (
              <li key={i} className="flex gap-2">
                <span aria-hidden>•</span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mb-4">
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted">{L('पहला कदम', 'First steps')}</h3>
          <ol className="grid gap-1 text-sm text-ink">
            {(hi ? guide.firstSteps.hi : guide.firstSteps.en).map((line, i) => (
              <li key={i} className="flex gap-2">
                <span className="font-bold text-muted">{i + 1}.</span>
                <span>{line}</span>
              </li>
            ))}
          </ol>
        </div>

        {guide.goodToKnow ? (
          <div className="mb-4 rounded-md bg-surface-soft p-3">
            <h3 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted">{L('जानने योग्य', 'Good to know')}</h3>
            <p className="text-sm text-ink">{hi ? guide.goodToKnow.hi : guide.goodToKnow.en}</p>
          </div>
        ) : null}

        {guide.related?.length ? (
          <div className="mb-6">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-muted">{L('संबंधित', 'Related')}</h3>
            <div className="flex flex-wrap gap-2">
              {guide.related.map((href) => {
                const label = labelByHref.get(href);
                if (!label) return null;
                return (
                  <Link key={href} href={`/${locale}${href}`} className="rounded-full border border-line px-3 py-1 text-xs font-bold text-navy-900 hover:border-orange-500">
                    {hi ? label.hi : label.en}
                  </Link>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="mt-auto flex gap-2 pt-2">
          <Link href={`/${locale}${item.href}`} className="flex-1">
            <Button className="w-full text-sm">{L(`${item.label.hi} खोलें`, `Open ${item.label.en}`)}</Button>
          </Link>
          <Button variant="outline" onClick={onClose} className="text-sm">
            {L('बंद करें', 'Close')}
          </Button>
        </div>
      </div>
    </div>
  );
}
