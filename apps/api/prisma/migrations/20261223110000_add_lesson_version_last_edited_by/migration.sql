-- Self-approval fix (Batches/Attendance fix-note, item 1): approve() needs to
-- know who last touched the content, not just who created it. Additive, nullable.

-- AlterTable
ALTER TABLE "lesson_versions"
  ADD COLUMN "last_edited_by" TEXT;
