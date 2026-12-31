import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { boardLabel, type OversightStudentDetail } from '@rajyarank/contracts';
import { Chip, Facts, Institute, Nothing, Pager, Section, Table, oversightClosed } from '@/components/OversightParts';
import { Shell } from '@/components/Shell';
import { apiFetchServer } from '@/lib/api';
import { getMeOrRedirect } from '@/lib/auth';
import { resolveLocale } from '@/lib/i18n';
import { TEST_TYPE_LABEL } from '@/lib/labels';
import { ACCOUNT_LABEL, BATCH_LABEL, MARK_LABEL, day, dayTime, filtersFrom, queryText, studyText } from '@/lib/oversight';
import { PLAN_STATUS } from '@/lib/plan-words';

export const dynamic = 'force-dynamic';

export default async function AllStudentsDetailPage(props: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('छात्र', 'Student');
  const closed = oversightClosed(me, locale, title);
  if (closed) return closed;

  const s = await apiFetchServer<OversightStudentDetail>(`/admin/oversight/students/${encodeURIComponent(params.id)}${queryText(filtersFrom(await props.searchParams, ['page']))}`, (await cookies()).toString());
  if (!s) notFound();
  const { profile: p, attendance: a } = s;
  const marks = (['PRESENT', 'LATE', 'ABSENT', 'LEAVE'] as const).map((m) => ({ m, n: a.counts[m] }));
  return (
    <Shell me={me} locale={locale} title={title}>
      <Link prefetch={false} href={`/${locale}/admin/all-students`} className="inline-flex min-h-[44px] items-center text-sm font-bold text-navy-900 underline">{L('← सभी छात्र', '← All Students')}</Link>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="break-words text-xl font-black text-navy-900">{s.name || L('नाम नहीं दिया', 'No name yet')}</h1>
        <Chip label={ACCOUNT_LABEL[s.status]} locale={locale} />
      </div>
      <Facts items={[
        [L('संस्थान', 'Institute'), <Institute key="i" of={s.institute} none={L('कोई संस्थान नहीं', 'No institute')} locale={locale} />],
        [L('मोबाइल', 'Mobile'), s.phone],
        [L('ईमेल', 'Email'), s.email],
        [L('कक्षा या परीक्षा', 'Class or exam'), studyText(s, hi)],
        ...(p.board ? [[L('बोर्ड', 'Board'), boardLabel(p.board, hi)] as [string, string]] : []),
        ...(p.collegeCourse ? [[L('कॉलेज कोर्स', 'College course'), p.collegeCourse] as [string, string]] : []),
        [L('राज्य', 'State'), hi ? p.stateHi : p.stateEn],
        [L('शैक्षणिक योग्यता', 'Qualification'), p.qualification],
        [L('18 साल से कम', 'Under 18'), p.isMinor === null ? L('पता नहीं', 'Not known') : p.isMinor ? L('हाँ', 'Yes') : L('नहीं', 'No')],
        [L('भाषा', 'Language'), p.language === 'hi' ? L('हिंदी', 'Hindi') : L('अंग्रेज़ी', 'English')],
        [L('जुड़े', 'Joined'), day(s.joinedAt)],
        [L('आख़िरी बार सक्रिय', 'Last active'), dayTime(s.lastActiveAt)],
      ]} />

      <Section title={L('प्लान', 'Plan')}>
        {s.plan ? (
          <Facts items={[
            [L('प्लान', 'Plan'), s.plan.plan ? (hi ? s.plan.plan.nameHi : s.plan.plan.nameEn) : L('मुफ़्त', 'Free')],
            [L('स्थिति', 'Status'), <Chip key="p" label={PLAN_STATUS[s.plan.status]} locale={locale} />],
            [L('कब तक', 'Ends'), day(s.plan.endsAt)],
            [L('ऑटोपे', 'Autopay'), s.plan.autopay ? L('चालू', 'On') : L('बंद', 'Off')],
          ]} />
        ) : (
          <Nothing>
            {L('यह छात्र अपने संस्थान के ज़रिए पढ़ता है।', 'This student studies through their institute.')}
            {s.ownPlan ? ` ${L(`इनका अपना प्लान भी है: ${s.ownPlan.nameHi}, ${day(s.ownPlan.endsAt)} तक।`, `They also have their own plan: ${s.ownPlan.nameEn}, until ${day(s.ownPlan.endsAt)}.`)}` : ''}
          </Nothing>
        )}
      </Section>

      <Section title={L('कोर्स', 'Courses')}>
        {s.courses.length ? (
          <Table minWidth="min-w-[520px]" heads={[L('कोर्स', 'Course'), L('स्थिति', 'Status'), L('शुरू', 'Started'), L('कब तक', 'Ends')]}>
            {s.courses.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2 font-bold">{hi ? c.titleHi : c.titleEn}</td>
                <td className="px-3 py-2"><Chip locale={locale} label={c.active ? { hi: 'चालू', en: 'Active', tone: 'bg-teal-100 text-success' } : { hi: 'खत्म', en: 'Ended', tone: 'bg-line text-ink' }} /></td>
                <td className="whitespace-nowrap px-3 py-2">{day(c.startsAt)}</td>
                <td className="whitespace-nowrap px-3 py-2">{c.endsAt ? day(c.endsAt) : L('कोई सीमा नहीं', 'No end date')}</td>
              </tr>
            ))}
          </Table>
        ) : <Nothing>{L('कोई कोर्स नहीं खरीदा या मिला है।', 'No courses bought or given.')}</Nothing>}
      </Section>

      <Section title={L('बैच', 'Batches')}>
        {s.batches.length ? (
          <Table minWidth="min-w-[520px]" heads={[L('बैच', 'Batch'), L('कोर्स', 'Course'), L('स्थिति', 'Status'), L('जुड़े', 'Joined')]}>
            {s.batches.map((b) => (
              <tr key={b.id}>
                <td className="px-3 py-2 font-bold">{hi ? b.nameHi : b.nameEn}</td>
                <td className="px-3 py-2">{hi ? b.courseHi : b.courseEn}</td>
                <td className="px-3 py-2"><Chip label={BATCH_LABEL[b.status]} locale={locale} /></td>
                <td className="whitespace-nowrap px-3 py-2">{day(b.joinedAt)}</td>
              </tr>
            ))}
          </Table>
        ) : <Nothing>{L('किसी बैच में नहीं है।', 'Not in any batch.')}</Nothing>}
      </Section>

      <Section title={L('उपस्थिति', 'Attendance')}>
        {marks.some((x) => x.n) ? (
          <>
            <ul className="mb-3 flex flex-wrap gap-2">{marks.map(({ m, n }) => <li key={m} className={`rounded-lg px-3 py-2 text-sm font-bold ${MARK_LABEL[m].tone}`}>{MARK_LABEL[m][locale]}: {n}</li>)}</ul>
            <p className="mb-1 text-xs text-muted">{L('आख़िरी 20 कक्षाएँ', 'The latest 20 classes')}</p>
            <Table minWidth="min-w-[420px]" heads={[L('कक्षा का समय', 'Class time'), L('बैच', 'Batch'), L('उपस्थिति', 'Attendance')]}>
              {a.recent.map((r) => (
                <tr key={r.id}><td className="whitespace-nowrap px-3 py-2">{dayTime(r.startsAt)}</td><td className="px-3 py-2">{hi ? r.batchHi : r.batchEn}</td><td className="px-3 py-2"><Chip label={MARK_LABEL[r.status]} locale={locale} /></td></tr>
              ))}
            </Table>
          </>
        ) : <Nothing>{L('अभी कोई उपस्थिति दर्ज नहीं है।', 'No attendance recorded yet.')}</Nothing>}
      </Section>

      <Section title={L(`टेस्ट परिणाम (${s.tests.total})`, `Test results (${s.tests.total})`)}>
        {s.tests.rows.length ? (
          <Table minWidth="min-w-[560px]" heads={[L('टेस्ट', 'Test'), L('प्रकार', 'Type'), L('स्कोर', 'Score'), L('जमा किया', 'Submitted')]}>
            {s.tests.rows.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2"><Link prefetch={false} href={`/${locale}/admin/all-tests/${t.testId}`} className="inline-flex min-h-[32px] items-center font-bold text-navy-900 underline-offset-2 hover:underline">{hi ? t.titleHi : t.titleEn}</Link></td>
                <td className="px-3 py-2">{TEST_TYPE_LABEL[t.type][locale]}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{t.score} / {t.maxScore}</td>
                <td className="whitespace-nowrap px-3 py-2">{dayTime(t.submittedAt)}</td>
              </tr>
            ))}
          </Table>
        ) : <Nothing>{L('अभी कोई टेस्ट पूरा नहीं किया।', 'No finished tests yet.')}</Nothing>}
        <Pager path={`/${locale}/admin/all-students/${s.id}`} values={{}} page={s.tests.page} count={s.tests.total} locale={locale} />
      </Section>
      <p className="mt-6 text-xs text-muted">{L('ट्यूटर की चैट, फ़ोटो, पासवर्ड और कोड यहाँ नहीं दिखाए जाते।', 'Tutor chats, photos, passwords and codes are never shown here.')}</p>
    </Shell>
  );
}
