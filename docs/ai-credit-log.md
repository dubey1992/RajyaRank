# AI credit log

One AI credit pays for one answered question from an institute's staff or students. Each credit used is saved with the person who used it.

Saving these details has no switch. The Academic Head's view of them does: **AI credit activity log** (`ai_activity_log`), which starts off and can be limited to chosen institutes.

## What is saved

| Column in `ai_credit_transactions` | Meaning |
| --- | --- |
| `user_id` | Who asked |
| `role` | `STUDENT`, `TEACHER`, `ACADEMIC_HEAD` or `OTHER_STAFF`. A person who is both Head and teacher is saved as Head |
| `chat_id` | The chat it was used in |
| `topic_id` | For students: the topic of the first lesson the tutor looked up. Empty if it looked up none, or only read the whole syllabus |
| `refund_of_id` | On a refund: the used credit it gives back |

The question and the answer are never saved here.

Rows from before this was added have no role and show as **Before tracking started**. Credits from top-ups and the monthly allowance have no person.

## Failed questions

If the AI fails before the person gets an answer, the credit comes back as a `CREDIT` row with the reason `failed_turn_refund`. The database allows one refund per used credit. A credit that came back isn't counted in the usage charts.

If the refund itself can't be saved, the API logs `was not refunded after a failed turn` with the credit's id.

A failed question doesn't count towards the student's daily limit either. See [tutor-when-ai-is-off.md](tutor-when-ai-is-off.md).

Alerts and the monthly statement are in [ai-credit-notices.md](ai-credit-notices.md). Limits for one person or batch are in [ai-credit-limits.md](ai-credit-limits.md).

## Where to see it

**Super Admin:** Manage Plans → AI Credits → **Used by**.

**Academic Head:** AI Credits → **Activity log**, once the switch is on. It shows credits used per day, the top 10 people, totals by role, feature and batch, and each credit used. It can be filtered and downloaded as CSV. Clicking a name shows that person's history and daily limit.

- A Head sees only their own institute. Teachers and other staff get "permission denied".
- A student's topic is shown, never the question or the answer.
- Dates are days in Indian time. One look can cover up to 13 months.
- Each look and each download is recorded in the audit log, with the filters used. A searched name isn't saved there.
- Old rows aren't deleted after 13 months yet. The log just can't show further back than that at once.

| Endpoint (Academic Head only) | Returns |
| --- | --- |
| `GET /academic/ai-credits/activity` | One page of 50 credits used |
| `GET /academic/ai-credits/summary` | Daily credits, totals, top 10 people |
| `GET /academic/ai-credits/activity/export` | The same rows as CSV |

All take `from` and `to`, and can take `userId`, `name`, `role`, `batchId` and `feature`.

What each feature name means:

| Name | The AI's first action |
| --- | --- |
| Tutor question | A student asked the tutor |
| Nudge draft | `draft_nudge` |
| Question draft | `draft_questions` |
| Radar explanation | `get_radar_alerts` |
| Staff chat | Anything else a staff member asked |

A nudge drafted after the AI first read the radar list counts as a radar explanation, because only the first action is saved.

## Test it locally

`e2e/cl02-activity-log-demo.mjs` clicks through the Head's log. `e2e/cl01-credit-users-demo.mjs` runs whole questions with a stand-in for Claude, so it needs no key and costs nothing. The steps are at the top of each file.
