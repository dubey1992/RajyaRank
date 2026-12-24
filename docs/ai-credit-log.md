# AI credit log

One AI credit pays for one answered question from an institute's staff or students. Each credit used is saved with the person who used it.

There is no switch: this only adds details to the log, and gives credits back when the AI fails.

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

A failed question still counts towards the student's daily limit.

## Where to see it

Super Admin: Manage Plans → AI Credits → **Used by**. The Academic Head's own activity log comes with CL-02.

## Test it locally

`e2e/cl01-credit-users-demo.mjs` runs whole questions with a stand-in for Claude, so it needs no key and costs nothing. The steps are at the top of the file.
