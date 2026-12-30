-- AlterTable
ALTER TABLE "student_paper_attempts" ADD COLUMN     "mark_notes" JSONB,
ADD COLUMN     "marked_by_ai" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "student_papers" ADD COLUMN     "questions" JSONB;
