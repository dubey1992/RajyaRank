import Link from 'next/link';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { visibleNavItems, type NavItem } from '@/lib/nav';
import { FEATURE_GUIDES } from '@/lib/feature-guide';
import { ExploreAllBrowser, type AllGuideGroup } from '@/components/ExploreAllBrowser';

export const dynamic = 'force-dynamic';

const CATEGORY_LABEL: Record<NavItem['category'], { hi: string; en: string }> = {
  core: { hi: 'मुख्य', en: 'Core' },
  students: { hi: 'छात्र', en: 'Students' },
  content: { hi: 'कंटेंट', en: 'Content' },
  tests: { hi: 'टेस्ट', en: 'Tests' },
  finance: { hi: 'वित्त', en: 'Finance' },
  marketing: { hi: 'मार्केटिंग', en: 'Marketing' },
  support: { hi: 'सहायता', en: 'Support' },
  platform: { hi: 'मंच प्रबंधन', en: 'Platform' },
};
const CATEGORY_ORDER: NavItem['category'][] = ['core', 'students', 'content', 'tests', 'finance', 'marketing', 'support', 'platform'];

export default async function AdminExploreAllPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);

  const items = visibleNavItems(me);
  const groups: AllGuideGroup[] = CATEGORY_ORDER.map((cat) => ({
    category: cat,
    categoryLabel: CATEGORY_LABEL[cat],
    items: items
      .filter((n) => n.category === cat)
      .map((n) => ({ href: n.href, label: n.label, guide: FEATURE_GUIDES[n.href] })),
  })).filter((g) => g.items.length > 0);

  return (
    <Shell me={me} locale={locale} title={hi ? 'सभी सुविधाएँ' : 'All features'}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <p className="max-w-2xl text-sm text-muted">
          {hi
            ? 'हर सुविधा की पूरी जानकारी एक ही पन्ने पर — खोजें या सीधे किसी श्रेणी पर जाएँ।'
            : 'Every feature, fully expanded, on one page — search or jump straight to a category.'}
        </p>
        <Link href={`/${locale}/admin/explore`} className="flex-none text-sm font-bold text-orange-600 hover:underline">
          {hi ? '← वापस' : '← Back'}
        </Link>
      </div>
      <ExploreAllBrowser groups={groups} locale={locale} />
    </Shell>
  );
}
