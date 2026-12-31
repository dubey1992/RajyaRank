'use client';
import { useState } from 'react';
import { SegmentedTabs } from '@rajyarank/ui';
import { studentMenuShows } from '@rajyarank/contracts';
import type { CustomTopicView, MyTopicView, StudentCourseSummary, StudyGoals, StudyPlanAccessStatus, StudyPlanDay } from '@rajyarank/contracts';
import { LearnSubjectsTab } from './LearnSubjectsTab';
import { StudyPlanWeekView } from './StudyPlanWeekView';
import { CoursesSummary } from './CoursesSummary';
import type { LearnUpdatesData } from './LearnUpdates';

type Tab = 'subjects' | 'plan' | 'courses';

/** RV-04's phone "Learn" page: the same 3 sub-tabs as the Subjects board
 *  (My subjects / Study plan / Courses), each a condensed summary that
 *  links out to its own full page for deeper editing — wider screens keep
 *  those full pages as separate side-menu links instead of this tab strip. */
export function LearnTabs({
  locale,
  topics,
  updates,
  planDays,
  planGoals,
  planCustomTopics,
  planAccessStatus,
  mySubjects,
  sessions,
  courses,
  liveCount,
  savedCount,
  visibleKeys,
}: {
  locale: 'hi' | 'en';
  topics: MyTopicView[];
  updates: LearnUpdatesData;
  planDays: StudyPlanDay[];
  planGoals: StudyGoals | null;
  planCustomTopics: CustomTopicView[];
  planAccessStatus: StudyPlanAccessStatus | null;
  mySubjects: boolean;
  sessions: boolean;
  courses: StudentCourseSummary[];
  liveCount: number;
  savedCount: number;
  /** RV-09: this student's menu items; undefined shows every tab. */
  visibleKeys?: readonly string[];
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const shows = (key: Parameters<typeof studentMenuShows>[1]) => studentMenuShows(visibleKeys, key);
  const all: { value: Tab; label: string; shown: boolean }[] = [
    { value: 'subjects', label: L('मेरे विषय', 'My subjects'), shown: shows('my-subjects') },
    { value: 'plan', label: L('स्टडी प्लान', 'Study plan'), shown: shows('study-plan') },
    // Live classes are listed under Courses here, so either one keeps the tab.
    { value: 'courses', label: L('कोर्स', 'Courses'), shown: shows('my-courses') || shows('live-classes') },
  ];
  const inMenu = all.filter((t) => t.shown);
  const tabs = inMenu.length ? inMenu : all;
  const [tab, setTab] = useState<Tab>(tabs[0]!.value);

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className={`mb-3 text-[27px] font-extrabold tracking-tight text-site-ink ${hi ? '' : 'font-display'}`}>{L('पढ़ाई', 'Learn')}</h1>
      <div className="mb-4">
        <SegmentedTabs<Tab>
          value={tab}
          onChange={setTab}
          options={tabs}
        />
      </div>
      {tab === 'subjects' ? <LearnSubjectsTab locale={locale} topics={topics} updates={updates} /> : null}
      {tab === 'plan' ? (
        <StudyPlanWeekView
          initial={planDays}
          initialGoals={planGoals}
          initialTopics={planCustomTopics}
          initialAccessStatus={planAccessStatus}
          mySubjects={mySubjects}
          sessions={sessions}
          locale={locale}
        />
      ) : null}
      {tab === 'courses' ? <CoursesSummary locale={locale} courses={courses} liveCount={liveCount} savedCount={savedCount} /> : null}
    </div>
  );
}
