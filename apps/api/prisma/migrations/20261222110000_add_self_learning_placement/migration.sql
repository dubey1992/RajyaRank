-- CreateEnum
CREATE TYPE "LearningGoal" AS ENUM ('EXAM_PREP', 'SELF_LEARNING');

-- CreateEnum
CREATE TYPE "PlacementStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'EVALUATED');

-- AlterTable
ALTER TABLE "courses" ADD COLUMN "class_level" INTEGER;

-- AlterTable
ALTER TABLE "topics" ADD COLUMN "strand" TEXT;

-- AlterTable
ALTER TABLE "student_profiles" ADD COLUMN "learning_goal" "LearningGoal";

-- CreateIndex
CREATE INDEX "topics_strand_idx" ON "topics"("strand");

-- CreateTable
CREATE TABLE "placement_attempts" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "exam_id" TEXT NOT NULL,
    "status" "PlacementStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "submitted_at" TIMESTAMP(3),
    "result_summary" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "placement_answers" (
    "id" TEXT NOT NULL,
    "placement_attempt_id" TEXT NOT NULL,
    "question_version_id" TEXT NOT NULL,
    "response" JSONB,
    "is_correct" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_path_topics" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "topic_id" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "status" "ProgressStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "source" TEXT NOT NULL DEFAULT 'PLACEMENT',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "learning_path_topics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "placement_attempts_student_id_status_idx" ON "placement_attempts"("student_id", "status");

-- CreateIndex
CREATE INDEX "placement_answers_placement_attempt_id_idx" ON "placement_answers"("placement_attempt_id");

-- CreateIndex
CREATE UNIQUE INDEX "placement_answers_placement_attempt_id_question_version_id_key" ON "placement_answers"("placement_attempt_id", "question_version_id");

-- CreateIndex
CREATE INDEX "learning_path_topics_student_id_sequence_idx" ON "learning_path_topics"("student_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "learning_path_topics_student_id_topic_id_key" ON "learning_path_topics"("student_id", "topic_id");

-- AddForeignKey
ALTER TABLE "placement_attempts" ADD CONSTRAINT "placement_attempts_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_attempts" ADD CONSTRAINT "placement_attempts_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_answers" ADD CONSTRAINT "placement_answers_placement_attempt_id_fkey" FOREIGN KEY ("placement_attempt_id") REFERENCES "placement_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_answers" ADD CONSTRAINT "placement_answers_question_version_id_fkey" FOREIGN KEY ("question_version_id") REFERENCES "question_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_path_topics" ADD CONSTRAINT "learning_path_topics_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_path_topics" ADD CONSTRAINT "learning_path_topics_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
