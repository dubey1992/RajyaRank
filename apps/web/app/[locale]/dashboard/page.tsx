import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import { studentMenuShows, studyLabel, type StudentMenuItemKey } from '@rajyarank/contracts';
import type { CustomTopicView, DashboardResponse, LiveClassView, PlanItemView, StudentTestListItem, StudyGoals, StudyPlanDay, WeakTopic } from '@rajyarank/contracts';
import { SiteCard, EmptyState, ProgressBar } from '@rajyarank/ui';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, isPaused } from '@/lib/student';
import { topicHref } from '@/lib/topic-session';
import { StudentShell } from '@/components/StudentShell';
import { ExamCountdown } from '@/components/ExamCountdown';

export const dynamic = 'force-dynamic';

function cx(...parts: Array<string | false | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

function initialsOf(name: string | null): string {
  if (!name) return 'S';
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || 'S';
}
const fmtHm = (min: number) => `${Math.floor(min / 60)}h ${min % 60}m`;

// One stroke-icon set (2px-ish stroke, 24 viewBox) used everywhere on this
// page instead of emoji.
const ICON_PATH = {
  liveClass: <><rect x="3" y="5" width="12" height="14" rx="2" /><path d="m21 8-6 4 6 4V8Z" /></>,
  retest: <><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /></>,
  lesson: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /></>,
  flag: <><path d="M5 21V4" /><path d="M5 4h12l-3 4 3 4H5" /></>,
  resume: <><circle cx="12" cy="12" r="9" /><path d="m10.5 9 4 3-4 3V9Z" /></>,
  check: <path d="m5 13 4 4L19 7" />,
  calendar: <><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4" /></>,
  building: <><path d="M4 21V6l8-3 8 3v15" /><path d="M9 21v-6h6v6M9 10h.01M15 10h.01M9 14h.01M15 14h.01" /></>,
} as const;

function Icon({ name, className }: { name: keyof typeof ICON_PATH; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className ?? 'h-5 w-5'} aria-hidden>
      {ICON_PATH[name]}
    </svg>
  );
}

function istHour(): number {
  const part = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).formatToParts(new Date()).find((p) => p.type === 'hour');
  return Number(part?.value ?? 12);
}
function greetingFor(hi: boolean): string {
  const hour = istHour();
  if (hour < 12) return hi ? 'सुप्रभात' : 'Good morning';
  if (hour < 17) return hi ? 'शुभ दोपहर' : 'Good afternoon';
  return hi ? 'शुभ संध्या' : 'Good evening';
}
function fmtTime(iso: string, hi: boolean): string {
  return new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
}
function fmtDate(iso: string, hi: boolean): string {
  return new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
}
function withinHours(iso: string, hours: number): boolean {
  const ms = new Date(iso).getTime() - Date.now();
  return ms >= 0 && ms <= hours * 3_600_000;
}

const MISTAKE_WHY: Record<string, { hi: string; en: string }> = {
  CONCEPT_GAP: { hi: 'पिछली बार इसमें कॉन्सेप्ट गैप मिला था', en: 'You had a concept gap here last time' },
  SLOW_CALCULATION: { hi: 'पिछली बार इसमें गणना धीमी रही थी', en: 'Your calculation was slow here last time' },
  GUESSING: { hi: 'पिछली बार इसका जवाब अंदाज़े से दिया गया था', en: 'You guessed this one last time' },
  MISREAD: { hi: 'पिछली बार यह प्रश्न ग़लत पढ़ा गया था', en: 'You misread this one last time' },
};

type NextStepContent = { icon: keyof typeof ICON_PATH; kicker: string; title: string; why: string | null; cta: string; href: string };

