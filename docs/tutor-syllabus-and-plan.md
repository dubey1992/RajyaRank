# Syllabuses and study plans from the tutor

A student can ask RajyaRank AI Tutor for the syllabus of any exam or class, and for a study plan up to a date. Nobody at RajyaRank has to add anything first. The tutor shows a card. The student ticks, renames, saves, and presses **Use this plan**. The chat itself never saves topics or replaces a plan.

## Switch

`tutor_syllabus`, off to start with, in admin portal → Platform → Feature Switches. It also needs `my_subjects` to be on. Turn on `official_lookups` too, or every new syllabus comes from the AI's own knowledge.

`shared_ai_syllabus`, also off to start with, keeps that AI-written guess for other students too (see "Where a syllabus comes from" and "Reusing an AI guess across students" below).

Website only for now. The Android app doesn't ask for cards, so its tutor works as before.

## Where a syllabus comes from

The first one that has something is used, and the card says which:

1. The student's institute's own class or exam. Skipped while the institute is suspended.
2. RajyaRank's own. A whole class needs at least three subjects; "Class 8 Maths" needs only Maths.
3. A draft already read on an official page for another student, less than 90 days old. It is read again after 90 days, or when a newer notice for that exam is published on RajyaRank.
4. While `shared_ai_syllabus` is on: an AI-written draft kept for another student when no official page exists, less than 30 days old, and not replaced by a real official page since (see below).
5. A new draft, which takes a minute or two. The student can keep chatting.

Every draft says "AI draft: check the official notice", with its source and date. The source is shown as official only if that page was really among the search results. Otherwise it says "the AI's own knowledge".

### Reusing an AI guess across students (`shared_ai_syllabus`)

Off by default. When on, an AI-written draft (step 4 above found nothing official) is kept for the next student asking about the same exam or class, the same way an official-page draft already was — except it is always shown as source "AI", never "Official", and it goes stale sooner (30 days, not 90). A real official page, once found for that exam, always replaces a kept AI row; an AI guess never replaces a kept official one back. Asking "a fresh one" (the student has already seen this exact AI guess and wants another) writes a new draft rather than reusing either their own last draft or the shared AI row — a kept *official* row is real content, not a guess, so it is still reused even when asking fresh. Nothing about the student is ever held in the shared row. With the switch off, an AI guess is never kept, and an existing row kept from while it was on is never read back (though staff can still see and remove it in Content → Syllabus Coverage, the same as an official row).

Exam dates, fees and eligibility never come from a draft. They still follow [tutor-accuracy.md](tutor-accuracy.md).

If a draft fails, the card offers to try again, type the topics, or use a photo of the notice on My subjects.

## Checking by staff

A Content Admin or Super Admin of RajyaRank sees kept drafts at Content → Syllabus Coverage, both official and AI-written (marked "AI-written" in the list), and can mark one "Checked by RajyaRank" or remove it (permission `syllabus.moderate` — its own code, since the list is platform-wide and Super Admin otherwise holds no course/content permissions). Removing a wrong AI row is the same action as removing an official one, with the same audit log entry. Students don't wait for this.

## A checked draft as a public page

When RajyaRank has no concepts of its own for an exam, `/exams/:examId/syllabus` (AT-01's public syllabus page) falls back to that exam's checked AI draft, if one was ever kept and marked "Checked by RajyaRank" — same "AI draft, checked by RajyaRank" label, source and date as the tutor card. A checked row with no official page to cite (an AI-written one, `shared_ai_syllabus`) shows the same way but with no source link. Matched by the exam's code or either name, in either locale (`concepts.service.ts#checkedAiDraftFor`); only while `tutor_syllabus` is on. The exam must already be in RajyaRank's catalogue for this page to exist at all — an exam the tutor knows but RajyaRank never catalogued has no `/exams/:examId` to hang a page off, and this doesn't add one. `syllabus-exam-ids` (drives the sitemap) lists it the same way.

The page prefers a draft in its own language (`?locale=`), then the other one. Search engines see it only in a language with at least 10 topics (`apps/web/lib/public-syllabus.ts`, IX-03): below that, or with a draft in the other language only, the page still opens but is noindex and not in the sitemap.

## The plan

Our own code lays out the plan, with no AI: the student's topics, RajyaRank lessons they can open, one test a week when there is one, and revision at half the time. It never goes over the chosen minutes, except for a single item that is longer by itself. If the topics don't fit, the card says how many are left out and how many minutes a day would fit them.

- At most one year. Goals further away are planned a year at a time.
- Four weeks are saved at a time, then carried on from what was really done.
- "Regenerate plan" keeps the agreed last day.
- Saving topics also updates the student's everyday plan, as on My subjects.

## Goals

"I want to take UPSC one day" is saved beside the student's class, which stays as it is. The study plan doesn't change.

## Cost

A new draft costs about $0.12 (about ₹10) by estimate: it hasn't been measured with real calls. Each student gets 3 new drafts a day (`DAILY_DRAFTS`). While `fair_limits` is on, students without an institute get their plan's monthly number instead (see [student-plans.md](student-plans.md#limits)). A failed one isn't counted. Syllabuses from steps 1 to 3, and plans, cost only the chat message. Usage is counted in the daily spend figures.

## Privacy

Only the exam or class name and the board are sent for a draft. A name containing an email address or a number of six or more digits is refused. Kept drafts hold nothing about any student. Under-18s need a parent's consent, as for the tutor.

## In the code

- Tools `draft_syllabus`, `set_goal`, `build_study_plan` in `agent/tools/tool-registry.service.ts`. `POST /agent/chat` takes `cards: true` and may return `cards`.
- `agent/syllabus-draft.service.ts`, `agent/own-syllabus.ts`, `student/built-plan.ts`.
- `student/syllabus-drafts/latest`, `/:id`, `/:id/save`; `student/study-plan/built` and `/built/preview`; `admin/syllabus-library`.
- Tables `syllabus_drafts` and `syllabus_library`; new columns `study_plans.built_until`, `plan_items.test_id` and `plan_items.revision`.
- Tests: `apps/api/test/tutor-syllabus.int-spec.ts`, `e2e/tests/tutor-syllabus.spec.ts`, `built-plan.spec.ts`, `own-syllabus.spec.ts`.
- Super Admin moderation (OL-12 follow-up): permission `syllabus.moderate` in `packages/auth/src/permissions.ts`, enforced in `syllabus-library.controller.ts`.
- The public checked-draft page (OL-12 follow-up): `catalogue.controller.ts`'s `syllabus`/`syllabusExamIds`, `concepts.service.ts`'s `checkedAiDraftFor`/`syllabusExams`, `apps/web/app/[locale]/exams/[examId]/syllabus/page.tsx`. Tests: `concepts.service.spec.ts`, `apps/api/test/public-checked-syllabus.int-spec.ts`.
- Reusing an AI guess (`shared_ai_syllabus`): switch in `packages/contracts/src/feature-flags.ts`; `syllabus_library.source` column (`OFFICIAL`/`AI`, migration `20270113090000_shared_ai_syllabus`) and nullable `source_title`/`source_url`; logic in `agent/syllabus-draft.service.ts`'s `fromLibrary`/`build`. Admin list: `apps/admin/components/SyllabusLibraryPanel.tsx`, `apps/admin/app/[locale]/admin/asked-exams/page.tsx`. Tests: the "shared AI syllabuses" block in `tutor-syllabus.int-spec.ts`, the AI-row case in `public-checked-syllabus.int-spec.ts` and `concepts.service.spec.ts`.
