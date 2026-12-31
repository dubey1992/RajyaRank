import type { ApiEnv } from '@rajyarank/config/env';

/** Which model does each job (OL-13). The two model names are settings:
 *  ANTHROPIC_AGENT_MODEL (everyday) and ANTHROPIC_STRONG_MODEL (strong). */
const JOBS = {
  chat: 'everyday',
  syllabus_photo: 'everyday',
  // AU-05's own paper reader — same tier as a syllabus photo; its marking
  // fallback reuses the 'answer_check' job below, not a job of its own.
  paper_reader: 'everyday',
  health_check: 'everyday',
  topic_lesson: 'everyday',
  topic_questions: 'everyday',
  // AU-01's test maker — same everyday model as a topic's own practice/check
  // questions; AU-02's own second-pass check reuses the 'answer_check' job
  // below ('strong'), via the same AnswerCheckService.
  ai_test_questions: 'everyday',
  check_this: 'strong',
  syllabus_draft: 'strong',
  // The second model pass that checks a practice or check question before
  // the student sees it (OL-13 part 3, answer-check.service.ts).
  answer_check: 'strong',
  // The AI accuracy test set, run by a Super Admin, never automatically
  // (OL-13 part 7, accuracy-set.service.ts).
  accuracy_run: 'strong',
  // AU-06's written-answer marking — same tier as answer_check: marking
  // quality against a board/exam rubric matters as much as a question check.
  written_answer_marking: 'strong',
  // AU-07's revision sheet — same everyday tier as a topic's own Learn
  // content: it only restates what was already taught, nothing to evaluate.
  revision_sheet: 'everyday',
  // AU-08's current-affairs draft — real-world facts that go out to every
  // student once published, same stronger tier as answer_check/
  // written_answer_marking.
  current_affairs_draft: 'strong',
  // AU-09's exam-notice watcher — same reasoning as current_affairs_draft:
  // a wrong exam date or deadline is far costlier than a wrong practice
  // question, so it gets the stronger model too.
  exam_notice_draft: 'strong',
} as const;
export type TutorJob = keyof typeof JOBS;

export function modelFor(env: Pick<ApiEnv, 'ANTHROPIC_AGENT_MODEL' | 'ANTHROPIC_STRONG_MODEL'>, job: TutorJob): string {
  return JOBS[job] === 'strong' ? env.ANTHROPIC_STRONG_MODEL : env.ANTHROPIC_AGENT_MODEL;
}
