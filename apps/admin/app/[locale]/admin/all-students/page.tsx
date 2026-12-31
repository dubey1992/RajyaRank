import { cookies } from 'next/headers';
import Link from 'next/link';
import { ACCOUNT_STATUSES, CLASS_LEVELS, classLabel, type OversightChoices, type OversightPage, type OversightStudentRow } from '@rajyarank/contracts';
import { OversightFilters } from '@/components/OversightFilters';
import { Chip, DidNotOpen, Institute, Nothing, Pager, Table, oversightClosed } from '@/components/OversightParts';
import { Shell } from '@/components/Shell';
import { apiFetchServer } from '@/lib/api';
import { getMeOrRedirect } from '@/lib/auth';
import { resolveLocale } from '@/lib/i18n';
import { ACCOUNT_LABEL, day, filtersFrom, queryText, studyText } from '@/lib/oversight';

export const dynamic = 'force-dynamic';

export default async function AllStudentsPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = resolveLocale((await props.params).locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('सभी छात्र', 'All Students');
  const closed = oversightClosed(me, locale, title);
  if (closed) return closed;

  const search = await props.searchParams;
  const values = filtersFrom(search, ['q', 'org', 'status', 'study', 'plan']);
  const cookie = (await cookies()).toString();
  const [choices, list] = await Promise.all([
    apiFetchServer<OversightChoices>('/admin/oversight/choices', cookie),
    apiFetchServer<OversightPage<OversightStudentRow>>(`/admin/oversight/students${queryText({ ...values, ...filtersFrom(search, ['page']) })}`, cookie),
  ]);
  const path = `/${locale}/admin/all-students`;
  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-3xl text-sm text-muted">{L('हर संस्थान के छात्र, सिर्फ़ देखने के लिए। किसी छात्र को खोलना हाल की गतिविधियों में दर्ज होता है।', 'Every institute’s students, view only. Opening a student is recorded in Recent Activities.')}</p>
      <OversightFilters
        locale={locale} values={values} institutes={choices?.institutes ?? []} noInstitute={L('कोई संस्थान नहीं', 'No institute')}
        searchHint={L('नाम, ईमेल या मोबाइल', 'Name, email or mobile')}
        selects={[
          { name: 'status', label: L('स्थिति', 'Status'), groups: [{ choices: ACCOUNT_STATUSES.map((s) => ({ value: s, label: ACCOUNT_LABEL[s][locale] })) }] },
          {
            name: 'study', label: L('कक्षा या परीक्षा', 'Class or exam'), groups: [
              { label: L('कक्षा', 'Class'), choices: CLASS_LEVELS.map((c) => ({ value: `class:${c}`, label: classLabel(c, hi) })) },
              { label: L('परीक्षा', 'Exam'), choices: [...(choices?.exams ?? []).map((e) => ({ value: `exam:${e.id}`, label: [hi ? e.nameHi : e.nameEn, e.instituteName].filter(Boolean).join(' · ') })), { value: 'exam:OTHER', label: L('छात्र की लिखी दूसरी परीक्षा', 'Another exam the student typed') }] },
            ],
          },
          {
            name: 'plan', label: L('प्लान', 'Plan'), groups: [{ choices: [
              { value: 'INSTITUTE', label: L('संस्थान के ज़रिए', 'Through an institute') },
              { value: 'FREE', label: L('मुफ़्त दिनों पर', 'On free days') },
              ...(choices?.plans ?? []).map((p) => ({ value: p.code, label: hi ? p.nameHi : p.nameEn })),
              { value: 'PRO', label: L('पुराने Plus और Pro', 'Older Plus and Pro') },
              { value: 'ENDED', label: L('मुफ़्त दिन या प्लान खत्म', 'Free days or plan ended') },
            ] }],
          },
        ]}
        exportPath="/admin/oversight/students/export" exportName="all-students.csv"
      />
      {list ? (
        <>
          <p role="status" className="mb-2 text-sm text-ink">
            <b>{L(`${list.total.toLocaleString('en-IN')} छात्र`, `${list.total.toLocaleString('en-IN')} ${list.total === 1 ? 'student' : 'students'}`)}</b>
            {list.demo ? <span className="text-muted">{L(` · डेमो संस्थानों के ${list.demo.toLocaleString('en-IN')} और, इस गिनती में नहीं`, ` · ${list.demo.toLocaleString('en-IN')} more in demo institutes, not counted`)}</span> : null}
          </p>
          {list.rows.length ? (
            <Table minWidth="min-w-[860px]" heads={[L('नाम', 'Name'), L('संस्थान', 'Institute'), L('कक्षा या परीक्षा', 'Class or exam'), L('स्थिति', 'Status'), L('जुड़े', 'Joined'), L('आख़िरी बार सक्रिय', 'Last active')]}>
              {list.rows.map((s) => (
                <tr key={s.id}>
                  <td className="max-w-[260px] px-3 py-2">
                    <Link prefetch={false} href={`${path}/${s.id}`} className="inline-flex min-h-[32px] items-center font-bold text-navy-900 underline-offset-2 hover:underline">{s.name || L('नाम नहीं दिया', 'No name yet')}</Link>
                    <div className="truncate text-xs text-muted">{[s.phone, s.email].filter(Boolean).join(' · ') || '—'}</div>
                  </td>
                  <td className="max-w-[240px] px-3 py-2"><Institute of={s.institute} none={L('कोई संस्थान नहीं', 'No institute')} locale={locale} /></td>
                  <td className="max-w-[220px] px-3 py-2">{studyText(s, hi)}</td>
                  <td className="px-3 py-2"><Chip label={ACCOUNT_LABEL[s.status]} locale={locale} /></td>
                  <td className="whitespace-nowrap px-3 py-2">{day(s.joinedAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{day(s.lastActiveAt)}</td>
                </tr>
              ))}
            </Table>
          ) : <Nothing>{L('इन फ़िल्टर में कोई छात्र नहीं है।', 'No students match these filters.')}</Nothing>}
          <Pager path={path} values={values} page={list.page} count={list.total + list.demo} locale={locale} />
        </>
      ) : <DidNotOpen locale={locale} />}
    </Shell>
  );
}
