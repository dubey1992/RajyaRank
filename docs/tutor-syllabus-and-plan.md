# Syllabuses and study plans from the tutor

A student can ask RajyaRank AI Tutor for the syllabus of any exam or class, and for a study plan up to a date. Nobody at RajyaRank has to add anything first. The tutor shows a card. The student ticks, renames, saves, and presses **Use this plan**. The chat itself never saves topics or replaces a plan.

## Switch

`tutor_syllabus`, off to start with, in admin portal → Platform → Feature Switches. It also needs `my_subjects` to be on. Turn on `official_lookups` too, or every new syllabus comes from the AI's own knowledge and none is kept for other students.

Website only for now. The Android app doesn't ask for cards, so its tutor works as before.

## Where a syllabus comes from

The first one that has something is used, and the card says which:

1. The student's institute's own class or exam. Skipped while the institute is suspended.
2. RajyaRank's own. A whole class needs at least three subjects; "Class 8 Maths" needs only Maths.
3. A draft already read on an official page for another student, less than 90 days old. It is read again after 90 days, or when a newer notice for that exam is published on RajyaRank.
4. A new draft, which takes a minute or two. The student can keep chatting.

Every draft says "AI draft: check the official notice", with its source and date. The source is shown as official only if that page was really among the search results. Otherwise it says "the AI's own knowledge", and it isn't kept for others.

Exam dates, fees and eligibility never come from a draft. They still follow [tutor-accuracy.md](tutor-accuracy.md).

If a draft fails, the card offers to try again, type the topics, or use a photo of the notice on My subjects.

## Checking by staff

A Content Admin or Super Admin of RajyaRank sees kept drafts at Content → Syllabus Coverage and can mark one "Checked by RajyaRank" or remove it (permission `syllabus.moderate` — its own code, since the list is platform-wide and Super Admin otherwise holds no course/content permissions). Students don't wait for this.

## A checked draft as a public page

When RajyaRank has no concepts of its own for an exam, `/exams/:examId/syllabus` (AT-01's public syllabus page) falls back to that exam's checked AI draft, if one was ever kept and marked "Checked by RajyaRank" — same "AI draft, checked by RajyaRank" label, source and date as the tutor card. Matched by the exam's code or either name, in either locale (`concepts.service.ts#checkedAiDraftFor`); only while `tutor_syllabus` is on. The exam must already be in RajyaRank's catalogue for this page to exist at all — an exam the tutor knows but RajyaRank never catalogued has no `/exams/:examId` to hang a page off, and this doesn't add one. `syllabus-exam-ids` (drives the sitemap) lists it the same way.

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
