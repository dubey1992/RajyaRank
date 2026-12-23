'use client';
import { useState } from 'react';
import Link from 'next/link';
import { FeatureGuidePanel } from './FeatureGuidePanel';
import type { Group, FeatureCard } from '@/lib/explore-items';

/** Client wrapper for the student Explore page's card grid — owns which
 *  card's "Read more" panel is open, same pattern as the admin portal's
 *  ExploreGrid. The card itself stays a direct link (Open); Read more opens
 *  the panel instead of navigating away. */
export function ExploreGrid({ groups, locale }: { groups: readonly Group[]; locale: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [openItem, setOpenItem] = useState<FeatureCard | null>(null);
  const labelByHref = new Map(groups.flatMap((g) => g.items).map((i) => [i.href, { hi: i.nameHi, en: i.nameEn }]));

  return (
    <div className="grid gap-8">
      {groups.map((g) => (
        <section key={g.titleEn}>
          <h2 className="mb-3 text-[11px] font-black uppercase tracking-wide text-muted">{L(g.titleHi, g.titleEn)}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.items.map((f) => (
              <div key={f.href} className="flex items-start gap-3 rounded-[18px] border border-line bg-white p-4">
                <span className="grid h-11 w-11 flex-none place-items-center rounded-[14px] bg-surface-soft text-xl">{f.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-extrabold text-navy-950">{L(f.nameHi, f.nameEn)}</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{L(f.descHi, f.descEn)}</p>
                  <div className="mt-2 flex gap-3 text-[11px] font-bold">
                    <Link href={`/${locale}${f.href}`} className="text-orange-600 hover:underline">
                      {L('खोलें', 'Open')}
                    </Link>
                    <button type="button" onClick={() => setOpenItem(f)} className="text-navy-950 hover:underline">
                      {L('और पढ़ें', 'Read more')}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      <FeatureGuidePanel item={openItem} locale={locale} labelByHref={labelByHref} onClose={() => setOpenItem(null)} />
    </div>
  );
}
