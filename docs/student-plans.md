# One student plan

One list of plans for school subjects, exams and the AI tutor. It replaces choosing between Pro/Plus and a self-learning plan.

**Switch:** `one_student_plan`. It starts off and has no institute or percent limit. **Keep it off until all three parts are live.** Off, students see and buy what they do today.

| Part | What it adds |
| --- | --- |
| 1 | Plans paid once for 1, 3 or 12 months, exam courses inside plans, the parent link, plan settings, the pages |
| 2 | The end of the free days, reminders, pausing lessons, tests and the tutor, and autopay from My plan |
| 3 | The Super Admin page for student plans, log filters, and the launch prices |

## Rules

- **The price on the card is the whole payment**, GST included. The server sets it when the payment opens.
- **A plan is paid once.** Autopay is a tick box that starts off. It is offered for 1 and 12 months, when no paid time is left. Students under 18 never see it.
- **Buying the same plan again adds time** after the current end date.
- **Buying a different plan early** starts it when the current one ends.
- **A plan stays open 3 days after its end date.** It gives the same access in those days.
- **An exam plan opens RajyaRank's own courses and tests**, never an institute's. "One exam" opens the chosen exam; "all exams" opens every one. A student who picks a school subject gets no exam courses.
- **Exam courses are only mentioned where there are some.** `GET /self-learning/plans/exams` lists the exams that have something to open.
- **Pro and Plus stop being sold** while the switch is on: on the website, in the app and in the API. They aren't deleted, and students who bought them keep their access to the last day.
- **Students already on autopay keep their price and plan.** Exam courses aren't added to it.
- **Family is sold only with the `family_plan` switch on.** One payment covers several children: see [family-plan.md](family-plan.md).

## Free days

- **Every student without an institute gets 30 free days.** New students start when they sign up, or when they are approved if they had to wait ([sign-up-approval.md](sign-up-approval.md)). Students already here start when the switch is turned on.
- **The number is a setting:** Admin portal → Manage Plans → Student Plans → Free → Free days. A change reaches students who start later. Left empty, free days never end.
- **Turning the switch off holds free days.** They carry on from the same point when it is turned on again.
- **Paying early loses nothing.** The plan opens at once, and its time is counted from the end of the free days.
- **Institute students are never paused**, even while their institute is suspended.

## What pauses

It pauses when the free days end, or 3 days after a paid plan ends.

| Pauses | Stays open |
| --- | --- |
| Free preview lessons | Lessons, courses and tests bought separately, and live Pro or Plus |
| Starting a test, an own practice test or an own paper | Finishing a test already started |
| The AI tutor and topic lessons | The reply to a student in distress, and Tele-MANAS 14416 on the page |
| The placement test | Study plan, My subjects, dashboard, account, current affairs, doubts |

The API refuses with `PLAN_ENDED` (409). Pages show what ended, what still works and **See plans**.

## Reminders

| When | Who |
| --- | --- |
| 3 days before, 1 day before and on the day | Free days |
| 7, 3 and 1 days before, when it ends, and when it pauses | A paid plan with no autopay and no next plan |

They go to the app and by email, in the student's language, once each. SMS isn't live. A student who turned off email or expiry reminders doesn't get them. Days are counted by the calendar in India.

The API checks every hour. The same check starts a waiting plan. Several API copies can run at once: `student_plan_reminders` lets only one send.

## Autopay from My plan

A student of 18 or over can turn autopay on while a plan is running, except in its last hour. **No plan charge is taken that day.** The first charge is on the day the paid time ends, at that day's price for the plan. A 12-month plan renews each year; 1 and 3 months renew each month. If the plan changes before the approval, the approval is cancelled at Razorpay.

## Limits

**Switch:** `fair_limits`. It starts off, for everyone or no one. Off, the old limits and wording apply: 5 questions a day on Free, 50 on a paid plan, and 40 photos for each student.

| A day | Free | Early Years | Subject | Class or Exam, Family |
| --- | --- | --- | --- | --- |
| Questions to the tutor | 15 | 40 | 40 | 80 |
| Of those, with a photo | 3 | 10 | 10 | 25 |
| Of those, with an official look-up | 2 | 0 | 5 | 15 |
| New syllabuses built (a month) | 1 | 0 | 3 | 10 |

- **On Family, every limit is for each child separately.**
- **Super Admins can change them:** Admin portal → Manage Plans → Student Plans → One plan, one price.
- **A photo, look-up or syllabus is part of its question.** It isn't counted as a second one, and a failed one isn't counted.
- **Counts start again at 5:30 AM India time.** Students see the time where they are: 4:00 AM in Dubai. Syllabuses start again on the 1st.
- **The answer in progress is always finished.** Then a card shows when questions come back, what still works, and a bigger plan if there is one. Under 18, the button is **Ask my parent**.
- **Institute questions are used first**, then the student's own plan. They keep today's photo, look-up and syllabus limits and use none of the plan's.
- **Pro counts as Class or Exam and Plus as Subject**, never with fewer than the 50 questions they have today.
- **"Check this" stays at 3 a day** on every plan.
- **The reply to a student in distress has no limit.**

