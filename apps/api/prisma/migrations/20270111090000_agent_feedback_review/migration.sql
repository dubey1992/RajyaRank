-- OL-13 part 6: "This looks wrong" on every tutor answer. Turns the existing
-- (unused) agent_feedback table into a weekly Super Admin review queue, and
-- makes one report per message replace an earlier one rather than pile up.
-- CreateEnum
CREATE TYPE "AgentFeedbackStatus" AS ENUM ('OPEN', 'REVIEWED');

-- AlterTable
ALTER TABLE "agent_feedback" ADD COLUMN "status" "AgentFeedbackStatus" NOT NULL DEFAULT 'OPEN';
ALTER TABLE "agent_feedback" ADD COLUMN "reviewed_at" TIMESTAMP(3);
ALTER TABLE "agent_feedback" ADD COLUMN "reviewed_by_user_id" TEXT;
ALTER TABLE "agent_feedback" ADD COLUMN "added_to_test_set" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "agent_feedback_message_id_key" ON "agent_feedback"("message_id");
CREATE INDEX "agent_feedback_status_idx" ON "agent_feedback"("status");
