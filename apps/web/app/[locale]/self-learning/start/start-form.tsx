'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Alert, Button } from '@rajyarank/ui';
import type {
  PlacementQuestionView,
  PlacementStartResponse,
  SelfLearningExamOption,
  SelfLearningGoalsView,
} from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Breadcrumbs } from '@/components/Breadcrumbs';

type Step = 'goal' | 'setup' | 'consent' | 'placement';
type Goal = 'school' | 'exam' | 'parent';

const STEP_INDEX: Record<Step, number> = { goal: 1, setup: 2, consent: 3, placement: 4 };
const TOTAL_STEPS = 4;

// Matches the product prototype's "App 1: Start" screen exactly. Nur/LKG/UKG
// never resolve to a real classLevel today (no content), so they always
// render as the disabled "coming soon" chip below — no special-casing needed.
const CLASS_LABELS = ['Nur', 'LKG', 'UKG', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];

const selectCls = 'mb-4 w-full rounded-md border border-line bg-white px-3 py-3 outline-none focus:border-orange-500';

export default function SelfLearningStartForm() {
  const params = useParams<{ locale: string }>();
  const router = useRouter();
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);

  const [step, setStep] = useState<Step>('goal');
  const [goal, setGoal] = useState<Goal>('school');
  const [examOptions, setExamOptions] = useState<SelfLearningExamOption[]>([]);
  const [targetExamId, setTargetExamId] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Parent consent (minor accounts only — see onboard()'s isMinor gate).
  const [parentPhone, setParentPhone] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');

  // Placement battery.
  const [placementAttemptId, setPlacementAttemptId] = useState('');
  const [questions, setQuestions] = useState<PlacementQuestionView[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [questionIndex, setQuestionIndex] = useState(0);
  const [confirmLeaveTest, setConfirmLeaveTest] = useState(false);

  useEffect(() => {
    void apiFetch<SelfLearningExamOption[]>('/self-learning/exam-options').then(setExamOptions).catch(() => undefined);
    void apiFetch<SelfLearningGoalsView>('/self-learning/goals').then((goals) => {
      if (goals.targetExamId) setTargetExamId(goals.targetExamId);
      if (goals.dateOfBirth) setDateOfBirth(goals.dateOfBirth);
    }).catch(() => undefined);
  }, []);

  const stepLabel = (s: Step) => ({
    goal: L('शुरू करें', 'Get started'),
    setup: L('कक्षा चुनें', 'Choose class'),
    consent: L('माता-पिता की पुष्टि', 'Parent consent'),
    placement: L('प्लेसमेंट टेस्ट', 'Placement test'),
  })[s];

  function goBack() {
    if (step === 'goal') {
      router.push(`/${locale}/dashboard`);
    } else if (step === 'setup') {
      setStep('goal');
    } else if (step === 'consent') {
      setStep('setup');
    } else if (step === 'placement') {
      setConfirmLeaveTest(true);
    }
  }

  function header() {
    return (
      <>
        <Breadcrumbs
          items={[
            { label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` },
            { label: L('सेल्फ़-लर्निंग', 'Self-learning'), href: `/${locale}/self-learning/start` },
            { label: stepLabel(step) },
          ]}
        />
        <div className="mb-3 flex items-center justify-between">
          <button type="button" onClick={goBack} className="text-xs font-bold text-muted">
            {L('← वापस', '← Back')}
          </button>
          <span className="text-xs font-bold text-muted">{L(`चरण ${STEP_INDEX[step]} / ${TOTAL_STEPS}`, `Step ${STEP_INDEX[step]} of ${TOTAL_STEPS}`)}</span>
        </div>
        {confirmLeaveTest ? (
          <div className="mb-4 flex flex-col gap-2 rounded-md border border-orange-300 bg-orange-50 p-3">
            <p className="text-sm font-semibold text-navy-950">{L('टेस्ट छोड़ें? अब तक के आपके उत्तर सुरक्षित हैं।', 'Leave the test? Your answers so far are saved.')}</p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setConfirmLeaveTest(false)}>{L('रुकें', 'Stay')}</Button>
              <Button type="button" className="flex-1" onClick={() => { setConfirmLeaveTest(false); setStep('setup'); }}>{L('छोड़ें', 'Leave')}</Button>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  async function beginPlacement() {
    try {
      const res = await apiFetch<PlacementStartResponse>('/self-learning/placement/start', { method: 'POST' });
      setPlacementAttemptId(res.placementAttemptId);
      setQuestions(res.questions);
      setAnswers({});
      setQuestionIndex(0);
      setStep('placement');
    } catch (e) {
      const err = e as ApiError;
      // The one conflict a minor can hit here: no verified parent consent yet.
      if (err.code === 'CONFLICT' && /parent/i.test(err.message)) {
        setStep('consent');
      } else {
        setError(err.message);
      }
    }
  }

  async function submitSetup() {
    setError(null);
    if (!targetExamId || !dateOfBirth) {
      setError(L('कक्षा और जन्मतिथि दोनों भरें।', 'Select a class and enter a date of birth.'));
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/self-learning/onboard', { method: 'POST', body: JSON.stringify({ dateOfBirth, targetExamId, locale }) });
      await beginPlacement();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function requestConsentOtp() {
    setError(null);
    setBusy(true);
    try {
      await apiFetch('/student/parent-consent/request', { method: 'POST', body: JSON.stringify({ parentPhone, parentEmail: parentEmail.trim() || undefined }) });
      setOtpSent(true);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyConsentOtp() {
    setError(null);
    setBusy(true);
    try {
      await apiFetch('/student/parent-consent/verify', { method: 'POST', body: JSON.stringify({ code: otpCode }) });
      await beginPlacement();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function finishPlacement() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/self-learning/placement/${placementAttemptId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers: Object.entries(answers).map(([questionVersionId, response]) => ({ questionVersionId, response: [response] })) }),
      });
      // Hard navigation — same Router Cache staleness reason as onboarding's
      // own goToDashboard(): the path page's server fetch must see the
      // just-submitted result, not a cached pre-placement response.
      window.location.href = `/${locale}/self-learning/path`;
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  }

  if (step === 'goal') {
    const cards: { id: Goal; titleHi: string; titleEn: string; subHi: string; subEn: string }[] = [
      { id: 'school', titleHi: 'स्कूल विषय', titleEn: 'School subjects', subHi: 'नर्सरी से कक्षा 12 तक', subEn: 'Nursery to Class 12' },
      { id: 'exam', titleHi: 'सरकारी नौकरी परीक्षा', titleEn: 'Government job exams', subHi: 'कोर्स, मॉक टेस्ट और नौकरी अलर्ट', subEn: 'Courses, mocks and job alerts' },
      { id: 'parent', titleHi: 'मैं एक अभिभावक हूँ', titleEn: "I'm a parent", subHi: 'अपने बच्चे के लिए सीखना शुरू करें', subEn: 'Set up learning for my child' },
    ];
    return (
      <div className="mx-auto max-w-md py-2">
        {header()}
        <h1 className="mb-1 text-2xl font-black text-navy-950">{L('आप यहाँ किसलिए आए हैं?', "What brings you here?")}</h1>
        <p className="mb-6 text-sm text-muted">{L('अपना उद्देश्य चुनें ताकि हम सही अनुभव दिखा सकें।', "Pick what fits best so we can set things up right.")}</p>

        <div className="flex flex-col gap-3">
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                if (c.id === 'exam') {
                  router.push(`/${locale}/onboarding`);
                  return;
                }
                setGoal(c.id);
                setStep('setup');
              }}
              className={`w-full rounded-lg border-2 px-4 py-4 text-left ${
                goal === c.id ? 'border-orange-500 bg-orange-50' : 'border-line bg-white'
              }`}
            >
              <span className="block font-extrabold text-navy-950">{L(c.titleHi, c.titleEn)}</span>
              <span className="block text-sm text-muted">{L(c.subHi, c.subEn)}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (step === 'setup') {
    return (
      <div className="mx-auto max-w-md py-2">
        {header()}
        <h1 className="mb-1 text-2xl font-black text-navy-950">{L('आप क्या सीखना चाहते हैं?', 'What do you want to learn?')}</h1>
        <p className="mb-6 text-sm text-muted">{L('अपनी कक्षा चुनें — हम एक छोटा प्लेसमेंट टेस्ट लेंगे ताकि सही जगह से शुरुआत हो सके।', "Pick your class — we'll run a short placement test to find the right starting point.")}</p>

        {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}

        {!examOptions.some((o) => o.ready) ? (
          <div className="mb-4 rounded-md border border-line bg-surface-soft p-3 text-sm text-muted">
            {L(
              'अभी कोई कक्षा पढ़ाई के लिए तैयार नहीं है — टीम जल्द ही जोड़ेगी। तब तक ',
              'No class is ready to start yet — the team is adding content soon. In the meantime, ',
            )}
            <a href={`/${locale}/courses`} className="font-bold text-orange-600 hover:underline">
              {L('हमारे कोर्स देखें', 'browse our courses')}
            </a>
            .
          </div>
        ) : null}

        <form noValidate onSubmit={(e) => { e.preventDefault(); void submitSetup(); }}>
          <span className="mb-2 block text-sm font-extrabold text-ink">{L('कक्षा', 'Class')}</span>
          <div className="mb-4 flex gap-2 overflow-x-auto pb-2">
            {CLASS_LABELS.map((label) => {
              const classLevel = /^\d+$/.test(label) ? Number(label) : null;
              const option = classLevel != null ? examOptions.find((o) => o.classLevel === classLevel && o.ready) : undefined;
              const selected = Boolean(option) && targetExamId === option?.examId;
              return (
                <button
                  key={label}
                  type="button"
                  disabled={!option}
                  onClick={() => option && setTargetExamId(option.examId)}
                  className={`flex shrink-0 flex-col items-center rounded-md border px-3 py-2 text-sm font-bold ${
                    selected
                      ? 'border-orange-500 bg-orange-50 text-orange-700'
                      : option
                        ? 'border-line bg-white text-navy-900'
                        : 'border-line bg-white text-muted opacity-60'
                  }`}
                >
                  {label}
                  {!option ? <span className="text-[10px] font-semibold uppercase">{L('जल्द', 'soon')}</span> : null}
                </button>
              );
            })}
          </div>

          <span className="mb-2 block text-sm font-extrabold text-ink">{L('विषय और भाषा', 'Subject and language')}</span>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-navy-900 px-3 py-2 text-sm font-bold text-white">{L('गणित', 'Maths')}</span>
            <span className="flex flex-col items-center rounded-md border border-line bg-white px-3 py-2 text-sm font-bold text-muted opacity-60">
              {L('विज्ञान', 'Science')}
              <span className="text-[10px] font-semibold uppercase">{L('जल्द', 'soon')}</span>
            </span>
            <LanguageSwitch locale={locale} />
          </div>

          <label className="block">
            <span className="mb-1 block text-sm font-extrabold text-ink">
              {goal === 'parent' ? L('बच्चे की जन्मतिथि', "Child's date of birth") : L('जन्मतिथि', 'Date of birth')}
            </span>
            <input
              type="date"
              className={selectCls}
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              max={new Date().toISOString().slice(0, 10)}
              required
            />
          </label>
          {goal !== 'parent' ? (
            <p className="-mt-2 mb-4 text-xs text-muted">
              {L('18 वर्ष से कम? सीखना शुरू होने से पहले माता-पिता फ़ोन OTP से पुष्टि करेंगे।', 'Under 18? A parent confirms by phone OTP before learning starts.')}
            </p>
          ) : null}

          <Button type="submit" loading={busy} className="w-full" disabled={!targetExamId || !dateOfBirth}>
            {L('15 मिनट का प्लेसमेंट टेस्ट शुरू करें', 'Start 15-minute placement test')}
          </Button>
        </form>
      </div>
    );
  }

  if (step === 'consent') {
    return (
      <div className="mx-auto max-w-md py-2">
        {header()}
        <h1 className="mb-1 text-2xl font-black text-navy-950">{L('माता-पिता की पुष्टि', 'Parent confirmation')}</h1>
        <p className="mb-6 text-sm text-muted">
          {L('सीखना शुरू करने से पहले, माता-पिता के फ़ोन नंबर पर भेजा गया कोड दर्ज करें।', "Before learning starts, a parent needs to confirm with a code sent to their phone.")}
        </p>
        {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}

        {!otpSent ? (
          <form noValidate onSubmit={(e) => { e.preventDefault(); void requestConsentOtp(); }}>
            <label className="block">
              <span className="mb-1 block text-sm font-extrabold text-ink">{L('माता-पिता का मोबाइल नंबर', "Parent's mobile number")}</span>
              <input
                className={selectCls}
                value={parentPhone}
                onChange={(e) => setParentPhone(e.target.value)}
                placeholder="98XXXXXXXX"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-extrabold text-ink">{L('माता-पिता का ईमेल (वैकल्पिक)', "Parent's email (optional)")}</span>
              <input
                type="email"
                className={selectCls}
                value={parentEmail}
                onChange={(e) => setParentEmail(e.target.value)}
                placeholder="parent@example.com"
              />
            </label>
            <p className="-mt-2 mb-4 text-xs text-muted">{L('साप्ताहिक प्रगति सारांश भेजने के लिए उपयोग होता है।', "Used to send a weekly progress summary.")}</p>
            <Button type="submit" loading={busy} className="w-full" disabled={parentPhone.length < 10}>
              {L('कोड भेजें', 'Send code')}
            </Button>
          </form>
        ) : (
          <form noValidate onSubmit={(e) => { e.preventDefault(); void verifyConsentOtp(); }}>
            <label className="block">
              <span className="mb-1 block text-sm font-extrabold text-ink">{L('OTP कोड', 'OTP code')}</span>
              <input className={selectCls} value={otpCode} onChange={(e) => setOtpCode(e.target.value)} required />
            </label>
            <Button type="submit" loading={busy} className="w-full" disabled={otpCode.length < 4}>
              {L('पुष्टि करें', 'Confirm')}
            </Button>
          </form>
        )}
      </div>
    );
  }

  // step === 'placement'
  const current = questions[questionIndex];
  const isLast = questionIndex === questions.length - 1;
  const answered = current ? Boolean(answers[current.questionVersionId]) : false;
  const options = (current?.options as { key: string; hi: string; en: string }[] | undefined) ?? [];

  return (
    <div className="mx-auto max-w-md py-2">
      {header()}
      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-orange-600">
        {L(`प्रश्न ${questionIndex + 1} / ${questions.length}`, `Question ${questionIndex + 1} of ${questions.length}`)}
      </p>
      {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}
      {current ? (
        <>
          <h1 className="mb-5 text-xl font-bold text-navy-950">{hi ? current.textHi : current.textEn}</h1>
          <div className="mb-6 flex flex-col gap-2">
            {options.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setAnswers((a) => ({ ...a, [current.questionVersionId]: opt.key }))}
                className={`w-full rounded-md border px-4 py-3 text-left font-semibold ${
                  answers[current.questionVersionId] === opt.key ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-line bg-white text-navy-900'
                }`}
              >
                {hi ? opt.hi : opt.en}
              </button>
            ))}
          </div>
          <Button
            type="button"
            loading={busy}
            className="w-full"
            disabled={!answered}
            onClick={() => (isLast ? void finishPlacement() : setQuestionIndex((i) => i + 1))}
          >
            {isLast ? L('पूरा करें', 'Finish') : L('अगला', 'Next')}
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted">{L('कोई प्रश्न उपलब्ध नहीं है।', 'No questions available.')}</p>
      )}
    </div>
  );
}
