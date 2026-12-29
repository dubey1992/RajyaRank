import { ProgressBar } from '@rajyarank/ui';
import type { Subject } from './MySubjects';

/** The Learn board's per-subject card: name, "X of Y topics", a mint
 *  progress bar, and the next unfinished topic — shared by the full
 *  /my-subjects page (as each subject section's header) and the compact
 *  phone /learn tab (as the whole card). */
export function SubjectSummaryCard({ s, locale }: { s: Subject; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const pct = s.total > 0 ? Math.round((s.done / s.total) * 100) : 0;
  return (
    <div className={hi ? 'flex flex-col gap-2.5' : 'flex flex-col gap-2.5 font-body'}>
      <span className="flex items-baseline justify-between gap-3">
        <span className={`min-w-0 break-words text-[18px] font-bold text-site-ink ${hi ? '' : 'font-display'}`}>{s.name ?? L('बिना विषय के', 'No subject yet')}</span>
        <span className="shrink-0 text-[13px] text-site-body">{L(`${s.total} में से ${s.done} टॉपिक`, `${s.done} of ${s.total} topics`)}</span>
      </span>
      <ProgressBar value={pct} tone="mint" label={L('प्रगति', 'Progress')} />
      <span className="text-[14px] text-site-body">
        {s.next ? L(`अगला: ${s.next.name}`, `Next: ${s.next.name}`) : L('सभी टॉपिक पूरे — बधाई हो!', 'Every topic done — nice work!')}
      </span>
    </div>
  );
}
