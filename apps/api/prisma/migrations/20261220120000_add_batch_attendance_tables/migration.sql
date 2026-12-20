-- Batch, schedule, membership, attendance (batch/attendance/teacher-management
-- initiative, Phase 1). Purely additive: new enums, new nullable/defaulted
-- columns on the existing "batches" table, and four new tables. No existing
-- row loses data and no existing column changes type.

-- CreateEnum
CREATE TYPE "BatchMode" AS ENUM ('OFFLINE', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('DRAFT', 'ADMISSIONS_OPEN', 'RUNNING', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BatchMembershipStatus" AS ENUM ('ACTIVE', 'WAITLISTED', 'REMOVED');

-- CreateEnum
CREATE TYPE "BatchMembershipMethod" AS ENUM ('MANUAL', 'CSV', 'CODE', 'SMART_RULE', 'MOVED');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'LEAVE');

-- CreateEnum
CREATE TYPE "AttendanceSource" AS ENUM ('MANUAL', 'LIVE_CLASS', 'TEST');

-- AlterTable
ALTER TABLE "batches" ADD COLUMN     "capacity" INTEGER,
ADD COLUMN     "join_code" TEXT,
ADD COLUMN     "language" "ContentLanguage",
ADD COLUMN     "mode" "BatchMode" NOT NULL DEFAULT 'OFFLINE',
ADD COLUMN     "org_id" TEXT,
ADD COLUMN     "room" TEXT,
ADD COLUMN     "status" "BatchStatus" NOT NULL DEFAULT 'DRAFT';

-- CreateTable
CREATE TABLE "batch_schedules" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "start_minute" INTEGER NOT NULL,
    "end_minute" INTEGER NOT NULL,
    "subject_id" TEXT,
    "teacher_id" TEXT,
    "room" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "batch_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_memberships" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "status" "BatchMembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "method" "BatchMembershipMethod" NOT NULL DEFAULT 'MANUAL',
    "note" TEXT,
    "added_by" TEXT,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMP(3),

    CONSTRAINT "batch_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_sessions" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "schedule_id" TEXT,
    "subject_id" TEXT,
    "teacher_id" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "cancel_reason" TEXT,
    "topic_covered_hi" TEXT,
    "topic_covered_en" TEXT,
    "homework_hi" TEXT,
    "homework_en" TEXT,
    "note_file_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "batch_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "source" "AttendanceSource" NOT NULL DEFAULT 'MANUAL',
    "note" TEXT,
    "marked_by" TEXT,
    "marked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "batch_schedules_batch_id_idx" ON "batch_schedules"("batch_id");

-- CreateIndex
CREATE INDEX "batch_schedules_teacher_id_day_of_week_idx" ON "batch_schedules"("teacher_id", "day_of_week");

-- CreateIndex
CREATE INDEX "batch_memberships_student_id_idx" ON "batch_memberships"("student_id");

-- CreateIndex
CREATE INDEX "batch_memberships_batch_id_status_idx" ON "batch_memberships"("batch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "batch_memberships_batch_id_student_id_key" ON "batch_memberships"("batch_id", "student_id");

-- CreateIndex
CREATE INDEX "batch_sessions_batch_id_starts_at_idx" ON "batch_sessions"("batch_id", "starts_at");

-- CreateIndex
CREATE INDEX "batch_sessions_teacher_id_starts_at_idx" ON "batch_sessions"("teacher_id", "starts_at");

-- CreateIndex
CREATE INDEX "attendance_records_student_id_idx" ON "attendance_records"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_session_id_student_id_key" ON "attendance_records"("session_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "batches_join_code_key" ON "batches"("join_code");

-- CreateIndex
CREATE INDEX "batches_org_id_status_idx" ON "batches"("org_id", "status");

-- AddForeignKey
ALTER TABLE "batch_schedules" ADD CONSTRAINT "batch_schedules_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_schedules" ADD CONSTRAINT "batch_schedules_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_schedules" ADD CONSTRAINT "batch_schedules_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_memberships" ADD CONSTRAINT "batch_memberships_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_memberships" ADD CONSTRAINT "batch_memberships_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_sessions" ADD CONSTRAINT "batch_sessions_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_sessions" ADD CONSTRAINT "batch_sessions_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "batch_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_sessions" ADD CONSTRAINT "batch_sessions_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_sessions" ADD CONSTRAINT "batch_sessions_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "batch_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
