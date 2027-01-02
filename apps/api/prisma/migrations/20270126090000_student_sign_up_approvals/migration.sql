-- Approval of new student sign-ups. Additive only. No row means the student
-- doesn't need approval, so nobody who already has an account gets one.
CREATE TYPE "SignUpApprovalStatus" AS ENUM ('WAITING', 'APPROVED', 'REJECTED');
CREATE TYPE "SignUpApprovalHow" AS ENUM ('ADMIN', 'INSTITUTE', 'INSTITUTE_LINK', 'SWITCH_OFF');

CREATE TABLE "student_sign_up_approvals" (
    "user_id" TEXT NOT NULL,
    "status" "SignUpApprovalStatus" NOT NULL DEFAULT 'WAITING',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contact_phone" TEXT,
    "decided_at" TIMESTAMP(3),
    "decided_by" TEXT,
    "decided_how" "SignUpApprovalHow",
    "note" TEXT,

    CONSTRAINT "student_sign_up_approvals_pkey" PRIMARY KEY ("user_id")
);

CREATE INDEX "student_sign_up_approvals_status_requested_at_idx" ON "student_sign_up_approvals"("status", "requested_at");

ALTER TABLE "student_sign_up_approvals" ADD CONSTRAINT "student_sign_up_approvals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
