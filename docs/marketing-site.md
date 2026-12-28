# The public website

Home (`/`), RajyaRank AI Tutor (`/ai-tutor`), School learning (`/school-learning`), For parents
(`/for-parents`) and Book a demo (`/request-demo`), each in Hindi and English. The student tutor at
`/tutor` is a different page, as are the no-index, code-based `/parent-consent` and `/parent-progress`
pages a parent reaches from a link (OL-08) — `/for-parents` is the public, indexable page that explains
what those do.

## Where things are

| What | Where |
| --- | --- |
| Pages | `apps/web/app/[locale]/page.tsx`, `ai-tutor/page.tsx`, `school-learning/page.tsx`, `for-parents/page.tsx`, `request-demo/page.tsx` |
| Buttons, badges, footer, product pictures | `apps/web/components/site/` |
| Header of every public page: one Log in button for students and staff. No Book a demo link and no menu button; narrower screens get a row of links | `apps/web/components/PublicHeader.tsx` |
| Prices, trial, switches, stats floors | `apps/web/lib/site.ts` |
| The questions that depend on them | `apps/web/lib/marketing-faq.ts` (other questions are edited in admin) |
| "Type it, say it or photograph it", with whichever way of asking is off today dropped | `askItPhrase` in `apps/web/lib/site.ts` |
| Sitemap dates and languages. Change `PAGES_CHANGED` there when the words on a fixed page change | `apps/web/app/sitemap.ts`, checked by `e2e/tests/sitemap.spec.ts` |
| Colours and fonts | `site` colours in `packages/ui/src/tailwind-preset.ts`, `.rr-site` in `tokens.css`, `apps/web/lib/site-fonts.ts` |

## What the pages promise

- **Live** is never typed by hand for something behind a switch. RajyaRank AI Tutor items read
  `GET /tutor-availability`: live only when the AI key is set and `student_tutor` is on for everyone.
  They change by themselves within about two minutes.
- Text about parents and school classes follows `tutor_parent_consent`, `parent_pays`,
  `institute_parent_consent`, `simple_start`, `my_subjects` and `parent_link`. A page never claims a
  class, a way of asking, or a parent feature that its switch hasn't turned on (OL-11).
- Prices, daily limits and the trial come from `/self-learning/plans` and `/institute-pricing`.
  The trial length is `INSTITUTE_TRIAL_DAYS` in `packages/contracts/src/billing.ts`, which also sets
  how long a new trial really lasts.
- A number in the stats row is rounded down and hidden while it is small (`STATS` in `lib/site.ts`).
  The whole row shows only when at least three numbers are left.

## Demo leads

1. The home page band (name, mobile, institute) or step 1 of the form saves the lead: `POST /demo-requests`.
   The answer has a signed token that lasts 30 minutes.
2. Later answers go to `PATCH /demo-requests` with that token, so they update the same lead.
   The lead's id alone is refused.

The draft and token stay in that tab's `sessionStorage` until the visitor finishes. A name, number or
email never goes into a link, Google Analytics or the Meta pixel. Events: `generate_lead` when a lead is
saved, `demo_step2_complete` when step 2 is sent.

## Don't make public pages static

Middleware gives each visit its own script nonce. A page saved as static keeps the first visitor's
nonce, and the browser then blocks its scripts for everyone else.
