-- CreateEnum
CREATE TYPE "ClientLatencyKind" AS ENUM ('SIGNUP', 'TUTOR_FIRST_ANSWER');

-- CreateTable
CREATE TABLE "client_latency_days" (
    "day" TEXT NOT NULL,
    "kind" "ClientLatencyKind" NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "total_ms" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "client_latency_days_pkey" PRIMARY KEY ("day","kind")
);

-- CreateTable
CREATE TABLE "client_error_days" (
    "day" TEXT NOT NULL,
    "screen" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "client_error_days_pkey" PRIMARY KEY ("day","screen")
);
