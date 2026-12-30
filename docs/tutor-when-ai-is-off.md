# When RajyaRank AI Tutor can't answer

No student should be stuck because of the API key, an outage, a switch or the spending limit.

## Switches

All three start off. They are under admin portal → Platform → Feature Switches.

| Switch | When on |
| --- | --- |
| `tutor_off_help` | Students see why the tutor is off and what else they can do. Can be limited to institutes or a percent of students |
| `tutor_spend_guard` | Free students stop at the daily limit. Super Admins get emails at 80% and 100% |
| `tutor_health_check` | One test question goes to Claude every 15 minutes. Super Admins get an email when it fails, and another when it works again |

These work without a switch, because they fix faults:

- A busy or unreachable Claude gives a plain message instead of "Internal error".
- A question that wasn't answered gives back the credit **and** the daily question.
- The student's question goes back in the box.
- What Claude costs is counted.

## What a student sees

| Reason | API code | Message |
| --- | --- | --- |
| Claude is overloaded, rate-limited, slow or unreachable | `TUTOR_BUSY` | The tutor is busy. Try again in a minute. |
| Claude refuses the request: wrong key, no balance | `TUTOR_OFF` | The tutor isn't available right now. |
| No API key (`tutor_off_help` on) | `TUTOR_OFF` | The tutor isn't switched on yet. |
| Daily limit reached, Free student | `TUTOR_RESTING` | The tutor is resting until 6 AM. |
| Switched off by a Super Admin | `FEATURE_PAUSED` | The tutor is paused right now. |

All are `409`, so a pause or a busy tutor doesn't set off outage alarms. `GET /agent/tutor-status` returns the reason in `off`, so the page can say it before a question is typed.

Messages about self-harm always get the help reply, whatever the reason.

## Retries

Set in `apps/api/src/agent/claude-client.ts`: 20 seconds per try, 3 retries with growing waits, 50 seconds for the whole turn. A try can take 45 seconds for a question marked Check this, or while official look-ups are on. A wrong key isn't retried.

A student who has used up the day's questions gets `TUTOR_LIMIT` while `fair_limits` is on. See [student-plans.md](student-plans.md#limits).

## Daily spending limit

- The default is $20. A Super Admin changes it on the **Tutor health** panel at the top of Feature Switches.
- A day runs from 6 AM to 6 AM Indian time.
- **Everything** the AI costs counts: students, staff and health checks.
- Only **Free** students stop. That includes the ₹0 self-learning plan. Students on a paid plan or trial, with Plus or Pro, or using institute credits can keep asking, so a day can cost more than the limit.
- Questions already being answered when the limit is reached are finished.
- Changing the limit allows that day's emails to be sent again.

The cost is worked out from the tokens Claude reports and the price list in `claude-client.ts`. **When you change `ANTHROPIC_AGENT_MODEL` or `ANTHROPIC_STRONG_MODEL`, add its price there.** A model with no price is counted at $10 in and $50 out per million tokens, so the guard stops early rather than late. Compare with the Anthropic Console bill now and then: tries that time out may be billed but can't be counted here.

With `tutor_prompt_cache` on (see below), Claude's own reported `input_tokens` **excludes** anything served from or written to its prompt cache — those are reported separately, as `cache_creation_input_tokens` and `cache_read_input_tokens`. `costUsd()` counts both: a cache write at 1.25x the input price (the 5-minute kind this app always asks for), a cache read at a tenth of the input price for either Haiku model or a twentieth for Sonnet 5.6/Opus 5.6, and at the **full** input price for a model not in the price list — same "stop early, not late" reasoning as the unmodelled-model row above. Haiku 5.5's own higher long-prompt rate (over 100,000 tokens) now looks at uncached input plus cache writes plus cache reads together, not uncached input alone — a mostly-cached long conversation is still a long conversation.

## Prompt caching (`tutor_prompt_cache`)

Off by default, under the same Feature Switches page. Tool definitions and
the system prompt — about 5,000 tokens on every call, including every tool
round of the same turn — cost the same every time with the switch off, as
today. With it on, `agent.service.ts`'s `ask()` sends `system` as a single
cached text block (`cache_control: { type: 'ephemeral' }`) instead of a
plain string; because a request's blocks are always ordered tools, then
system, then messages, that one breakpoint also covers the tool
definitions ahead of it. Nothing about the individual student is in the
cached text, so the cache is shared across every student asking the same
kind of question. The `@anthropic-ai/sdk` version this app pins predates
`cache_control` in its own request types, so the request body is cast past
it, the same way `output_config` already is a few lines above.

## Health check

The question is "What is 7 + 5?". It uses no student account, chat or tools, so it can't use up anyone's questions or show up in reports. It costs less than $0.01 a day at Haiku 5.5 prices. With several API copies running, only one sends it.

It runs wherever the switch is on and a key is set, so staging and production are each turned on separately.

## Tables

`ai_spend_days` has one row per day. `tutor_ops` has a single row: the limit and the latest check. Neither holds student data.
