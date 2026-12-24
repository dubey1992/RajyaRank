-- CreateEnum
CREATE TYPE "MistakeRetestStage" AS ENUM ('DAY_3', 'DAY_10', 'DONE');

-- CreateTable
CREATE TABLE "mistake_retests" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "attempt_answer_id" TEXT NOT NULL,
    "concept_ids" TEXT[],
    "mistake_type" "MistakeType" NOT NULL,
    "wrong_at" TIMESTAMP(3) NOT NULL,
    "stage" "MistakeRetestStage" NOT NULL DEFAULT 'DAY_3',
    "next_due_at" TIMESTAMP(3) NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mistake_retests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mistake_retests_attempt_answer_id_key" ON "mistake_retests"("attempt_answer_id");

-- CreateIndex
CREATE INDEX "mistake_retests_student_id_stage_next_due_at_idx" ON "mistake_retests"("student_id", "stage", "next_due_at");

-- AddForeignKey
ALTER TABLE "mistake_retests" ADD CONSTRAINT "mistake_retests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mistake_retests" ADD CONSTRAINT "mistake_retests_attempt_answer_id_fkey" FOREIGN KEY ("attempt_answer_id") REFERENCES "attempt_answers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
