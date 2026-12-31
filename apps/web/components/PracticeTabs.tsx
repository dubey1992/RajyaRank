'use client';
import { useState } from 'react';
import Link from 'next/link';
import { SegmentedTabs, SiteCard } from '@rajyarank/ui';
import { studentMenuShows } from '@rajyarank/contracts';
import type { CustomTopicView, PersonalQuizView, StudentPaperView, StudentPyqPaperListItem, StudentTestListItem } from '@rajyarank/contracts';
import { topicHref } from '@/lib/topic-session';

export interface PracticeDueRetest {
  retestId: string;
  topic?: { customTopicId?: string; topicId?: string };
  conceptNames: { nameHi: string; nameEn: string }[];
}

type Tab = 'mine' | 'revise' | 'papers' | 'tests';

const dashedCls = 'flex min-h-[52px] items-center justify-center rounded-2xl border-2 border-dashed border-site-field px-3 text-center text-[15px] font-bold text-site-ink hover:border-site-saffron';
const rowCls = 'flex min-h-[56px] items-center justify-between gap-3 rounded-[18px] border border-site-rule bg-white p-4 hover:bg-site-mist';
const emptyCls = 'rounded-[20px] border border-dashed border-site-rule p-6 text-center text-sm text-site-body';

/** RV-06's phone "Practice" tab — My tests / Revision / Past papers as one
 *  page with 3 sub-tabs (a 4th, institute-only "Tests" tab for institute
 *  students), matching the Practice board. Each tab is a condensed view of
 *  real data already served by the separate full pages (/my-quizzes,
 *  /revision, /pyq, /my-papers, /tests), which keep working unchanged for
 *  wider screens and for whatever this tab's rows link out to. */
