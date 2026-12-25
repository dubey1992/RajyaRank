import type { ApiEnv } from '@rajyarank/config/env';

/** Which model does each job (OL-13). The two model names are settings:
 *  ANTHROPIC_AGENT_MODEL (everyday) and ANTHROPIC_STRONG_MODEL (strong). */
const JOBS = {
  chat: 'everyday',
  syllabus_photo: 'everyday',
  health_check: 'everyday',
  check_this: 'strong',
  // Not built yet. The tasks that add them ask here, so the choice stays in one place.
  syllabus_draft: 'strong',
  study_plan: 'strong',
  answer_check: 'strong',
} as const;
export type TutorJob = keyof typeof JOBS;

export function modelFor(env: Pick<ApiEnv, 'ANTHROPIC_AGENT_MODEL' | 'ANTHROPIC_STRONG_MODEL'>, job: TutorJob): string {
  return JOBS[job] === 'strong' ? env.ANTHROPIC_STRONG_MODEL : env.ANTHROPIC_AGENT_MODEL;
}