**Paid plans also open RajyaRank's own lessons and tests.** Class or Exam and Family open every school class. Subject opens its one subject, in every class, and tests made only of that subject. An institute's courses are never included.

## Launch prices

They apply once, the first time the switch is turned on, not when the code is deployed. Until then, buyers pay the old prices.

| Plan | 1 month | 3 months | 12 months |
| --- | --- | --- | --- |
| Early Years | ₹99 | ₹279 | none |
| Subject or One Exam | ₹199 | ₹549 | ₹1,499 |
| Class or Exam | ₹499 | ₹1,399 | ₹3,999 |
| Family (needs its own switch) | ₹799 | ₹2,199 | ₹6,399 |

A price someone has already edited is left as it is. Students on autopay keep their price. The log row is `student_plan.launch_prices`.

## The Student Plans page

Admin portal → Platform → Student Plans. For Super Admins only. It covers students without an institute.

- **Numbers:** free days, paid plans, free to paid, renewals in 7 days, the 3 extra days, and money this month after refunds.
- **Alerts:** payments failed today, students whose tutor cost is above their plan price, and refunds waiting.
- **List:** filters, search and CSV. Mobile numbers are masked on the page and in the CSV. The CSV holds names and emails, and each download is logged.
- **One student:** tutor use, and everything that happened to their plan.

Four actions. Each needs a reason, is logged with the values before and after, and tells the student.

| Action | What it does |
| --- | --- |
| Add free days | 1 to 90 days, after the ones left or from today. Not while a paid plan runs |
| Change plan | A plan on sale and a new last day. Nothing is charged, and autopay is turned off |
| Resend reminder | The right message for today, in the app and by email. Once an hour |
| Refund | **Only records it. Send the money by hand in Razorpay.** A full refund takes back the time that payment bought |

**Tutor use** is counted per student and day in `tutor_usage_days`: questions and cost, never the words. Cost is shown at $1 = ₹90 (`TUTOR_INR_PER_USD`). Counting, payment methods and failed payments start with this release; earlier days are empty. Failed payments need the `payment.failed` event switched on in the Razorpay webhook.

## Log entries

Recent Activities has two filters for these: **Student plans** and **Reminders**.

- `student_plan.free_days_started`, `free_days_ended`, `reminder_sent` (what was sent, and why not), `reminder_email` (delivered or failed), `grace_started`, `paused`
- `student_plan.admin_free_days`, `admin_plan_changed`, `admin_reminder`, `admin_refund`, each with who, why, before and after
- `self_learning.plan_paid`, `plan_renewed`, `plan_refunded`, `payment_failed`, `autopay_on`, `autopay_charged`, `autopay_failed`

## Change a price

Admin portal → Manage Plans → Student Plans → One plan, one price. Needs `payment.manage`. A change applies to new purchases only, and saves `student_plan.settings_updated` in the audit log with the old and new values. Pages for signed-out visitors can take a minute to follow.

## Where things are

| | |
| --- | --- |
| What a plan opens and when it ends | `apps/api/src/billing/student-plan.util.ts` |
| Quotes, starting and refunding a purchase | `apps/api/src/billing/student-plan-purchases.service.ts` |
| Buying | `POST /self-learning/plans/buy`, then `/payments/razorpay/verify` or the webhook |
| Free days and what is open | `apps/api/src/billing/student-plan-access.ts`, table `student_free_days` |
| Hourly check and wording | `plan-reminders.service.ts` and `plan-reminder.util.ts` in the same folder |
| Each purchase | `student_plan_purchases`; the plan in use is in `student_subscriptions` |
| Student Plans page | `apps/api/src/student-plans/plan-students.*` and `plan-student-actions.service.ts`; `StudentPlansBoard.tsx` and `StudentPlanPanel.tsx` in `apps/admin/components` |
| Launch prices | `apps/api/src/billing/student-plan-launch.ts` |
| Limits | `getTutorLimits` in `student-subscriptions.service.ts`; counted in `apps/api/src/agent/agent-quota.service.ts`; shown by `apps/web/components/TutorLimits.tsx` |
| Pages | `PlanShop.tsx`, `MyPlan.tsx` and `PlanPaused.tsx` in `apps/web/components` |

A refund of the whole payment takes its time away. A paid plan that hasn't started yet is dropped.

## Test it

- `apps/api/test/student-plans.int-spec.ts` covers buying, access, ending, changing and refunds.
- `apps/api/test/student-plan-reminders.int-spec.ts` covers free days, pausing, reminders and autopay.
- `apps/api/test/student-plans-admin.int-spec.ts` covers the Student Plans page, its actions, the log and the launch prices.
- `apps/api/test/fair-limits.int-spec.ts` covers each plan's limits, institute students, and lessons and tests by plan.
- `e2e/tests/fair-limits.spec.ts` uses up a day's questions, in Hindi and English, and changes a limit in the admin portal.
- `e2e/tests/student-plans-admin.spec.ts` uses the page and the parent's "Not now", in Hindi and English.
- `e2e/tests/student-free-days.spec.ts` goes from free days to a paid plan, autopay and its end, in Hindi and English.
- `e2e/tests/student-plans.spec.ts` buys plans by clicking, in Hindi and English. Its first lines say how to start the API with the made-up Razorpay.
