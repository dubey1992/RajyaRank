-- Batches/Attendance fix-note item 7d: alert the Head 2+ hours after a
-- session ends with no attendance marked. New enum value only — kept in its
-- own migration since Postgres won't let a value be used in the same
-- transaction that adds it.

-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'UNMARKED_ATTENDANCE_ALERT';
