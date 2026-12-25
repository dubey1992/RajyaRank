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
- **Family isn't sold** until a parent can add children (SS-03).

## Free days

- **Every student without an institute gets 30 free days.** New students start when they sign up. Students already here start when the switch is turned on.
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

## Log entries

All are under the student's id in the activity log: `student_plan.free_days_started`, `free_days_ended`, `reminder_sent` (what was sent, and why not), `reminder_email` (delivered or failed), `grace_started`, `paused`, and `self_learning.autopay_on`, `plan_renewed`.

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
| Pages | `PlanShop.tsx`, `MyPlan.tsx` and `PlanPaused.tsx` in `apps/web/components` |

A refund of the whole payment takes its time away. A paid plan that hasn't started yet is dropped.

## Test it

- `apps/api/test/student-plans.int-spec.ts` covers buying, access, ending, changing and refunds.
- `apps/api/test/student-plan-reminders.int-spec.ts` covers free days, pausing, reminders and autopay.
- `e2e/tests/student-free-days.spec.ts` goes from free days to a paid plan, autopay and its end, in Hindi and English.
- `e2e/tests/student-plans.spec.ts` buys plans by clicking, in Hindi and English. Its first lines say how to start the API with the made-up Razorpay.
