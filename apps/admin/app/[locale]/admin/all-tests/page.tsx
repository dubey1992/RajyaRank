import { cookies } from 'next/headers';
import Link from 'next/link';
import { TEST_TYPES, type ContentStatus, type OversightChoices, type OversightPage, type OversightTestRow } from '@rajyarank/contracts';
import { OversightFilters } from '@/components/OversightFilters';
import { Chip, DidNotOpen, Institute, Nothing, Pager, Table, oversightClosed } from '@/components/OversightParts';
import { Shell } from '@/components/Shell';
import { apiFetchServer } from '@/lib/api';
import { getMeOrRedirect } from '@/lib/auth';
import { resolveLocale } from '@/lib/i18n';
import { TEST_TYPE_LABEL } from '@/lib/labels';
import { TEST_STATUS_LABEL, day, filtersFrom, queryText } from '@/lib/oversight';

export const dynamic = 'force-dynamic';

export default async function AllTestsPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = resolveLocale((await props.params).locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('सभी टेस्ट', 'All Tests');
  const closed = oversightClosed(me, locale, title);
  if (closed) return closed;

  const search = await props.searchParams;
  const values = filtersFrom(search, ['org', 'status', 'type']);
  const cookie = (await cookies()).toString();
  const [choices, list] = await Promise.all([
    apiFetchServer<OversightChoices>('/admin/oversight/choices', cookie),
    apiFetchServer<OversightPage<OversightTestRow>>(`/admin/oversight/tests${queryText({ ...values, ...filtersFrom(search, ['page']) })}`, cookie),
  ]);
  const path = `/${locale}/admin/all-tests`;
  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-3xl text-sm text-muted">{L('हर संस्थान के टेस्ट, सिर्फ़ देखने के लिए। बदलना और प्रकाशित करना संस्थान के हाथ में रहता है। किसी टेस्ट को खोलना हाल की गतिविधियों में दर्ज होता है।', 'Every institute’s tests, view only. Editing and publishing stay with the institute. Opening a test is recorded in Recent Activities.')}</p>
      <OversightFilters
        locale={locale} values={values} institutes={choices?.institutes ?? []} noInstitute={L('RajyaRank के अपने टेस्ट', 'RajyaRank’s own tests')}
        selects={[
          { name: 'status', label: L('स्थिति', 'Status'), groups: [{ choices: (Object.keys(TEST_STATUS_LABEL) as ContentStatus[]).map((s) => ({ value: s, label: TEST_STATUS_LABEL[s][locale] })) }] },
          { name: 'type', label: L('प्रकार', 'Type'), groups: [{ choices: TEST_TYPES.map((t) => ({ value: t, label: TEST_TYPE_LABEL[t][locale] })) }] },
        ]}
        exportPath="/admin/oversight/tests/export" exportName="all-tests.csv"
      />
      {list ? (
        <>
          <p role="status" className="mb-2 text-sm text-ink">
            <b>{L(`${list.total.toLocaleString('en-IN')} टेस्ट`, `${list.total.toLocaleString('en-IN')} ${list.total === 1 ? 'test' : 'tests'}`)}</b>
            {list.demo ? <span className="text-muted">{L(` · डेमो संस्थानों के ${list.demo.toLocaleString('en-IN')} और, इस गिनती में नहीं`, ` · ${list.demo.toLocaleString('en-IN')} more in demo institutes, not counted`)}</span> : null}
          </p>
          {list.rows.length ? (
            <Table minWidth="min-w-[900px]" heads={[L('टेस्ट', 'Test'), L('संस्थान', 'Institute'), L('प्रश्न', 'Questions'), L('स्थिति', 'Status'), L('प्रयास', 'Attempts'), L('औसत स्कोर', 'Average score'), L('तारीखें', 'Dates')]}>
              {list.rows.map((t) => (
                <tr key={t.id}>
                  <td className="max-w-[280px] px-3 py-2">
                    <Link prefetch={false} href={`${path}/${t.id}`} className="inline-flex min-h-[32px] items-center font-bold text-navy-900 underline-offset-2 hover:underline">{hi ? t.titleHi : t.titleEn}</Link>
                    <div className="text-xs text-muted">{TEST_TYPE_LABEL[t.type][locale]}</div>
                  </td>
                  <td className="max-w-[240px] px-3 py-2"><Institute of={t.institute} none="RajyaRank" locale={locale} /></td>
                  <td className="px-3 py-2 tabular-nums">{t.questions}</td>
                  <td className="px-3 py-2">{t.status ? <Chip label={TEST_STATUS_LABEL[t.status]} locale={locale} /> : '—'}</td>
                  <td className="px-3 py-2 tabular-nums">{t.attempts}</td>
                  <td className="px-3 py-2 tabular-nums">{t.averagePercent === null ? '—' : `${t.averagePercent}%`}</td>
                  <td className="whitespace-nowrap px-3 py-2">{L('बनाया', 'Created')} {day(t.createdAt)}{t.publishedAt ? <span className="block text-xs text-muted">{L('प्रकाशित', 'Published')} {day(t.publishedAt)}</span> : null}</td>
                </tr>
              ))}
            </Table>
          ) : <Nothing>{L('इन फ़िल्टर में कोई टेस्ट नहीं है।', 'No tests match these filters.')}</Nothing>}
          <Pager path={path} values={values} page={list.page} count={list.total + list.demo} locale={locale} />
        </>
      ) : <DidNotOpen locale={locale} />}
    </Shell>
  );
}
