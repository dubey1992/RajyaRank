'use client';
import { useState } from 'react';
import Link from 'next/link';
import { FeatureGuidePanel, type GuidePanelItem } from './FeatureGuidePanel';
import type { Locale } from '@/lib/i18n';

export interface ExploreItem extends GuidePanelItem {
  description: { hi: string; en: string };
  category: string;
}

export interface ExploreGroup {
  category: string;
  categoryLabel: { hi: string; en: string };
  items: ExploreItem[];
}

/** Client wrapper for the admin Explore page's card grid — owns which
 *  card's "Read more" panel is open. Each card keeps its own Open link
 *  (direct navigation, unchanged) alongside a new Read more button that
 *  opens FeatureGuidePanel instead of navigating away. */
export function ExploreGrid({ groups, locale }: { groups: ExploreGroup[]; locale: Locale }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [openItem, setOpenItem] = useState<ExploreItem | null>(null);
  const labelByHref = new Map(groups.flatMap((g) => g.items).map((i) => [i.href, i.label]));

  return (
    <div className="grid gap-6">
      {groups.map((g) => (
        <section key={g.category}>
          <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">{hi ? g.categoryLabel.hi : g.categoryLabel.en}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.items.map((n) => (
              <div key={n.href} className="rounded-lg border border-line bg-white p-4">
                <h3 className="text-sm font-extrabold text-navy-900">{hi ? n.label.hi : n.label.en}</h3>
                <p className="mt-1 text-xs text-muted">{hi ? n.description.hi : n.description.en}</p>
                <div className="mt-3 flex gap-3 text-xs font-bold">
                  <Link href={`/${locale}${n.href}`} className="text-orange-600 hover:underline">
                    {L('खोलें', 'Open')}
                  </Link>
                  <button type="button" onClick={() => setOpenItem(n)} className="text-navy-900 hover:underline">
                    {L('और पढ़ें', 'Read more')}
                  </button>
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
