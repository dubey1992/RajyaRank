import Link from 'next/link';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { visibleNavItems, type NavItem } from '@/lib/nav';
import { ExploreGrid, type ExploreGroup } from '@/components/ExploreGrid';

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

export default async function AdminExplorePage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);

  const items = visibleNavItems(me);
  const groups: ExploreGroup[] = CATEGORY_ORDER.map((cat) => ({
    category: cat,
    categoryLabel: CATEGORY_LABEL[cat],
    items: items.filter((n) => n.category === cat).map((n) => ({ href: n.href, label: n.label, description: n.description, category: n.category })),
  })).filter((g) => g.items.length > 0);

  return (
    <Shell me={me} locale={locale} title={hi ? 'सुविधाएँ खोजें' : 'Explore features'}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <p className="max-w-2xl text-sm text-muted">
          {hi
            ? 'आपकी भूमिका के अनुसार हर उपलब्ध सुविधा की सूची — हर नाम आपके बाईं ओर के नेविगेशन में भी मौजूद है।'
            : 'Every feature available to your role, in one reference list — each one also lives in the sidebar on the left.'}
        </p>
        <Link href={`/${locale}/admin/explore/all`} className="flex-none text-sm font-bold text-orange-600 hover:underline">
          {hi ? 'सभी देखें →' : 'View all →'}
        </Link>
      </div>
      <ExploreGrid groups={groups} locale={locale} />
    </Shell>
  );
}
