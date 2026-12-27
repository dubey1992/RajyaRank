import { modelFor } from './models';

it('takes both model names from the settings', () => {
  const env = { ANTHROPIC_AGENT_MODEL: 'everyday-model', ANTHROPIC_STRONG_MODEL: 'strong-model' };
  expect((['chat', 'syllabus_photo', 'health_check', 'topic_lesson', 'topic_questions'] as const).map((j) => modelFor(env, j))).toEqual(Array(5).fill('everyday-model'));
  expect((['check_this', 'syllabus_draft', 'answer_check', 'accuracy_run'] as const).map((j) => modelFor(env, j))).toEqual(Array(4).fill('strong-model'));
});