export default async function DashboardPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  // A real identity check first — /student/dashboard failing afterward is
  // never a reason to bounce an authenticated student to the login screen
  // (see the identical fix in learn/[lessonId]/page.tsx).
  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  const data = await apiFetchServer<DashboardResponse>('/student/dashboard', cookie);
  if (!data) notFound();
  if (!data.onboarded && !isPaused(me, 'simple_start')) redirect(`/${locale}/start`);
  // The goal-picker at self-learning/start is now the universal first stop
  // for new students — it forwards to /onboarding itself for the
  // "Government job exams" goal (see start-form.tsx).
  if (!data.onboarded) redirect(`/${locale}${isPaused(me, 'self_learning') ? '/onboarding' : '/self-learning/start'}`);

  const isInstituteStudent = !!me.orgId;
  // RV-09: a card or link shows only if its menu item does.
  const shows = (key: StudentMenuItemKey) => studentMenuShows(me.studentMenuVisibleKeys, key);

  const [weakTopics, studyWeek, liveClasses, goals, customTopics, instituteTests] = await Promise.all([
    apiFetchServer<WeakTopic[]>('/student/weak-topics', cookie).then((r) => r ?? []),
    apiFetchServer<StudyPlanDay[]>('/student/study-plan/week', cookie).then((r) => r ?? []),
    apiFetchServer<LiveClassView[]>('/student/live-classes/upcoming', cookie).then((r) => r ?? []),
    apiFetchServer<StudyGoals>('/student/profile/goals', cookie),
    apiFetchServer<CustomTopicView[]>('/student/study-plan/custom-topics', cookie).then((r) => r ?? []),
    isInstituteStudent ? apiFetchServer<StudentTestListItem[]>('/student/tests', cookie).then((r) => r ?? []) : Promise.resolve([] as StudentTestListItem[]),
  ]);

  const nextLiveClass = liveClasses[0] ?? null;
  const hasGoal = !!(goals?.targetExamId || goals?.customExamName || goals?.classLevel);
  const hasTopic = customTopics.length > 0;

  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const todayEntry = studyWeek.find((d) => d.date === todayStr) ?? null;
  const todayItems = shows('study-plan') ? (todayEntry?.items ?? []) : [];
  const doneToday = todayItems.filter((i) => i.status === 'DONE').length;

  function planItemHref(item: PlanItemView): string {
    if (item.lessonId) return `/${locale}/learn/${item.lessonId}`;
    if (item.customTopicId) return topicHref(locale, { customTopicId: item.customTopicId });
    if (item.topicId) return topicHref(locale, { topicId: item.topicId });
    if (item.testVersionId) return `/${locale}/tests/${item.testVersionId}`;
    return `/${locale}/study-plan`;
  }

  const retestToday = todayItems.find((i) => i.kind === 'MISTAKE_DRILL' && i.status === 'PENDING') ?? null;
  const nextPendingToday = todayItems.find((i) => i.status === 'PENDING') ?? null;
  const resumeLesson = data.continueWatching[0] ?? null;

  // Next-step rule, first that applies (RV-03).
  const liveClassSoon = isInstituteStudent && shows('live-classes') && nextLiveClass && (nextLiveClass.phase === 'LIVE_NOW' || withinHours(nextLiveClass.startsAt, 2)) ? nextLiveClass : null;
  let nextStep: NextStepContent | null = null;
  if (liveClassSoon) {
    nextStep = {
      icon: 'liveClass',
      kicker: L('लाइव क्लास', 'Live class'),
      title: hi ? liveClassSoon.titleHi : liveClassSoon.titleEn,
      why: liveClassSoon.phase === 'LIVE_NOW' ? L('अभी लाइव है', 'Live right now') : L(`आज ${fmtTime(liveClassSoon.startsAt, hi)} बजे शुरू`, `Starts at ${fmtTime(liveClassSoon.startsAt, hi)}`),
      cta: L('अभी जाएँ', 'Join now'),
      href: `/${locale}/live-classes`,
    };
  } else if (retestToday) {
    const why = retestToday.triggerMistakeType ? MISTAKE_WHY[retestToday.triggerMistakeType] : null;
    nextStep = {
      icon: 'retest',
      kicker: L('आज का रीटेस्ट', "Today's re-test"),
      title: hi ? retestToday.titleHi : retestToday.titleEn,
      why: why ? L(why.hi, why.en) : null,
      cta: L('अभी करें', 'Start now'),
      href: planItemHref(retestToday),
    };
  } else if (nextPendingToday) {
    nextStep = {
      icon: 'lesson',
      kicker: L('आज की योजना', "Today's plan"),
      title: hi ? nextPendingToday.titleHi : nextPendingToday.titleEn,
      why: null,
      cta: L('शुरू करें', 'Start'),
      href: planItemHref(nextPendingToday),
    };
  } else if (!hasGoal && shows('study-plan')) {
    nextStep = {
      icon: 'flag',
      kicker: L('शुरुआत करें', 'Getting started'),
      title: L('अपनी कक्षा या परीक्षा चुनें', 'Choose your class or exam'),
      why: null,
      cta: L('चुनें', 'Choose'),
      href: `/${locale}/study-plan`,
    };
  } else if (!hasTopic && shows('my-subjects')) {
    nextStep = {
      icon: 'flag',
      kicker: L('शुरुआत करें', 'Getting started'),
      title: L('एक विषय जोड़ें', 'Add a subject'),
      why: null,
      cta: L('जोड़ें', 'Add'),
      href: `/${locale}/my-subjects`,
    };
  } else if (resumeLesson) {
    nextStep = {
      icon: 'resume',
      kicker: L('पढ़ाई जारी रखें', 'Continue learning'),
      title: hi ? resumeLesson.titleHi : resumeLesson.titleEn,
      why: L(`${resumeLesson.percentComplete}% पूर्ण`, `${resumeLesson.percentComplete}% complete`),
      cta: L('जारी रखें', 'Resume'),
      href: `/${locale}/learn/${resumeLesson.lessonId}`,
    };
  }

  // "From <institute>" block — only when there's something real to show.
  const todayLiveClass = isInstituteStudent && shows('live-classes') ? (liveClasses.find((c) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(c.startsAt)) === todayStr) ?? null) : null;
  const instituteNextTest = isInstituteStudent && shows('tests')
    ? (instituteTests
        .filter((t) => t.fromInstitute && t.dueAt && t.accessible && !t.completedAttemptId && new Date(t.dueAt).getTime() > Date.now())
        .sort((a, b) => new Date(a.dueAt!).getTime() - new Date(b.dueAt!).getTime())[0] ?? null)
    : null;

  const name = data.greetingName ?? L('विद्यार्थी', 'Student');
  const initials = initialsOf(data.greetingName);
  const examName = data.targetExam ? (hi ? data.targetExam.nameHi : data.targetExam.nameEn) : goals?.customExamName;
  const study = studyLabel(goals, hi);
  const targetLabel = examName ?? study ?? L('लक्ष्य परीक्षा सेट करें', 'Set a target exam');
  const subtitle = todayItems.length > 0
    ? L(`${targetLabel} · आज ${todayItems.length} में से ${doneToday} पूरे`, `${targetLabel} · ${doneToday} of ${todayItems.length} done today`)
    : targetLabel;

  const goalPct = data.weeklyGoal.targetMinutes > 0 ? Math.min(100, Math.round((data.weeklyGoal.doneMinutes / data.weeklyGoal.targetMinutes) * 100)) : 0;

  return (
    <StudentShell locale={locale} name={name} initials={initials} target={targetLabel} hasActivePlan={data.hasActivePlan} activeEntitlementEndsAt={data.activeEntitlementEndsAt}>
      <div className="mb-6">
        <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{greetingFor(hi)}, {name}</h1>
        <p className="mt-1 text-sm text-site-body">{subtitle}</p>
      </div>

      {/* items-start: without it, grid's default stretch makes the shorter
       *  column match the taller one's height, leaving dead whitespace below
       *  the last card for a student with little to show yet (no institute,
       *  no goal, no topics). */}
      <div className="grid items-start gap-[18px] lg:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.75fr)]">
        {/* Main column */}
        <div className="grid gap-[18px]">
          {/* Your next step */}
          <SiteCard>
            <p className="text-xs font-extrabold uppercase tracking-wide text-site-saffron-deep">{L('आपका अगला कदम', 'Your next step')}</p>
            {nextStep ? (
              <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3.5">
                  <span className="grid h-11 w-11 flex-none place-items-center rounded-2xl bg-site-saffron-soft/30 text-site-saffron-deep">
                    <Icon name={nextStep.icon} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-extrabold text-site-ink sm:text-lg">{nextStep.title}</h2>
                    <p className="mt-0.5 text-xs text-site-body">{nextStep.kicker}{nextStep.why ? ` · ${nextStep.why}` : ''}</p>
                  </div>
                </div>
                <Link href={nextStep.href} className="inline-flex min-h-[48px] flex-none items-center justify-center rounded-2xl bg-site-saffron px-5 text-sm font-extrabold text-site-ink transition hover:-translate-y-0.5">
                  {nextStep.cta} →
                </Link>
              </div>
            ) : (
              <div className="mt-3">
                <EmptyState
                  message={shows('study-plan') ? L('आज के लिए कोई सुझाव नहीं — अपनी स्टडी प्लान देखें।', 'Nothing suggested right now — check your study plan.') : L('आज के लिए कोई सुझाव नहीं।', 'Nothing suggested right now.')}
                  action={shows('study-plan') ? <Link href={`/${locale}/study-plan`} className="text-sm font-extrabold text-site-sky-ink">{L('स्टडी प्लान देखें', 'View study plan')}</Link> : undefined}
                />
              </div>
            )}
          </SiteCard>

          {/* From <institute> */}
          {isInstituteStudent && (todayLiveClass || instituteNextTest) ? (
            <SiteCard>
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-site-ink">
                <Icon name="building" className="h-4 w-4" />
                {L(`${me.orgName ?? 'आपके संस्थान'} से`, `From ${me.orgName ?? 'your institute'}`)}
              </h2>
              <div className="mt-3 grid gap-2.5">
                {todayLiveClass ? (
                  <Link href={`/${locale}/live-classes`} className="flex min-h-[44px] items-center gap-3 rounded-2xl border border-site-rule px-3 py-2.5 transition hover:bg-site-mist">
                    <Icon name="liveClass" className="h-5 w-5 flex-none text-site-saffron-deep" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-site-ink">{hi ? todayLiveClass.titleHi : todayLiveClass.titleEn}</span>
                      <span className="block text-xs text-site-body">{todayLiveClass.phase === 'LIVE_NOW' ? L('अभी लाइव', 'Live now') : L(`आज ${fmtTime(todayLiveClass.startsAt, hi)} बजे`, `Today at ${fmtTime(todayLiveClass.startsAt, hi)}`)}</span>
                    </span>
                  </Link>
                ) : null}
                {instituteNextTest ? (
                  <Link href={`/${locale}/tests/${instituteNextTest.testVersionId}`} className="flex min-h-[44px] items-center gap-3 rounded-2xl border border-site-rule px-3 py-2.5 transition hover:bg-site-mist">
                    <Icon name="calendar" className="h-5 w-5 flex-none text-site-saffron-deep" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-site-ink">{hi ? instituteNextTest.titleHi : instituteNextTest.titleEn}</span>
                      <span className="block text-xs text-site-body">{L(`${fmtDate(instituteNextTest.dueAt!, hi)} तक`, `Due ${fmtDate(instituteNextTest.dueAt!, hi)}`)}</span>
                    </span>
                  </Link>
                ) : null}
              </div>
            </SiteCard>
          ) : null}

          {/* Today's plan */}
          {shows('study-plan') ? <SiteCard>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold text-site-ink">{L('आज की योजना', "Today's plan")}</h2>
              {todayItems.length > 0 ? <span className="text-xs font-bold text-site-body">{doneToday}/{todayItems.length}</span> : null}
            </div>
            {todayItems.length === 0 ? (
              <EmptyState
                message={L('आज के लिए कोई योजना नहीं है।', 'Nothing planned for today yet.')}
                action={<Link href={`/${locale}/study-plan`} className="text-sm font-extrabold text-site-sky-ink">{L('स्टडी प्लान बनाएँ', 'Build a study plan')}</Link>}
              />
            ) : (
              <ul className="grid gap-2.5">
                {todayItems.map((item) => {
                  const done = item.status === 'DONE';
                  const skipped = item.status === 'SKIPPED' || item.status === 'MISSED';
                  return (
                    <li key={item.id}>
                      <Link
                        href={planItemHref(item)}
                        className={cx(
                          'flex min-h-[44px] items-center gap-3 rounded-2xl border px-3 py-2.5 transition',
                          done ? 'border-site-mint bg-site-mint/40' : 'border-site-rule bg-white hover:bg-site-mist',
                        )}
                      >
                        <span className={cx('grid h-7 w-7 flex-none place-items-center rounded-full', done ? 'bg-site-mint-ink text-white' : 'border border-site-rule text-site-body')}>
                          {done ? <Icon name="check" className="h-3.5 w-3.5" /> : null}
                        </span>
                        <span className={cx('min-w-0 flex-1 truncate text-sm font-bold', done ? 'text-site-mint-ink line-through' : skipped ? 'text-site-body line-through' : 'text-site-ink')}>
                          {hi ? item.titleHi : item.titleEn}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </SiteCard> : null}
        </div>

        {/* Side column — moves below the main column on phones (no lg: grid-cols yet). */}
        <aside aria-label={L('साइड पैनल', 'Side panel')} className="grid content-start gap-[18px]">
          <SiteCard>
            <h3 className="text-sm font-extrabold text-site-ink">{L('साप्ताहिक लक्ष्य', 'Weekly goal')}</h3>
            <p className="mt-0.5 text-xs text-site-body">{fmtHm(data.weeklyGoal.doneMinutes)} / {fmtHm(data.weeklyGoal.targetMinutes)}</p>
            <div className="mt-3">
              <ProgressBar value={goalPct} label={L('साप्ताहिक लक्ष्य', 'Weekly goal')} />
            </div>
            <p className="mt-1.5 text-right text-xs font-bold text-site-body">{goalPct}%</p>
          </SiteCard>

          <SiteCard>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-extrabold text-site-ink">
              <Icon name="calendar" className="h-4 w-4" />
              {L('परीक्षा तिथि', 'Exam date')}
            </h3>
            {data.examDate ? (
              <ExamCountdown iso={data.examDate} locale={locale} />
            ) : data.examCountdownDays != null ? (
              <p className="text-sm font-bold text-site-ink">{L(`${data.examCountdownDays} दिन शेष`, `${data.examCountdownDays} days left`)}</p>
            ) : (
              <EmptyState
                message={L('परीक्षा तिथि सेट नहीं है', 'No exam date set')}
                action={shows('study-plan') ? <Link href={`/${locale}/study-plan`} className="text-xs font-extrabold text-site-sky-ink">{L('सेट करें', 'Set it')}</Link> : undefined}
              />
            )}
          </SiteCard>

          {shows('revision') ? <SiteCard>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-site-ink">{L('रिवीज़न के लिए विषय', 'Topics to revise')}</h3>
              <Link href={`/${locale}/revision`} className="text-xs font-black text-site-sky-ink">{L('सभी देखें', 'View all')}</Link>
            </div>
            {weakTopics.length === 0 ? (
              <EmptyState message={L('अभी कोई कमज़ोर विषय नहीं मिला।', 'No weak topics found yet.')} />
            ) : (
              <div className="grid gap-3">
                {weakTopics.slice(0, 3).map((w) => (
                  <div key={`${w.kind}:${w.id}`}>
                    <div className="flex items-center justify-between text-xs font-bold text-site-ink">
                      <span className="truncate">{hi ? w.nameHi : w.nameEn}</span>
                      <span className="text-site-body">{w.accuracy}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-site-rule">
                      <span className={cx('block h-full rounded-full', w.accuracy < 50 ? 'bg-site-error' : w.accuracy < 75 ? 'bg-site-saffron' : 'bg-site-mint-ink')} style={{ width: `${w.accuracy}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SiteCard> : null}
        </aside>
      </div>
    </StudentShell>
  );
}

