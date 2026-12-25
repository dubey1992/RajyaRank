-- Syllabuses and study plans made by the tutor (OL-12). Only adds.
ALTER TABLE "study_plans" ADD COLUMN "built_until" TIMESTAMP(3);
ALTER TABLE "plan_items" ADD COLUMN "test_id" TEXT, ADD COLUMN "revision" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "syllabus_drafts" (
  "id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "fail_reason" TEXT,
  "source" TEXT,
  "source_name" TEXT,
  "source_url" TEXT,
  "read_at" TIMESTAMP(3),
  "checked_at" TIMESTAMP(3),
  "topics" JSONB NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "syllabus_drafts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "syllabus_drafts_student_id_created_at_idx" ON "syllabus_drafts"("student_id", "created_at");
ALTER TABLE "syllabus_drafts" ADD CONSTRAINT "syllabus_drafts_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "syllabus_library" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "source_title" TEXT NOT NULL,
  "source_url" TEXT NOT NULL,
  "topics" JSONB NOT NULL,
  "built_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "checked_at" TIMESTAMP(3),
  "checked_by_id" TEXT,
  CONSTRAINT "syllabus_library_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "syllabus_library_key_key" ON "syllabus_library"("key");
