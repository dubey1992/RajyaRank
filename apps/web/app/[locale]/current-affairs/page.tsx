import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import { StudentShell } from '@/components/StudentShell';
import { formatDate } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

interface CurrentAffair {
  id: string;
  dateFor: string;
  titleHi: string;
  titleEn: string;
  bodyHi: string | null;
  bodyEn: string | null;
  category: string;
  scope: string;
  publishedAt: string | null;
  orgName: string | null;
}

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'रोज़ाना करेंट अफेयर्स: BPSC, JPSC, SSC के लिए (फ्री)' : 'Daily Current Affairs for BPSC, JPSC & SSC (Free)';
  const description = hi
    ? 'सरकारी परीक्षाओं के लिए फ्री दैनिक करेंट अफेयर्स: राष्ट्रीय, बिहार और झारखंड की खबरें, BPSC, JPSC, SSC और बैंकिंग के लिए चुनी हुई। रोज़ अपडेट।'
    : 'Free daily current affairs for government exams: national, Bihar and Jharkhand news picked for BPSC, JPSC, SSC and banking. Updated every day.';
  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/current-affairs`,
      languages: { 'hi-IN': '/hi/current-affairs', 'en-IN': '/en/current-affairs', 'x-default': '/en/current-affairs' },
    },
  };
}

export default async function CurrentAffairsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const [me, items] = await Promise.all([
    getMe(cookie),
    apiFetchServer<CurrentAffair[]>('/current-affairs', '').then((r) => r ?? []),
  ]);

  const list =
    items.length === 0 ? (
      <p className="mt-8 text-sm text-muted">{L('जल्द ही नए अपडेट आएँगे।', 'New updates coming soon.')}</p>
    ) : (
      <ul className="mt-6 grid gap-4">
        {items.map((c) => (
          <li key={c.id} className="rounded-lg border border-line bg-white p-5">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-navy-100 px-2 py-0.5 font-extrabold text-navy-900">{c.category}</span>
              <span className="rounded-full bg-teal-100 px-2 py-0.5 font-extrabold text-teal-600">{c.scope}</span>
              {c.orgName ? (
                <span className="rounded-full bg-orange-100 px-2 py-0.5 font-extrabold text-orange-600">{c.orgName}</span>
              ) : (
                <span className="rounded-full bg-surface-soft px-2 py-0.5 font-extrabold text-muted">{L('RajyaRank संपादकीय', 'RajyaRank Editorial')}</span>
              )}
              {c.publishedAt && Date.now() - new Date(c.publishedAt).getTime() < 2 * 24 * 60 * 60 * 1000 ? (
                <span className="rounded-full bg-navy-100 px-2 py-0.5 font-extrabold text-navy-800">{L('नया', 'New')}</span>
              ) : null}
              <span className="text-muted">{formatDate(c.dateFor)}</span>
            </div>
            <Link href={`/${locale}/current-affairs/${c.id}`} className="block">
              <h2 className="text-lg font-black text-navy-900 hover:text-orange-600">{hi ? c.titleHi : c.titleEn}</h2>
              {(hi ? c.bodyHi : c.bodyEn) ? <p className="mt-1 text-sm text-ink">{hi ? c.bodyHi : c.bodyEn}</p> : null}
            </Link>
          </li>
        ))}
      </ul>
    );

  // Logged-in student → render inside the portal shell.
  if (me && me.kind === 'STUDENT') {
    return (
      <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('करंट अफेयर्स', 'Current Affairs')} hasInstitute={Boolean(me.orgId)}>
        <div className="mb-2">
          <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">
            {L('रोज़ाना करेंट अफेयर्स: BPSC, JPSC, SSC के लिए (फ्री)', 'Daily Current Affairs for BPSC, JPSC & SSC (Free)')}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {L(
              'सरकारी परीक्षाओं के लिए फ्री दैनिक करेंट अफेयर्स — राष्ट्रीय, बिहार और झारखंड की खबरें। BPSC, JPSC, SSC और बैंकिंग परीक्षाओं के लिए चुनी हुई, रोज़ अपडेट होने वाली।',
              'Free daily current affairs for government exams — national, Bihar and Jharkhand news. Picked for BPSC, JPSC, SSC and banking exams, updated every day.',
            )}
          </p>
        </div>
        {list}
      </StudentShell>
    );
  }

  // Public visitor → marketing header.
  return (
    <>
      <PublicHeader locale={locale} me={me} />
      <main id="main" className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-black text-navy-950">
          {L('रोज़ाना करेंट अफेयर्स: BPSC, JPSC, SSC के लिए (फ्री)', 'Daily Current Affairs for BPSC, JPSC & SSC (Free)')}
        </h1>
        <p className="mt-2 text-muted">
          {L(
            'सरकारी परीक्षाओं के लिए फ्री दैनिक करेंट अफेयर्स — राष्ट्रीय, बिहार और झारखंड की खबरें। BPSC, JPSC, SSC और बैंकिंग परीक्षाओं के लिए चुनी हुई, रोज़ अपडेट होने वाली।',
            'Free daily current affairs for government exams — national, Bihar and Jharkhand news. Picked for BPSC, JPSC, SSC and banking exams, updated every day.',
          )}
        </p>
        {list}
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
