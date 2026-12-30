# Topic sessions

A student who opens a topic learns it and practises it in one place, in four steps: **Learn, Examples, Practice, Check**. Before this, a topic opened an empty chat.

## Switch

`topic_sessions`, off to start with, in admin portal → Platform → Feature Switches. It also needs `self_learning`, and `my_subjects` for a student's own topics. With it off, the old session page and all links are as before.

Website only for now.

## Where it opens from

My subjects, Study plan, the self-learning path, and re-tests on the Revision page. Opening a session without choosing a topic takes the next one from today's plan.

## The four steps

1. **Learn.** A short explanation at the student's class and board. If RajyaRank (or the student's institute) has a published lesson on the topic that the student can open, it is shown first and the tutor follows it. If not, the page says "This explanation is from the AI tutor. Check it with your textbook."
2. **Examples.** Two or three, worked step by step.
3. **Practice.** Three to five questions with explanations. They are saved as the student's own practice test and never enter the question bank.
4. **Check.** One or two questions. All right: the topic is done, and ticked in the plan. Any wrong: it comes back for a re-test 3 days later, then at 10 days, on the same schedule as mistakes in tests.

The wording follows the class: very few words and three large options up to Class 2, simple words up to Class 5.

"Ask a RajyaRank expert" is always on the page. Students of an institute see "Ask your teacher".

## What it uses

- Learn and Examples together take one of the student's daily tutor questions. Practice and Check take another. Checking again with new questions takes one more.
- What was written is kept for each language, so coming back is free.
- If the tutor fails, the question is given back.
- Questions are written by the everyday model, which solves each one before writing the options. To use the stronger model, change `topic_questions` in `agent/models.ts`.

## Privacy

The topic, subject, class and board are sent to Claude, with a summary of the lesson if there is one. No name is sent. A topic name with an email address or a long number is refused. Under-18s need a parent's consent, as for the tutor.

## Reusing content across students (shared_topic_lessons)

`shared_topic_lessons`, off to start with. For an **official topic only** (never a student-typed
custom topic), once one student's Learn/Examples or checked Practice/Check questions are written for a
given topic, language, class mode, level and lesson (if any), the next student who reaches the exact
same combination is served the same content straight away — no Claude call, still spending one of their
daily questions as usual. A question already asked of a given student is never repeated to them even
from the shared store. Institute and paid-lesson content is keyed by the student's own resolved lesson,
so a student without access to a paid lesson can never be served another student's paid-lesson content;
an institute student can still read shared content like anyone else, but their own sessions are never
fed back into the shared store (same rule as the AI-made question bank, AU-03). Only question sets where
every question passed the answer checker are shared, and only when the student has no adaptive-mastery
hint yet. Shared rows expire after 180 days; Super Admin can see and remove any shared lesson or question
set from Platform → Syllabus Coverage, with an audit log entry. With the switch off, every session is
written fresh, exactly as before this change.

## In the code

- `agent/topic-session.service.ts` and `.controller.ts`: `POST student/topic-sessions`, `GET /:id`, `POST /:id/write`, `POST /:id/answers`.
- `agent/shared-topic-content.service.ts` and `.controller.ts`: the shared-content cache and its admin moderation API (`GET`/`DELETE admin/shared-topic-content/lessons[/:id]`, `.../question-sets[/:id]`).
- Web: `components/TopicSession.tsx`, `lib/topic-session.ts`. Admin: `components/SharedTopicContentPanel.tsx`, on the Syllabus Coverage page.
- Tables `topic_sessions`, `shared_topic_lessons`, `shared_topic_question_sets`; `mistake_retests` rows can now belong to a session (`topic_session_id`) instead of a test answer.
- Tests: `apps/api/test/topic-sessions.int-spec.ts`, `apps/api/test/shared-topic-content.int-spec.ts`, `e2e/tests/topic-session.spec.ts`.
