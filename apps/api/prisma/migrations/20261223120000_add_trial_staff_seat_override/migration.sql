-- Batches/Attendance fix-note item 3: Super Admin override of a trial
-- institution's staff seat cap, attributable and auto-expiring with the
-- trial itself (enforced only while status = 'TRIAL', see
-- InvitationsService.create). Additive, all nullable.

-- AlterTable
ALTER TABLE "organization_subscriptions"
  ADD COLUMN "trial_staff_seat_override" INTEGER,
  ADD COLUMN "override_reason" TEXT,
  ADD COLUMN "override_set_by" TEXT,
  ADD COLUMN "override_set_at" TIMESTAMP(3);
