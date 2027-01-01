# Family plan (SS-03)

One payment covers up to 2 children. Each has their own account and their own limits.

**Switch:** `family_plan`, together with `one_student_plan`. It starts off and has no institute or percent limit. Off, Family isn't shown or sold. A family that has already paid keeps its plan to the last day, and its "My family" page still opens.

## How it works

1. An adult student, or a parent from the [payment link](parent-payments.md), buys Family for one child. That child gets the plan at once.
2. The person who paid gets an email with a link to `/my-family`. Opening it needs a code sent to that same email. It stays open for 30 minutes, and a reload asks for a new code.
3. There they make a code for another child. It works once, for 7 days. A newer code replaces it.
4. The other child enters it at `/join-family`, in their own account.
5. A child can also ask to join by typing the parent's email. Only the parent can say yes. The child gets the same answer whether or not that email has a plan.

[Parent consent](parent-consent.md) for each child under 18 stays a separate step.

## Whose email opens "My family"

| The plan was bought for | Email |
| --- | --- |
| A student under 18 | The parent's confirmed email |
| An adult student | Their own confirmed email. Without one, they can't buy Family |

## Number of children

- **Setting:** Admin portal → Manage Plans → Student Plans → One plan, one price → Family → **Children on this plan**, 1 to 6.
- **A higher number** gives every family a place at once.
- **A lower number removes nobody.** A family that has paid keeps its places until it next pays.
- **One family at a time** for each child.
- **After a child is removed, their place stays taken for 30 days**, even for the same child.
- **A parent can't remove the first child.** The plan was bought on their account. A Super Admin can: see [below](#removing-the-first-child).

The limit is checked while the family's row is locked, so two children joining together can't pass it.

## Limits and dates

- **Every limit is for each child separately**, never shared. See [student-plans.md](student-plans.md#limits).
- **Everyone's plan ends on the same day.** Renewal, autopay, reminders, the 3 extra days, refunds and cancelling belong to the one plan, on the first child's account.
- **A child who already has a paid plan keeps it.** Family starts for them when it ends. Their own autopay is turned off, so nobody pays twice. They are told before they join.
- **A child on a running Family plan can't buy another plan** until it ends.
- **An institute's student can join.** Their institute's content and credits don't change.

## Privacy

- A child sees only how many children are on the plan, never who.
- "My family" shows first names. It links to the [progress page](parent-consent.md#what-a-parent-can-see-ol-08) only for a child this email gave consent for.

## For Super Admins

Admin portal → Platform → Student Plans shows a family as one row, with all its children's questions and cost added up. Open it to see each child. **Remove** needs a reason, tells the child, and is saved in the log.

### Removing the first child

The plan moves to the child who joined next, and nothing changes for the children who stay: same end date, same limits. Family time already paid for and not started moves too. If the Family plan itself hadn't started, because the first child was still using up a plan of their own, it starts at once.

- A child with a plan of their own, running or paid for, is skipped. So is one who has held another family. If nobody is left to take the plan, the first child can't be removed; refund the payment to end the plan.
- **Autopay is turned off.** The card may belong to the child who was removed. The plan is then renewed by paying again.
- A parent keeps running the family from the same email. If the first child was an adult running it themselves, it goes to the new child's parent, or to the new child if they are an adult. Without a confirmed email for them, the move is refused.
- Unpaid Family payment links for the first child stop working.
- Payments stay in the first child's history. Refunding one there still shortens the family's plan.

| Audit action | When |
| --- | --- |
| `student_plan.family_opened` | "My family" was opened |
| `student_plan.family_code_made` | The parent made a code |
| `student_plan.family_joined` | A child joined: `via` is `CODE` or `REQUEST` |
| `student_plan.family_removed` | The parent or a Super Admin removed a child. `movedTo` is set if the plan moved to another child |
| `student_plan.family_moved` | The plan moved to this child, because the first child was removed |

## Where things are

| | |
| --- | --- |
| The one place that reads a student's plan, their own or their family's | `readPlan` in `apps/api/src/billing/student-plan.util.ts` |
| Only their own plan, for paying and changing | `readOwnPlan`, in the same file |
| Places and dates of a family | `family-plan.util.ts`, in the same folder |
| Joining, asking and removing | `family-plans.service.ts`, in the same folder |
| "My family" | `apps/api/src/family-plan`, `apps/web/app/[locale]/my-family` |
| Tables | `student_families`, `student_family_members`, `student_family_invites`, `student_family_requests` |

## Turn it on

1. Deploy the API, then the websites.
2. Check the price and limits of Family in Student Plans.
3. Turn on **One student plan** if it is off, then **Family plan**.

## Test it

- `apps/api/test/family-plan.int-spec.ts` covers buying, joining, the limit, the 30 days, dates, refunds, privacy and the admin page.
- `e2e/tests/family-plan.spec.ts` goes from the parent's payment to a second child joining, in Hindi and English.
- `e2e/tests/family-plan-admin.spec.ts` covers the setting and removing a child.
