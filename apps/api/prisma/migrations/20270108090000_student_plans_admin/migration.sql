-- One student plan, part 3. Only adds. How many tutor questions a student asked
-- each day and what they cost, never what was asked.
CREATE TABLE "tutor_usage_days" (
    "user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "questions" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "tutor_usage_days_pkey" PRIMARY KEY ("user_id", "day")
);

CREATE INDEX "tutor_usage_days_day_idx" ON "tutor_usage_days"("day");

ALTER TABLE "tutor_usage_days" ADD CONSTRAINT "tutor_usage_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The parent pressed "Not now".
ALTER TABLE "parent_payment_links" ADD COLUMN "declined_at" TIMESTAMP(3);
