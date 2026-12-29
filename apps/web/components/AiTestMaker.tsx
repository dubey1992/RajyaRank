'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@rajyarank/ui';
import { AI_TEST_SIZES, type AiTestLimitsView, type AiTestScope, type CustomTopicView, type PersonalQuizView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

const selectCls = 'mb-3 w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-500';

const SCOPE_LABELS: Record<AiTestScope, { hi: string; en: string }> = {
  topic: { hi: 'एक टॉपिक', en: 'One topic' },
  chapter: { hi: 'एक चैप्टर', en: 'A chapter' },
  subject: { hi: 'एक विषय', en: 'A subject' },
  syllabus: { hi: 'पूरा सिलेबस', en: 'Whole syllabus' },
};

export function AiTestMaker({ locale, topics, initialLimits }: { locale: 'hi' | 'en'; topics: CustomTopicView[]; initialLimits: AiTestLimitsView }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();

  const subjects = [...new Set(topics.map((t) => t.subject).filter((s): s is string => !!s))];
  const chapters = [...new Set(topics.map((t) => t.moduleName).filter((m): m is string => !!m))];

  const [scope, setScope] = useState<AiTestScope>('syllabus');
  const [customTopicId, setCustomTopicId] = useState(topics[0]?.id ?? '');
  const [moduleName, setModuleName] = useState(chapters[0] ?? '');
  const [subject, setSubject] = useState(subjects[0] ?? '');
  const [size, setSize] = useState<(typeof AI_TEST_SIZES)[number]>(10);
  const [limits] = useState(initialLimits);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!topics.length) {
    return (
      <div className="rounded-xl border border-line bg-white p-6 text-center">
        <p className="text-sm font-bold text-ink">{L('अभी तक कोई टॉपिक नहीं जोड़ा गया', 'No topics added yet')}</p>
        <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-muted">{L('टेस्ट बनाने के लिए पहले "मेरे विषय" में कम से कम एक टॉपिक जोड़ें।', 'Add at least one topic in My subjects before making a test.')}</p>
        <Link href={`/${locale}/my-subjects`} className="mt-3 inline-block rounded-md bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600">{L('मेरे विषय खोलें', 'Open My subjects')}</Link>
      </div>
    );
  }

  const outOfTests = limits.dailyCap !== null && limits.usedToday >= limits.dailyCap;
  const sizes = AI_TEST_SIZES.filter((n) => n <= limits.maxQuestions);

  async function makeTest() {
    setError(null);
    if (scope === 'topic' && !customTopicId) return setError(L('एक टॉपिक चुनें।', 'Pick a topic.'));
    if (scope === 'chapter' && !moduleName) return setError(L('एक चैप्टर चुनें।', 'Pick a chapter.'));
    if (scope === 'subject' && !subject) return setError(L('एक विषय चुनें।', 'Pick a subject.'));
    setBusy(true);
    try {
      const created = await apiFetch<PersonalQuizView>('/student/ai-tests', {
        method: 'POST',
        body: JSON.stringify({
          scope,
          size,
          locale,
          ...(scope === 'topic' ? { customTopicId } : {}),
          ...(scope === 'chapter' ? { moduleName } : {}),
          ...(scope === 'subject' ? { subject } : {}),
        }),
      });
      router.push(`/${locale}/my-quizzes/${created.id}`);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <p className="text-xs font-bold text-muted">
        {limits.dailyCap === null
          ? L('आज के टेस्ट: असीमित', 'Today’s tests: unlimited')
          : L(`आज ${Math.max(0, limits.dailyCap - limits.usedToday)} में से ${limits.dailyCap} टेस्ट बचे हैं`, `${Math.max(0, limits.dailyCap - limits.usedToday)} of ${limits.dailyCap} tests left today`)}
      </p>

      <div className="rounded-[15px] border border-line bg-white p-4">
        <h2 className="mb-2 text-sm font-black text-navy-950">{L('क्या टेस्ट करना है?', 'What do you want to test?')}</h2>
        <div className="mb-1 grid gap-1.5">
          {(['syllabus', 'subject', 'chapter', 'topic'] as const).map((s) => (
            <label key={s} className="flex items-center gap-2 text-[13px] font-bold text-ink">
              <input type="radio" name="scope" checked={scope === s} onChange={() => setScope(s)} />
              {hi ? SCOPE_LABELS[s].hi : SCOPE_LABELS[s].en}
            </label>
          ))}
        </div>
        {scope === 'subject' ? (
          subjects.length ? (
            <select className={selectCls} value={subject} onChange={(e) => setSubject(e.target.value)}>
              {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          ) : (
            <p className="mb-3 text-xs text-muted">{L('किसी टॉपिक में विषय का नाम नहीं है।', 'No topic has a subject name.')}</p>
          )
        ) : null}
        {scope === 'chapter' ? (
          chapters.length ? (
            <select className={selectCls} value={moduleName} onChange={(e) => setModuleName(e.target.value)}>
              {chapters.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          ) : (
            <p className="mb-3 text-xs text-muted">{L('किसी टॉपिक में चैप्टर का नाम नहीं है।', 'No topic has a chapter name.')}</p>
          )
        ) : null}
        {scope === 'topic' ? (
          <select className={selectCls} value={customTopicId} onChange={(e) => setCustomTopicId(e.target.value)}>
            {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        ) : null}
      </div>

      <div className="rounded-[15px] border border-line bg-white p-4">
        <h2 className="mb-2 text-sm font-black text-navy-950">{L('कितने सवाल?', 'How many questions?')}</h2>
        <div className="flex flex-wrap gap-2">
          {sizes.map((n) => (
            <button key={n} type="button" onClick={() => setSize(n)} className={`rounded-full border px-4 py-2 text-[13px] font-black ${size === n ? 'border-orange-500 bg-orange-500 text-white' : 'border-line bg-white text-ink'}`}>
              {n}
            </button>
          ))}
        </div>
        {limits.maxQuestions < 100 ? <p className="mt-2 text-[11px] text-muted">{L(`आपका प्लान एक टेस्ट में ज़्यादा से ज़्यादा ${limits.maxQuestions} सवाल देता है।`, `Your plan allows at most ${limits.maxQuestions} questions in one test.`)}</p> : null}
      </div>

      {outOfTests ? <p className="text-xs font-bold text-danger">{L('आज के AI टेस्ट पूरे हो गए। कल फिर कोशिश करें।', 'You’ve used today’s AI tests. Try again tomorrow.')}</p> : null}
      {error ? <p className="text-xs font-bold text-danger">{error}</p> : null}
      <Button type="button" loading={busy} disabled={outOfTests} onClick={() => void makeTest()}>{L('टेस्ट बनाएँ', 'Make test')}</Button>
    </div>
  );
}
