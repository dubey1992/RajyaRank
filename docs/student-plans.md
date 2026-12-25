# One student plan

One list of plans for school subjects, exams and the AI tutor. It replaces choosing between Pro/Plus and a self-learning plan.

**Switch:** `one_student_plan`. It starts off and has no institute or percent limit. **Keep it off until all three parts are live.** Off, students see and buy what they do today.

| Part | What it adds |
| --- | --- |
| 1 (this one) | Plans paid once for 1, 3 or 12 months, exam courses inside plans, the parent link, plan settings, the pages |
| 2 | The end of the 30 free days, reminders, and pausing lessons, tests and the tutor |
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

## Change a price

Admin portal → Manage Plans → Student Plans → One plan, one price. Needs `payment.manage`. A change applies to new purchases only, and saves `student_plan.settings_updated` in the audit log with the old and new values. Pages for signed-out visitors can take a minute to follow.

## Where things are

| | |
| --- | --- |
| What a plan opens and when it ends | `apps/api/src/billing/student-plan.util.ts` |
| Quotes, starting and refunding a purchase | `apps/api/src/billing/student-plan-purchases.service.ts` |
| Buying | `POST /self-learning/plans/buy`, then `/payments/razorpay/verify` or the webhook |
| Each purchase | `student_plan_purchases`; the plan in use is in `student_subscriptions` |
| Pages | `PlanShop.tsx` and `MyPlan.tsx` in `apps/web/components` |

A refund of the whole payment takes its time away. A paid plan that hasn't started yet is dropped.

## Test it

- `apps/api/test/student-plans.int-spec.ts` covers buying, access, ending, changing and refunds.
- `e2e/tests/student-plans.spec.ts` buys plans by clicking, in Hindi and English. Its first lines say how to start the API with the made-up Razorpay.
