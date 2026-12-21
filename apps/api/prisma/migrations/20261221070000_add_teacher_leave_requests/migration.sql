-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'TEACHER_LEAVE_REQUEST';

-- CreateEnum
CREATE TYPE "TeacherLeaveRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "teacher_leave_requests" (
    "id" TEXT NOT NULL,
    "teacher_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "TeacherLeaveRequestStatus" NOT NULL DEFAULT 'PENDING',
    "substitute_teacher_id" TEXT,
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "teacher_leave_requests_teacher_id_idx" ON "teacher_leave_requests"("teacher_id");

-- CreateIndex
CREATE INDEX "teacher_leave_requests_session_id_idx" ON "teacher_leave_requests"("session_id");

-- CreateIndex
CREATE INDEX "teacher_leave_requests_status_idx" ON "teacher_leave_requests"("status");

-- AddForeignKey
ALTER TABLE "teacher_leave_requests" ADD CONSTRAINT "teacher_leave_requests_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_leave_requests" ADD CONSTRAINT "teacher_leave_requests_substitute_teacher_id_fkey" FOREIGN KEY ("substitute_teacher_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_leave_requests" ADD CONSTRAINT "teacher_leave_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_leave_requests" ADD CONSTRAINT "teacher_leave_requests_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "batch_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
