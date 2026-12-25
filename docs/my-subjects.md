# My subjects

A student's own syllabus: subjects, then chapters, then topics. The study plan and the self-learning path both use it. On the website it is at `/my-subjects`. In the Android app it is the study plan's topics screen.

| Add by | What happens |
|---|---|
| Type | One topic on each line, with an optional subject and chapter |
| Say | The browser or phone turns speech into text in the same box. Nothing is saved until the student presses Add |
| Photo (website) | RajyaRank AI Tutor reads a syllabus, contents page or homework and suggests topics. The student ticks, edits and saves |
| RajyaRank AI Tutor (website) | The student asks for a syllabus, looks through the card and saves it. See [tutor-syllabus-and-plan.md](tutor-syllabus-and-plan.md) |

A topic with the same name as a RajyaRank topic in the student's class or exam is linked to it, so its lesson opens from the plan. Topics a student already has are skipped.

## Switches (Super Admin, both off by default)

- **My subjects** (`my_subjects`): off means the page is hidden, photos aren't read and only 3 topics can be added free, as before. Topics already added are kept.
- **Voice typing** (`voice_typing`): the Say button.

A photo also needs RajyaRank AI Tutor to be on, with a key set. While it isn't available, typing still works.

## Privacy

- **Photos:** checked to be a real JPEG, stripped of location and other hidden details, held only in memory while they are read, and never saved. The photo itself is sent to Anthropic, so the page asks for a photo of the page only.
- **Answers:** the model is told to leave out names, phone numbers and addresses. Anything with 10 or more digits is dropped.
- **Under 18:** a parent must agree before a photo is read, as for the tutor. Typing doesn't wait. See [parent-consent.md](parent-consent.md).
- **Voice:** RajyaRank never receives the sound, but the browser or phone may send it to its maker, such as Google or Apple. The page says so. That is why voice has its own switch.

## Cost

Reading one photo counts as one question to RajyaRank AI Tutor: the same daily limit, institute credits and usage records.

## In the code

- `GET /student/my-subjects`, `POST /student/my-subjects/topics`, `POST /student/my-subjects/read-photo`. Editing and removing use the study plan's topic endpoints.
- Topics are rows in `custom_topics`, with the new columns `subject`, `class_level`, `board`, `source` and `topic_id`.
- Up to 1,000 topics a student, 200 in one save, 5 MB a photo.
- Tests: `apps/api/test/my-subjects.int-spec.ts`, `apps/api/src/agent/syllabus-photo.service.spec.ts`, `e2e/tests/my-subjects.spec.ts`. Walkthrough with pictures: `e2e/ol03-my-subjects-demo.mjs`.

## Known limits

- The Android app can type and say topics, but not photograph them yet.
- Firefox has no speech recognition, so the Say button isn't shown there.
- A match needs the same words, in any order. "Fractions" and "Introduction to fractions" are not linked.
