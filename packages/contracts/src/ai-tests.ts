import { z } from 'zod';

/**
 * AU-01: the AI test maker. From My subjects, a student picks a topic, a
 * chapter, a subject or their whole syllabus, and a size — the tutor writes
 * a timed test and saves it as an ordinary PersonalQuiz (so it shows up in
 * My tests / My practice tests like any other). Behind the `ai_tests`
 * switch (off by default) and the plan's own `aiTestsPerDay`/
 * `aiTestMaxQuestions` limits — see StudentSubscriptionPlan in schema.prisma.
 */
export const AI_TEST_SIZES = [10, 25, 50, 100] as const;
export type AiTestSize = (typeof AI_TEST_SIZES)[number];
export const aiTestSizeSchema = z.union([z.literal(10), z.literal(25), z.literal(50), z.literal(100)]);

export const aiTestScopeSchema = z.enum(['topic', 'chapter', 'subject', 'syllabus']);
export type AiTestScope = z.infer<typeof aiTestScopeSchema>;

export const generateAiTestSchema = z
  .object({
    scope: aiTestScopeSchema,
    /** Required, and only meaningful, for its own scope. */
    customTopicId: z.guid().optional(),
    moduleName: z.string().trim().min(1).max(200).optional(),
    subject: z.string().trim().min(1).max(200).optional(),
    size: aiTestSizeSchema,
    locale: z.enum(['hi', 'en']),
  })
  .strict()
  .refine((d) => d.scope !== 'topic' || !!d.customTopicId, { message: 'Pick a topic.', path: ['customTopicId'] })
  .refine((d) => d.scope !== 'chapter' || !!d.moduleName, { message: 'Pick a chapter.', path: ['moduleName'] })
  .refine((d) => d.scope !== 'subject' || !!d.subject, { message: 'Pick a subject.', path: ['subject'] });
export type GenerateAiTest = z.infer<typeof generateAiTestSchema>;

/** What "Make a test" shows before the student starts: today's usage against
 *  their plan's own daily cap, and the biggest size their plan allows. */
export interface AiTestLimitsView {
  usedToday: number;
  /** Null = unlimited tests a day. */
  dailyCap: number | null;
  /** The largest of AI_TEST_SIZES this plan's own cap allows. */
  maxQuestions: number;
}
