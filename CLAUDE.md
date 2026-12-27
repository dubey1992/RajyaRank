# CLAUDE.md

Guidance for Claude Code (and any other agent) working in this repo —
RajyaRank, a bilingual exam-prep and school-learning platform.

## Decisions that must never be silently violated

These are standing product/engineering decisions. Don't quietly work around,
weaken or "clean up" any of them — if a task seems to need that, stop and
raise it instead of guessing.

- Every student, independent or not, will eventually be able to make AI
  tests from their own syllabus under a "Practice → My tests" area (not
  built yet — future work, just noted as a standing decision). The "Tests"
  page and "My batch" stay for institute students only.
- No page may promise mock tests that RajyaRank itself publishes to students
  who don't have them; AI-made tests are always the student's own and
  labelled "Made by RajyaRank AI".
- Free is 30 free days, then a plan: Class or Exam ₹499/month, Family
  ₹799/month — prices always read from admin config, never hard-coded, and
  the full price is always shown.
- The AI tutor is called "RajyaRank AI Tutor" everywhere, never anything
  else.
- Every new word/string in the product is in both Hindi and English, with
  the same meaning.
- Refunds stay manual. Nothing sends refund money through Razorpay
  automatically.
- Every new feature sits behind a feature switch, off by default, and every
  page must still work correctly with its AI parts switched off.
- No URL is ever allowed to stop working, no API access check may get
  looser, and nothing from this kind of work is ever deployed to production
  directly — only the project owner merges and deploys.

## Running the tests

### Unit tests

```
pnpm test               # every package, via turbo
pnpm --filter @rajyarank/api test   # just the API
```

Unit specs (`*.spec.ts`) live beside the code they test and don't need a
database — anything that touches Postgres/Redis is mocked.

### Integration tests

```
pnpm --filter @rajyarank/api test:integration           # all of them
pnpm --filter @rajyarank/api test:integration <name...> # by file name, e.g. refunds
```

These (`apps/api/test/*.int-spec.ts`) run against a **real Postgres**, via a
real NestJS app. **Never point `DATABASE_URL` at the main local dev
database when running these** — a bad cleanup once wiped local orders. Make
a disposable copy first:

```sql
CREATE DATABASE some_throwaway_name TEMPLATE rajyarank;
```

then point `DATABASE_URL` at `some_throwaway_name`, run
`prisma migrate deploy` on the copy, run the tests, and drop the database
when done. Set `REDIS_INMEMORY=true` whenever you boot the Nest app locally
(these tests included) — otherwise Redis calls hang retrying forever
against a Redis that isn't there.

### End-to-end tests (Playwright)

```
cd e2e
pnpm e2e                      # everything, every project
pnpm e2e tests/foo.spec.ts    # one file
npx playwright test --project=web --workers=1   # one app, serially
```

e2e specs (`e2e/tests/*.spec.ts`) drive the real student site (`web`) or
staff admin (`admin`) in a real browser against a real API — boot all three
yourself first (`scripts/dev-up.sh`, or `pnpm dev` from the repo root plus
your own Postgres/Redis). Each spec says in its header comment exactly what
env vars and switches it needs. Two things are never real:

- **Claude.** Set `ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556`
  on the API process. Each spec that talks to the AI tutor/agent starts its
  own small stand-in server on port 4556 in `test.beforeAll` and closes it in
  `test.afterAll` — so specs using one can't run in parallel with each other
  (CI runs the whole e2e job with `--workers=1` for exactly this reason).
  Use the shared module at `e2e/support/claude-stand-in.ts`
  (`createClaudeStandIn()`, plus the `text`/`json`/`toolUse`/`webSearch`/
  `citedText` content-block builders) rather than writing a new inline
  `http.createServer` — a growing number of specs already share it; see
  `e2e/tests/parent-link.spec.ts`, `tutor-syllabus.spec.ts`,
  `tutor-photos-voice.spec.ts`, `tutor-accuracy.spec.ts` and
  `topic-session.spec.ts` for how to wire it up for a plain chat reply, a
  structured (`output_config.format`) answer, a `tool_use` round, a web
  search citation, or a deliberate failure/timeout. A number of older specs
  still have their own inline copy of the same server and haven't been
  migrated yet — feel free to migrate one when you're already touching it,
  but that's not required on its own.
- **Razorpay.** Start the API with `node -r ./e2e/razorpay-stand-in.cjs ...`
  — it patches `fetch` so every call to `razorpay.com` is answered from
  memory instead.

`555555` is accepted as an email/phone sign-in code, but only on a build
with no real `ANTHROPIC_API_KEY`/local config — never in staging or
production.

#### The four seeded test students

`e2e/support/students.ts` has one helper per kind of student most specs
need, each signing in for real (an email code, then a Prisma write to the
profile) rather than inventing a new signup path:

| helper | what it is |
| --- | --- |
| `examAspirantOnFreeDays()` | no institute, still inside their 30 free days |
| `schoolStudentOnParentPaidPlan()` | a school student on a paid Class plan a parent paid for |
| `instituteStudent()` | belongs to an institute (the first seeded ACTIVE org) |
| `minorWithoutParentConsent()` | under 18, no `ParentConsent` row at all yet |

## Every pull request

- Adds its own tests. A bug fix needs a test that would have failed before
  the fix; a feature needs tests for its own behaviour.
- For anything that changes a page a person looks at, includes before/after
  screenshots in the PR description.
- Never merges itself and never deploys to production — only the project
  owner does that, after review.
