-- CreateTable
CREATE TABLE "ai_spend_days" (
    "day" TEXT NOT NULL,
    "spent_usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "alert_80_at" TIMESTAMP(3),
    "alert_100_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_spend_days_pkey" PRIMARY KEY ("day")
);

-- CreateTable
CREATE TABLE "tutor_ops" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "daily_limit_usd" INTEGER NOT NULL DEFAULT 20,
    "health_claimed_at" TIMESTAMP(3),
    "health_checked_at" TIMESTAMP(3),
    "health_ok" BOOLEAN,
    "health_error" TEXT,
    "fail_alerted_at" TIMESTAMP(3),

    CONSTRAINT "tutor_ops_pkey" PRIMARY KEY ("id")
);

