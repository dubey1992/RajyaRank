-- An institute's suggested changes to RajyaRank's own (shared) courses.
-- CreateEnum
CREATE TYPE "CourseChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- CreateTable
CREATE TABLE "course_change_requests" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "requested_by" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "status" "CourseChangeStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "reply" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "course_change_requests_status_created_at_idx" ON "course_change_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "course_change_requests_course_id_org_id_status_idx" ON "course_change_requests"("course_id", "org_id", "status");

-- AddForeignKey
ALTER TABLE "course_change_requests" ADD CONSTRAINT "course_change_requests_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_change_requests" ADD CONSTRAINT "course_change_requests_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
