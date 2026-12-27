# How the tutor stays accurate

Three switches, all off to start with, in admin portal → Platform → Feature Switches. With all off, RajyaRank AI Tutor works as it did before.

| Switch | When on |
| --- | --- |
| `tutor_check_this` | A **Check this** tick box on the website's tutor page. The question goes to the more accurate model |
| `official_lookups` | For exam dates, fees, vacancies and eligibility, the tutor can also read official sites. It links its source and says when it was read |
| `tutor_answer_check` | Every practice and check question a topic session or `create_practice_quiz` makes is solved again by a second, stronger model pass before the student sees it |

Still to come (OL-13 parts 4 to 7): using the student's own material, saying how sure it is, "This looks wrong", and measuring accuracy every week.

## Checking a question before it's shown (part 3)

`tutor_answer_check`, when on, adds one more step to the two places the tutor writes its own practice or check questions — a topic session's Practice/Check (`topic-session.service.ts`) and the `create_practice_quiz` tool a chat can call:

1. The tutor writes the questions as before — working, options, the one it thinks is right.
2. `AnswerCheckService` (`answer-check.service.ts`) asks a second, stronger model pass (the `answer_check` job — see "Which model does which job" below) to solve each one itself, from scratch, never trusting the first pass's own answer.
3. A question the second pass can't confirm is dropped. For a topic session, if too many are dropped to meet the usual minimum, one remake round asks for fresh questions to replace them, which are checked the same way.
4. If the checker itself can't be reached (no key, a network error, an unusable reply), every question is kept and the gap is logged — a safety net that can't run must never be the reason a student sees nothing.

Claude's code-execution tool would also re-run any arithmetic itself, rather than trust this pass's own working, which is a cleaner check for a maths slip. apps/api is pinned to `@anthropic-ai/sdk` 0.32.1, which predates that tool (it needs a beta header and client surface that shipped mid-2025) — until the SDK is upgraded, this second model pass stands in for that half on its own, the same way it checks everything else here.

## Which model does which job

| Setting | Default | Jobs |
| --- | --- | --- |
| `ANTHROPIC_AGENT_MODEL` | `claude-haiku-5-5` | Everyday chat, staff assistant, reading a syllabus photo, health check |
| `ANTHROPIC_STRONG_MODEL` | `claude-sonnet-5-6` | Check this, [syllabus drafts](tutor-syllabus-and-plan.md), checking a practice or check question before it's shown |

The list is in `apps/api/src/agent/models.ts`. New code asks `modelFor(env, job)` and never names a model. When you change either setting, add its price to `claude-client.ts`.

If the stronger model declines a question, the everyday model answers it.

## Where an exam fact comes from

1. RajyaRank's own published notices.
2. If they don't have it, a web search limited to the **Official sites** list on the Feature Switches page.
3. If neither has it, the tutor says "This isn't in the notice…" and links the official site.

The server, not the model, writes the sources and dates under an answer (`official-lookup.ts`). It also catches an answer that states a date, fee, number of posts or age with no source, and sends the "isn't in the notice" reply instead.

What it can't catch yet:

- A notice was read, but the number in the answer isn't the one in the notice.
- A question worded so that it doesn't look like an exam question, when the tutor also didn't look anything up.

Neither is a practice or check question, so `tutor_answer_check` (part 3, above) doesn't cover them — they stay open.

## The Official sites list

- Super Admins add, turn off and remove sites. Each change is in Recent Activities.
- It starts with 47 national and state sites. It can hold 60.
- An entry covers its subdomains: `nta.nic.in` includes `neet.nta.nic.in`.
- Add only the exam body's own site. The tutor trusts everything on it.

## Limits and cost

| | Limit for each student | Estimated cost |
| --- | --- | --- |
| Everyday question | The plan's daily questions | About $0.002 |
| Check this | 3 a day, and each also uses one question | About $0.06 |
| Official look-up | 6 searches a day, usually up to 2 for a question | $0.01 a search, plus about $0.002 |
| Answer check (`tutor_answer_check`) | No limit of its own — rides on the practice/check question it's checking | About $0.02 a question checked, plus a remake round (same cost again) when too many fail |

Estimates come from Anthropic's price list on 25 December 2026 and typical lengths, not from a bill. All of it counts towards the daily spending limit in [tutor-when-ai-is-off.md](tutor-when-ai-is-off.md). The two limits are in `agent-quota.service.ts` until plans set them (OL-07).

A question that isn't answered gives back the question and the check.

## Privacy

- The tutor is told never to put a name, school, phone number or anything else about the student in a search. The words searched for are kept in `agent_tool_calls`, so this can be checked.
- A child still needs a parent's consent before the tutor answers at all.
- The search runs on Anthropic's side. The student's browser contacts nobody until they tap a link.

## If web search is turned off at Anthropic

Claude then refuses the whole request. The API logs an error that names the Console setting, asks again without the search, and the student still gets an answer from RajyaRank's notices. The same happens if the Console's own list of allowed sites doesn't include every site on ours.
