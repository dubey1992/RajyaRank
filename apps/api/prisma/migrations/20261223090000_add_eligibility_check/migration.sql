-- "Am I eligible?" job check (Phase 10) — additive, nullable/empty-default
-- columns only, zero impact on existing rows.

-- AlterTable
ALTER TABLE "official_notices"
  ADD COLUMN "min_age" INTEGER,
  ADD COLUMN "max_age" INTEGER,
  ADD COLUMN "eligible_qualifications" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "eligible_categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "student_profiles"
  ADD COLUMN "category" TEXT;
