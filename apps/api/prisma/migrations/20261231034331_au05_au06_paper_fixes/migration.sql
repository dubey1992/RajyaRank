-- AlterTable
ALTER TABLE "student_subscription_plans" ADD COLUMN     "papers_marked_per_day" INTEGER,
ADD COLUMN     "written_answers_per_day" INTEGER;

-- AlterTable
ALTER TABLE "student_written_answers" ADD COLUMN     "answer_image_asset_id2" TEXT,
ADD COLUMN     "marking_started_at" TIMESTAMP(3);
