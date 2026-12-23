'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@rajyarank/ui';
import type { Locale } from '@/lib/i18n';
import type { FeatureGuide } from '@/lib/feature-guide';

export interface AllGuideItem {
  href: string;
  label: { hi: string; en: string };
  guide: FeatureGuide;
}
export interface AllGuideGroup {
  category: string;
  categoryLabel: { hi: string; en: string };
  items: AllGuideItem[];
}

/** /admin/explore/all — every feature visible to the caller, fully
 *  expanded (not behind a Read-more panel), with a search box and
 *  per-category jump links. Search matches label + guide summary text in
 *  the current locale, client-side only (the dataset is small — at most
 *  ~40 items). */
export function ExploreAllBrowser({ groups, locale }: { groups: AllGuideGroup[]; locale: Locale }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [query, setQuery] = useState('');
  const labelByHref = new Map(groups.flatMap((g) => g.items).map((i) => [i.href, i.label]));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter((item) => {
          const haystack = [item.label.hi, item.label.en, item.guide.summary.hi, item.guide.summary.en].join(' ').toLowerCase();
          return haystack.includes(q);
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, query]);

  return (
    <div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={L('सुविधा खोजें…', 'Search features…')}
        className="mb-4 w-full max-w-sm rounded-md border border-line px-3 py-2 text-sm"
      />

      <div className="mb-6 flex flex-wrap gap-2">
        {groups.map((g) => (
          <a key={g.category} href={`#${g.category}`} className="rounded-full border border-line px-3 py-1 text-xs font-bold text-navy-900 hover:border-orange-500">
            {hi ? g.categoryLabel.hi : g.categoryLabel.en}
          </a>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted">{L('कोई मिलान नहीं मिला।', 'No matches found.')}</p>
      ) : (
        <div className="grid gap-10">
          {filtered.map((g) => (
            <section key={g.category} id={g.category}>
              <h2 className="mb-4 scroll-mt-20 text-sm font-black uppercase tracking-wide text-muted">{hi ? g.categoryLabel.hi : g.categoryLabel.en}</h2>
              <div className="grid gap-4">
                {g.items.map((item) => (
                  <article key={item.href} className="rounded-lg border border-line bg-white p-5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-extrabold text-navy-900">{hi ? item.label.hi : item.label.en}</h3>
                      <Link href={`/${locale}${item.href}`}>
                        <Button variant="outline" className="text-xs">
                          {L(`${item.label.hi} खोलें`, `Open ${item.label.en}`)}
                        </Button>
                      </Link>
                    </div>
                    <p className="mb-3 text-sm text-ink">{hi ? item.guide.summary.hi : item.guide.summary.en}</p>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <h4 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted">{L('कौन उपयोग करता है', 'Who uses it')}</h4>
                        <p className="text-sm text-ink">{hi ? item.guide.whoUses.hi : item.guide.whoUses.en}</p>
                      </div>
                      <div>
                        <h4 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted">{L('पहला कदम', 'First steps')}</h4>
                        <ol className="grid gap-0.5 text-sm text-ink">
                          {(hi ? item.guide.firstSteps.hi : item.guide.firstSteps.en).map((line, i) => (
                            <li key={i}>
                              {i + 1}. {line}
                            </li>
                          ))}
                        </ol>
                      </div>
                    </div>

                    <div className="mt-3">
                      <h4 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted">{L('आप क्या कर सकते हैं', 'What you can do')}</h4>
                      <ul className="grid gap-0.5 text-sm text-ink">
                        {(hi ? item.guide.whatYouCanDo.hi : item.guide.whatYouCanDo.en).map((line, i) => (
                          <li key={i}>• {line}</li>
                        ))}
                      </ul>
                    </div>

                    {item.guide.goodToKnow ? (
                      <p className="mt-3 rounded-md bg-surface-soft p-2 text-xs text-muted">{hi ? item.guide.goodToKnow.hi : item.guide.goodToKnow.en}</p>
                    ) : null}

                    {item.guide.related?.length ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {item.guide.related.map((href) => {
                          const label = labelByHref.get(href);
                          if (!label) return null;
                          return (
                            <Link key={href} href={`/${locale}${href}`} className="rounded-full border border-line px-2.5 py-0.5 text-xs font-bold text-navy-900 hover:border-orange-500">
                              {hi ? label.hi : label.en}
                            </Link>
                          );
                        })}
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
