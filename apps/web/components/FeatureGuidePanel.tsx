'use client';
import Link from 'next/link';
import { Button } from '@rajyarank/ui';
import { FEATURE_GUIDES } from '@/lib/feature-guide';
import type { FeatureCard } from '@/lib/explore-items';

/** "Read more" side panel for an Explore card — shows the feature's full
 *  guide without navigating away from Explore. Matches the Explore page's
 *  own rounded/soft visual language rather than the admin portal's. */
export function FeatureGuidePanel({
  item,
  locale,
  labelByHref,
  onClose,
}: {
  item: FeatureCard | null;
  locale: string;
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
      className="fixed inset-0 z-[110] flex justify-end bg-site-ink/40"
      role="dialog"
      aria-modal="true"
      aria-label={hi ? item.nameHi : item.nameEn}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 flex-none place-items-center rounded-2xl bg-site-mist text-xl">{item.icon}</span>
            <h2 className="font-display text-lg font-extrabold text-site-ink">{hi ? item.nameHi : item.nameEn}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={L('बंद करें', 'Close')} className="grid h-11 w-11 flex-none place-items-center text-xl leading-none text-site-body hover:text-site-ink">
            ×
          </button>
        </div>

        <p className="mb-4 text-sm text-site-ink">{hi ? guide.summary.hi : guide.summary.en}</p>

        <div className="mb-4">
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.1em] text-site-body">{L('आप क्या कर सकते हैं', 'What you can do')}</h3>
          <ul className="grid gap-1 text-sm text-site-ink">
            {(hi ? guide.whatYouCanDo.hi : guide.whatYouCanDo.en).map((line, i) => (
              <li key={i} className="flex gap-2">
                <span aria-hidden>•</span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mb-4">
          <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.1em] text-site-body">{L('पहला कदम', 'First steps')}</h3>
          <ol className="grid gap-1 text-sm text-site-ink">
            {(hi ? guide.firstSteps.hi : guide.firstSteps.en).map((line, i) => (
              <li key={i} className="flex gap-2">
                <span className="font-bold text-site-body">{i + 1}.</span>
                <span>{line}</span>
              </li>
            ))}
          </ol>
        </div>

        {guide.goodToKnow ? (
          <div className="mb-4 rounded-2xl bg-site-mist p-3">
            <h3 className="mb-1 text-xs font-extrabold uppercase tracking-[0.1em] text-site-body">{L('जानने योग्य', 'Good to know')}</h3>
            <p className="text-sm text-site-ink">{hi ? guide.goodToKnow.hi : guide.goodToKnow.en}</p>
          </div>
        ) : null}

        {guide.related?.length ? (
          <div className="mb-6">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-[0.1em] text-site-body">{L('संबंधित', 'Related')}</h3>
            <div className="flex flex-wrap gap-2">
              {guide.related.map((href) => {
                const label = labelByHref.get(href);
                if (!label) return null;
                return (
                  <Link key={href} href={`/${locale}${href}`} className="rounded-full border border-site-rule px-3 py-1 text-xs font-bold text-site-ink hover:border-site-saffron">
                    {hi ? label.hi : label.en}
                  </Link>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="mt-auto flex gap-2 pt-2">
          <Link href={`/${locale}${item.href}`} className="flex-1">
            <Button className="w-full text-sm">{L(`${item.nameHi} खोलें`, `Open ${item.nameEn}`)}</Button>
          </Link>
          <Button variant="outline" onClick={onClose} className="text-sm">
            {L('बंद करें', 'Close')}
          </Button>
        </div>
      </div>
    </div>
  );
}
