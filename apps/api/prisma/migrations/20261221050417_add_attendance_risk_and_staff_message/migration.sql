-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'STAFF_MESSAGE';

-- AlterTable
ALTER TABLE "student_risk_signals" ADD COLUMN "attendance_percent" INTEGER;
