-- AlterTable
ALTER TABLE "personal_quiz_questions" ADD COLUMN     "difficulty" TEXT,
ADD COLUMN     "topic_label" TEXT;

-- AlterTable
ALTER TABLE "personal_quizzes" ADD COLUMN     "duration_minutes" INTEGER,
ADD COLUMN     "made_by_ai" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "student_subscription_plans" ADD COLUMN     "ai_test_max_questions" INTEGER,
ADD COLUMN     "ai_tests_per_day" INTEGER;
