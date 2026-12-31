-- AU-10 "Daily coach": the student's own weekly progress digest. New enum
-- value only — kept in its own migration since Postgres won't let a value
-- be used in the same transaction that adds it.

-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'WEEKLY_REPORT';
