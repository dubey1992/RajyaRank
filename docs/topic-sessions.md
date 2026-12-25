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

## In the code

- `agent/topic-session.service.ts` and `.controller.ts`: `POST student/topic-sessions`, `GET /:id`, `POST /:id/write`, `POST /:id/answers`.
- Web: `components/TopicSession.tsx`, `lib/topic-session.ts`.
- Table `topic_sessions`; `mistake_retests` rows can now belong to a session (`topic_session_id`) instead of a test answer.
- Tests: `apps/api/test/topic-sessions.int-spec.ts`, `e2e/tests/topic-session.spec.ts`.
