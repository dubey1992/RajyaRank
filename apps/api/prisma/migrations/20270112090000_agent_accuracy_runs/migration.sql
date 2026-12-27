-- OL-13 part 7: one row per real run of the AI accuracy test set.
-- CreateTable
CREATE TABLE "agent_accuracy_runs" (
    "id" TEXT NOT NULL,
    "run_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cases_run" INTEGER NOT NULL,
    "maths_science_score" DOUBLE PRECISION NOT NULL,
    "exam_fact_score" DOUBLE PRECISION NOT NULL,
    "syllabus_draft_score" DOUBLE PRECISION NOT NULL,
    "triggered_by_user_id" TEXT NOT NULL,

    CONSTRAINT "agent_accuracy_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_accuracy_runs_run_at_idx" ON "agent_accuracy_runs"("run_at");
