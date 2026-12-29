import Link from 'next/link';
import type { MyTopicView } from '@rajyarank/contracts';
import { groupTopics } from './MySubjects';
import { SubjectSummaryCard } from './SubjectSummaryCard';
import { LearnUpdates, type LearnUpdatesData } from './LearnUpdates';

/** The phone /learn tab's "My subjects" view: a summary card per subject
 *  (RV-04's board — no edit controls here, those stay on the full
 *  /my-subjects page), the same dashed add CTA, and the Updates list. */
export function LearnSubjectsTab({ locale, topics, updates }: { locale: 'hi' | 'en'; topics: MyTopicView[]; updates: LearnUpdatesData }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const subjects = groupTopics(topics);

  return (
    <div className="flex flex-col gap-3">
      {subjects.length === 0 ? (
        <p className={`rounded-[20px] border border-dashed border-site-rule p-6 text-center text-sm text-site-body ${hi ? '' : 'font-body'}`}>
          {L('अभी कोई टॉपिक नहीं है।', 'No topics yet.')}
        </p>
      ) : (
        subjects.map((s) => (
          <Link key={s.key} href={`/${locale}/my-subjects`} className="block rounded-[20px] border border-site-rule bg-white p-4 hover:bg-site-mist">
            <SubjectSummaryCard s={s} locale={locale} />
          </Link>
        ))
      )}
      <Link
        href={`/${locale}/my-subjects?add=type`}
        className={`flex min-h-[52px] items-center justify-center rounded-2xl border-2 border-dashed border-site-field px-3 text-center text-[15px] font-bold text-site-ink hover:border-site-saffron ${hi ? '' : 'font-body'}`}
      >
        {L('विषय या टॉपिक जोड़ें, या सिलेबस की फ़ोटो भेजें', 'Add a subject or topic, or send a photo of your syllabus')}
      </Link>
      <LearnUpdates locale={locale} data={updates} />
    </div>
  );
}
