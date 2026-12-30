'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@rajyarank/ui';
import type { Group } from '@/lib/explore-items';
import { FEATURE_GUIDES } from '@/lib/feature-guide';

/** /explore/all — every Explore feature, fully expanded, with a search box
 *  and per-group jump links. Client-side search over a small (13-item)
 *  static dataset, same pattern as the admin portal's equivalent page. */
export function ExploreAllBrowser({ groups, locale }: { groups: readonly Group[]; locale: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [query, setQuery] = useState('');
  const labelByHref = new Map(groups.flatMap((g) => g.items).map((i) => [i.href, { hi: i.nameHi, en: i.nameEn }]));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter((item) => {
          const guide = FEATURE_GUIDES[item.href as keyof typeof FEATURE_GUIDES];
          const haystack = [item.nameHi, item.nameEn, item.descHi, item.descEn, guide?.summary.hi ?? '', guide?.summary.en ?? ''].join(' ').toLowerCase();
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
        className="mb-4 w-full max-w-sm rounded-2xl border border-site-rule px-3 py-2 text-sm text-site-ink outline-none focus:border-site-saffron"
      />

      <div className="mb-6 flex flex-wrap gap-2">
        {groups.map((g) => (
          <a key={g.titleEn} href={`#${slug(g.titleEn)}`} className="rounded-full border border-site-rule px-3 py-1 text-xs font-bold text-site-ink hover:border-site-saffron">
            {L(g.titleHi, g.titleEn)}
          </a>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-site-body">{L('कोई मिलान नहीं मिला।', 'No matches found.')}</p>
      ) : (
        <div className="grid gap-10">
          {filtered.map((g) => (
            <section key={g.titleEn} id={slug(g.titleEn)}>
              <h2 className="mb-4 scroll-mt-20 text-xs font-black uppercase tracking-[0.1em] text-site-body">{L(g.titleHi, g.titleEn)}</h2>
              <div className="grid gap-4">
                {g.items.map((item) => {
                  const guide = FEATURE_GUIDES[item.href as keyof typeof FEATURE_GUIDES];
                  return (
                    <article key={item.href} className="rounded-[20px] border border-site-rule bg-white p-5">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <span className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-site-mist text-lg">{item.icon}</span>
                          <h3 className="text-base font-extrabold text-site-ink">{L(item.nameHi, item.nameEn)}</h3>
                        </div>
                        <Link href={`/${locale}${item.href}`}>
                          <Button variant="outline" className="text-xs">
                            {L(`${item.nameHi} खोलें`, `Open ${item.nameEn}`)}
                          </Button>
                        </Link>
                      </div>
                      {guide ? (
                        <>
                          <p className="mb-3 text-sm text-site-ink">{L(guide.summary.hi, guide.summary.en)}</p>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <h4 className="mb-1 text-xs font-extrabold uppercase tracking-[0.1em] text-site-body">{L('आप क्या कर सकते हैं', 'What you can do')}</h4>
                              <ul className="grid gap-0.5 text-sm text-site-ink">
                                {(hi ? guide.whatYouCanDo.hi : guide.whatYouCanDo.en).map((line, i) => (
                                  <li key={i}>• {line}</li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <h4 className="mb-1 text-xs font-extrabold uppercase tracking-[0.1em] text-site-body">{L('पहला कदम', 'First steps')}</h4>
                              <ol className="grid gap-0.5 text-sm text-site-ink">
                                {(hi ? guide.firstSteps.hi : guide.firstSteps.en).map((line, i) => (
                                  <li key={i}>
                                    {i + 1}. {line}
                                  </li>
                                ))}
                              </ol>
                            </div>
                          </div>
                          {guide.goodToKnow ? <p className="mt-3 rounded-xl bg-site-mist p-2 text-xs text-site-body">{L(guide.goodToKnow.hi, guide.goodToKnow.en)}</p> : null}
                          {guide.related?.length ? (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {guide.related.map((href) => {
                                const label = labelByHref.get(href);
                                if (!label) return null;
                                return (
                                  <Link key={href} href={`/${locale}${href}`} className="rounded-full border border-site-rule px-2.5 py-0.5 text-xs font-bold text-site-ink hover:border-site-saffron">
                                    {L(label.hi, label.en)}
                                  </Link>
                                );
                              })}
                            </div>
                          ) : null}
                        </>
                      ) : (
                        <p className="text-sm text-site-body">{L(item.descHi, item.descEn)}</p>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function slug(titleEn: string): string {
  return titleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}
