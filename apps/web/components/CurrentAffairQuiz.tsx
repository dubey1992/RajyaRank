'use client';
import { useState } from 'react';
import type { CurrentAffairQuizQuestion } from '@rajyarank/contracts';

/** AU-08's 5-question quiz on a single current-affairs item — shown once an
 *  AI-drafted item is published (a hand-written one has no quiz, and this
 *  simply isn't rendered). Pick-an-option-then-reveal, same shape as a topic
 *  session's own practice step; nothing is saved server-side — there is
 *  nothing here worth tracking across visits beyond the page itself. */
export function CurrentAffairQuiz({ quiz, locale }: { quiz: CurrentAffairQuizQuestion[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const answered = Object.keys(picked).length;
  const correct = quiz.filter((q, i) => picked[i] === q.correctIndex).length;

  return (
    <section className="mt-8 rounded-2xl border border-site-rule bg-site-mist p-4 sm:p-5">
      <h2 className="font-display text-lg font-extrabold text-site-ink">{L('आज की क्विज़', "Today's quiz")}</h2>
      <p className="mt-0.5 text-xs text-site-body">
        {answered === quiz.length
          ? L(`आपने ${quiz.length} में से ${correct} सही किए`, `You got ${correct} of ${quiz.length} right`)
          : L('ऊपर दिए गए लेख पर आधारित', 'Based on the article above')}
      </p>
      <ol className="mt-3 space-y-5">
        {quiz.map((q, i) => {
          const chosen = picked[i];
          const revealed = chosen !== undefined;
          return (
            <li key={i}>
              <p className="text-sm font-bold text-site-ink">
                {i + 1}. {hi ? q.questionHi : q.questionEn}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {q.options.map((o, oi) => {
                  const isRight = oi === q.correctIndex;
                  const isChosen = chosen === oi;
                  const cls = !revealed
                    ? 'border-site-rule bg-white text-site-ink hover:border-site-saffron'
                    : isRight
                      ? 'border-site-mint-ink bg-site-mint text-site-mint-ink'
                      : isChosen
                        ? 'border-site-error bg-white text-site-error'
                        : 'border-site-rule bg-white text-site-body opacity-60';
                  return (
                    <button
                      key={oi}
                      type="button"
                      disabled={revealed}
                      onClick={() => setPicked((p) => ({ ...p, [i]: oi }))}
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-left text-sm font-bold ${cls}`}
                    >
                      {String.fromCharCode(65 + oi)}. {hi ? o.hi : o.en}
                    </button>
                  );
                })}
              </div>
              {revealed ? <p className="mt-2 text-xs text-site-body">{hi ? q.explanationHi : q.explanationEn}</p> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
