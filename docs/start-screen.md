# The start screen

A new student's first page: "What do you want to do?" It replaces the old self-learning and exam onboarding pages while the switch **Simple start, every class open** (`simple_start`, off by default) is on. With the switch off, the old pages come back unchanged and answers already given are kept.

| Choice | What we ask | Where they go |
|---|---|---|
| Study my school subjects | Class (Nursery to 12, or college), board, date of birth | "What's next?" |
| Prepare for an exam | An exam from the list or one they type, date of birth | "What's next?" |
| Just ask a doubt | Date of birth, unless we have it | RajyaRank AI Tutor |

Every step can be skipped. Skipping saves no answers and opens the dashboard. Everything can be changed later from Profile.

- **Every class can be picked**, with or without RajyaRank content.
- **Board** is CBSE unless the student changes it. RajyaRank's own class is attached only for CBSE.
- **The placement test** is optional and is offered only when the class is ready: at least 2 published questions in every topic and 20 in all.
- **A class and an exam goal can sit side by side.**

## Date of birth

Every path asks for it, so the under-18 rules reach exam students too: a parent agrees before RajyaRank AI Tutor answers, a parent pays, and there is no ad tracking. See [parent-consent.md](parent-consent.md).

Someone who skipped, or joined earlier, has no date of birth. When `tutor_parent_consent` is also on, the website asks them once before the tutor opens. Until we know, they get no ad tracking.

## In the code

- `GET /student/start` returns the saved answers. `POST /student/start` saves them and is refused while the switch is off. Skip is `POST /student/onboarding/skip`.
- Answers are in `student_profiles`: `class_level`, `board`, `college_course`, `date_of_birth`.
- Tests: `apps/api/test/student-start.int-spec.ts`, `e2e/tests/student-start.spec.ts`. Walkthrough with pictures: `e2e/ol02-start-demo.mjs`.

## Known limits

- A syllabus can be photographed only while the switch **My subjects** is on. See [my-subjects.md](my-subjects.md).
- The Android app keeps its old first page and doesn't ask for a date of birth.
- Students can add 3 topics of their own free while **My subjects** is off.
- After a placement test, the study plan shows the test's topics and not the student's own. Starting one also replaces an exam goal.