export function PracticeTabs({
  locale,
  quizzes,
  quizTopics,
  dueRetests,
  weakCount,
  pyqPapers,
  myPapers,
  showTests,
  visibleKeys,
  tests,
  tutorPaused,
  aiTestsOn,
}: {
  locale: 'hi' | 'en';
  quizzes: PersonalQuizView[];
  quizTopics: CustomTopicView[];
  dueRetests: PracticeDueRetest[];
  weakCount: number;
  pyqPapers: StudentPyqPaperListItem[];
  myPapers: StudentPaperView[];
  showTests: boolean;
  /** RV-09: this student's menu items; undefined shows every tab. */
  visibleKeys?: readonly string[];
  tests: StudentTestListItem[];
  tutorPaused: boolean;
  /** AU-01 — shows the "Make a test" entry point when the switch is on. */
  aiTestsOn: boolean;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const fb = hi ? '' : 'font-body';
  const fd = hi ? '' : 'font-display';
  const all: { value: Tab; label: string; shown: boolean }[] = [
    { value: 'mine', label: L('मेरे टेस्ट', 'My tests'), shown: studentMenuShows(visibleKeys, 'my-quizzes') },
    { value: 'revise', label: L('रिवीज़न', 'Revision'), shown: studentMenuShows(visibleKeys, 'revision') },
    { value: 'papers', label: L('पुराने पेपर', 'Past papers'), shown: studentMenuShows(visibleKeys, 'pyq') },
    { value: 'tests', label: L('टेस्ट', 'Tests'), shown: showTests },
  ];
  const inMenu = all.filter((t) => t.shown);
  // With none in the menu, a saved link still has to open a page that works.
  const tabs = inMenu.length ? inMenu : all.filter((t) => t.value !== 'tests');
  const [tab, setTab] = useState<Tab>(tabs[0]!.value);
  const topicById = new Map(quizTopics.map((t) => [t.id, t]));

  return (
    <div className={`mx-auto max-w-3xl ${fb}`}>
      <h1 className={`mb-3 text-[27px] font-extrabold tracking-tight text-site-ink ${fd}`}>{L('अभ्यास', 'Practice')}</h1>
      <div className="mb-4">
        <SegmentedTabs<Tab>
          value={tab}
          onChange={setTab}
          options={tabs}
        />
      </div>

      {tab === 'mine' ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-site-body">{L('आपके बनाए टेस्ट, और टॉपिक पाठों से सहेजा गया अभ्यास।', 'Tests you made, and practice saved from your topic lessons.')}</p>
          {aiTestsOn ? (
            <Link href={`/${locale}/my-quizzes/make`} className="flex min-h-[56px] items-center justify-between gap-3 rounded-[18px] border-2 border-dashed border-site-saffron bg-site-cream px-4">
              <span className="text-sm font-bold text-site-saffron-deep">{L('AI से टेस्ट बनाएँ', 'Make a test with AI')}</span>
              <span className="shrink-0 text-sm font-bold text-site-saffron-deep">{L('शुरू करें', 'Start')}</span>
            </Link>
          ) : null}
          {quizzes.length === 0 ? (
            <p className={emptyCls}>{L('अभी तक कोई प्रैक्टिस टेस्ट नहीं।', 'No practice tests yet.')}</p>
          ) : (
            quizzes.map((q) => {
              const topic = q.customTopicId ? topicById.get(q.customTopicId) : null;
              const good = q.bestScore !== null && q.bestScore >= 60;
              return (
                <Link key={q.id} href={`/${locale}/my-quizzes/${q.id}`} className={rowCls}>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="block truncate text-sm font-bold text-site-ink">{q.title}</span>
                      {q.madeByAi ? <span className="shrink-0 rounded-full bg-site-sky-ink/10 px-1.5 py-0.5 text-[9px] font-black text-site-sky-ink">AI</span> : null}
                    </span>
                    <span className="block truncate text-xs text-site-body">
                      {topic ? `${topic.name} · ` : ''}{q.questionCount} {L('सवाल', 'questions')}
                    </span>
                  </span>
                  {q.bestScore !== null ? (
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold ${good ? 'bg-site-mint text-site-mint-ink' : 'bg-site-cream text-site-saffron-deep'}`}>
                      {Math.round(q.bestScore)}%
                    </span>
                  ) : null}
                </Link>
              );
            })
          )}
          <Link href={`/${locale}/my-quizzes`} className={dashedCls}>
            {L('अपने नोट्स से एक प्रैक्टिस टेस्ट बनाएँ', 'Make a practice test from your notes')}
          </Link>
        </div>
      ) : null}

      {tab === 'revise' ? (
        <div className="flex flex-col gap-3">
          {dueRetests.length ? (
            <SiteCard className="bg-site-cream">
              <strong className="block text-sm font-bold text-site-saffron-deep">
                {L(`आज ${dueRetests.length} पुनः-परीक्षण देय हैं`, `${dueRetests.length} re-test${dueRetests.length === 1 ? '' : 's'} due today`)}
              </strong>
              <p className="mt-1 text-xs text-site-body">
                {L('गलत जवाब के 3 और 10 दिन बाद एक छोटा पुनः-परीक्षण शेड्यूल होता है, ताकि वह भूले नहीं।', 'A wrong answer schedules a short re-test 3 and 10 days later, so it sticks.')}
              </p>
            </SiteCard>
          ) : null}
          {dueRetests.map((r) => (
            <div key={r.retestId} className={rowCls}>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-site-ink">
                  {r.conceptNames.map((c) => (hi ? c.nameHi : c.nameEn)).join(', ') || L('सामान्य समीक्षा', 'General review')}
                </span>
                <span className="block text-xs text-site-body">{L('आज पुनः-परीक्षण देय', 'Re-test due today')}</span>
              </span>
              {r.topic ? (
                <Link href={topicHref(locale, r.topic)} className="shrink-0 text-sm font-bold text-site-sky-ink">{L('शुरू करें', 'Start')}</Link>
              ) : tutorPaused ? null : (
                <Link href={`/${locale}/tutor?ask=retest`} className="shrink-0 text-sm font-bold text-site-sky-ink">{L('पूछें', 'Ask')}</Link>
              )}
            </div>
          ))}
          {dueRetests.length === 0 ? <p className={emptyCls}>{L('अभी कोई पुनः-परीक्षण देय नहीं।', 'No re-tests due right now.')}</p> : null}
          <Link href={`/${locale}/revision`} className={dashedCls}>
            {weakCount > 0
              ? L(`${weakCount} कमज़ोर विषय और सेव किए पाठ देखें`, `See ${weakCount} weak topic${weakCount === 1 ? '' : 's'} and saved lessons`)
              : L('सेव किए पाठ देखें', 'See saved lessons')}
          </Link>
        </div>
      ) : null}

      {tab === 'papers' ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-site-body">{L('असली पिछले वर्ष के पेपर। अपना PDF अपलोड करके भी अभ्यास करें।', 'Real past papers. Upload your own PDF to practise on it too.')}</p>
          {pyqPapers.map((p) => (
            <Link key={p.id} href={`/${locale}/pyq`} className={rowCls}>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-site-ink">{hi ? p.titleHi : p.titleEn}</span>
                <span className="block truncate text-xs text-site-body">{hi ? p.examNameHi : p.examNameEn} · {p.year}</span>
              </span>
              <span className="shrink-0 text-sm font-bold text-site-sky-ink">{L('खोलें', 'Open')}</span>
            </Link>
          ))}
          {myPapers.map((p) => (
            <Link key={p.id} href={`/${locale}/my-papers`} className={rowCls}>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-site-ink">{p.title}</span>
                <span className="block truncate text-xs text-site-body">{p.questionCount ? `${p.questionCount} ${L('सवाल', 'questions')}` : L('आपका अपलोड किया पेपर', 'Your uploaded paper')}</span>
              </span>
              <span className="shrink-0 text-sm font-bold text-site-sky-ink">{L('खोलें', 'Open')}</span>
            </Link>
          ))}
          {!pyqPapers.length && !myPapers.length ? <p className={emptyCls}>{L('अभी कोई पेपर नहीं।', 'No papers yet.')}</p> : null}
          <Link href={`/${locale}/my-papers`} className={dashedCls}>
            {L('पेपर PDF अपलोड करें', 'Upload a paper PDF')}
          </Link>
        </div>
      ) : null}

      {tab === 'tests' && showTests ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-site-body">{L('आपके संस्थान के टेस्ट।', "Your institute's tests.")}</p>
          {tests.length === 0 ? (
            <p className={emptyCls}>{L('अभी कोई टेस्ट नहीं।', 'No tests yet.')}</p>
          ) : (
            tests.map((t) => (
              <Link key={t.testVersionId} href={`/${locale}/tests`} className={rowCls}>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-site-ink">{hi ? t.titleHi : t.titleEn}</span>
                  <span className="block truncate text-xs text-site-body">{t.questionCount} {L('सवाल', 'questions')} · {t.durationMinutes} {L('मिनट', 'min')}</span>
                </span>
                <span className="shrink-0 text-sm font-bold text-site-sky-ink">
                  {t.completedAttemptId ? L('परिणाम', 'Results') : t.accessible ? L('शुरू करें', 'Start') : L('अनलॉक करें', 'Unlock')}
                </span>
              </Link>
            ))
          )}
          <Link href={`/${locale}/tests`} className={dashedCls}>
            {L('सभी टेस्ट देखें', 'See all tests')}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
