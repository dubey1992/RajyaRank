# How the tutor stays accurate

Six switches, all off to start with, in admin portal → Platform → Feature Switches. With all off, RajyaRank AI Tutor works as it did before.

| Switch | When on |
| --- | --- |
| `tutor_check_this` | A **Check this** tick box on the website's tutor page. The question goes to the more accurate model |
| `official_lookups` | For exam dates, fees, vacancies and eligibility, the tutor can also read official sites. It links its source and says when it was read |
| `tutor_answer_check` | Every practice and check question a topic session or `create_practice_quiz` makes is solved again by a second, stronger model pass before the student sees it |
| `tutor_quotes_material` | An answer that uses a fact, rule or line from a photo the student sent quotes it exactly, and says it's from the photo |
| `tutor_confidence` | When the tutor isn't confident an answer is right, it says so and suggests the textbook or a RajyaRank expert, instead of guessing |
| `tutor_feedback` | A **This looks wrong** button under every tutor reply. A report goes to the Super Admin's weekly review list |

All seven OL-13 parts are now built.

## Checking a question before it's shown (part 3)

`tutor_answer_check`, when on, adds one more step to the two places the tutor writes its own practice or check questions — a topic session's Practice/Check (`topic-session.service.ts`) and the `create_practice_quiz` tool a chat can call:

1. The tutor writes the questions as before — working, options, the one it thinks is right.
2. `AnswerCheckService` (`answer-check.service.ts`) asks a second, stronger model pass (the `answer_check` job — see "Which model does which job" below) to solve each one itself, from scratch, never trusting the first pass's own answer.
3. A question the second pass can't confirm is dropped. For a topic session, if too many are dropped to meet the usual minimum, one remake round asks for fresh questions to replace them, which are checked the same way.
4. If the checker itself can't be reached (no key, a network error, an unusable reply), every question is kept and the gap is logged — a safety net that can't run must never be the reason a student sees nothing.

Claude's code-execution tool would also re-run any arithmetic itself, rather than trust this pass's own working, which is a cleaner check for a maths slip. apps/api is pinned to `@anthropic-ai/sdk` 0.32.1, which predates that tool (it needs a beta header and client surface that shipped mid-2025) — until the SDK is upgraded, this second model pass stands in for that half on its own, the same way it checks everything else here.

## Grounding an answer in the student's own material (part 4)

`tutor_quotes_material`, when on, adds one line to the system prompt used while a photo is part of the conversation (`PHOTO_PROMPT`, `agent.service.ts`): when the answer uses a fact, rule, number or line from the photo, it must quote those exact words and say they're from the photo, rather than restate them in its own words. This sits beside the existing rule that the tutor echoes back the question it read from the photo before answering (OL-04) — that already happens with the switch off; this switch is about everything the answer goes on to say afterwards.

This only ever applies to a photo already in the conversation (`tutor_photos`) — there's nothing to quote without one. It doesn't reach a RajyaRank notice's own facts, which are already sourced and dated by the server, never the model (`official-lookup.ts`, above).

## Saying how sure it is (part 5)

`tutor_confidence`, when on, adds one line to every student turn: when the tutor isn't confident an answer is right, it says so plainly and suggests the student check their textbook or ask a RajyaRank expert (the `send_to_teacher` tool) — instead of stating a guess as fact. It's a student-only instruction: a staff turn never gets it, since `send_to_teacher` doesn't exist in that tool set.

This is a prompt-level instruction, not a measured confidence score — there's nothing in the code that stops an overconfident wrong answer from going out without the phrase "I'm not sure". The accuracy set (part 7, below) is how that gets measured over time.

## Reporting a wrong answer (part 6)

`tutor_feedback`, when on, puts a **This looks wrong** button under every tutor reply (`TutorChat.tsx`/`TutorReply.tsx`), a student can tap after their own chat. Tapping it calls `POST /agent/chat/:messageId/feedback`, which only the student who asked may do — `AgentFeedbackService.submit` checks the message belongs to the caller's own chat before saving anything.

The report is one row in `AgentFeedback`, keyed on the message it's about: reporting the same reply again replaces the old report and reopens it, rather than piling up duplicates. It carries the student's rating and an optional comment, nothing else about the student.

A Super Admin reviews what comes in from the Feature Switches page (`AgentFeedbackPanel.tsx`, `GET`/`POST /admin/agent-feedback`). The list shows only the flagged reply's own text, the rating, the comment and when it came in — never the student's identity or the rest of the chat, the same rule as "Teachers and institutes never see a student's chats" extended to this new reviewer. Marking a report reviewed can also flag it as added to the AI test set (part 7), which part 7's work reads to build regression cases out of real mistakes.

## Measuring accuracy (part 7)

A small, fixed set of test cases, in `accuracy-set.fixtures.ts`, with a known right answer for each — this is a seed, not the full set:

| Category | Seed size | Target | What a case checks |
| --- | --- | --- | --- |
| Maths/science | 10 | 95% | A question with one correct numeric or short-text answer, across a few classes |
| Exam facts | 5 | 100% | A question with one correct answer and a named official source |
| Syllabus drafts | 3 | 90% | Asking the tutor to list a syllabus's main topics, checked against a fixed list of expected keywords |

Grow each list over time — especially from fixed "This looks wrong" reports (part 6, above) — towards the task's eventual 100/50/20-case set. A change that brings a score below its target shouldn't go live; for now that's a Super Admin reading the Tutor health panel before and after a prompt change, not an automated CI gate.

A Super Admin runs the set from the Tutor health panel, in two steps: "See cost estimate" prices the run (`AccuracySetService.estimateCostUsd`, using the same per-model rates as everywhere else in `claude-client.ts`) without calling Claude at all, and only "Confirm and run" (`POST /admin/tutor-health/accuracy-run` with `confirm: true`, AAL2 — the same step-up as the daily spending limit) actually calls Claude once per case and stores the scored result in `AgentAccuracyRun`. The panel always shows the most recent run's scores against the targets above, or "Not run yet".

`AccuracySetService`'s own automated tests (`accuracy-set.service.spec.ts`) mock the Anthropic SDK entirely, the same way `answer-check.service.spec.ts` does — `run(false)`, the default, is asserted to never call Claude; only `run(true)`, against the mock, exercises the scoring and storage paths. No test in this codebase calls a real, billed Claude endpoint, and this run doesn't count towards the daily spending guard (a rare, person-priced-up-front action, unlike the jobs that run on their own).

## Which model does which job

| Setting | Default | Jobs |
| --- | --- | --- |
| `ANTHROPIC_AGENT_MODEL` | `claude-haiku-5-5` | Everyday chat, staff assistant, reading a syllabus photo, health check |
| `ANTHROPIC_STRONG_MODEL` | `claude-sonnet-5-6` | Check this, [syllabus drafts](tutor-syllabus-and-plan.md), checking a practice or check question before it's shown, the accuracy set |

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
