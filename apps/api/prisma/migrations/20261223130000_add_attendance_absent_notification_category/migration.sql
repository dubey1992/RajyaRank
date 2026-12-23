-- Batches/Attendance fix-note item 4: notify a student the moment they're
-- marked ABSENT (see AttendanceService#mark). New enum value only — kept in
-- its own migration since Postgres won't let a value be used in the same
-- transaction that adds it.

-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'ATTENDANCE_ABSENT';
