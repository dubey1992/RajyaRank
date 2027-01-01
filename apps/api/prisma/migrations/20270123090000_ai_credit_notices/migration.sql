-- CreateTable
CREATE TABLE "ai_credit_alerts" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_credit_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_credit_statements" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "opening" INTEGER NOT NULL,
    "granted" INTEGER NOT NULL,
    "topped_up" INTEGER NOT NULL,
    "other_added" INTEGER NOT NULL,
    "used" INTEGER NOT NULL,
    "closing" INTEGER NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_credit_statements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_alerts_org_id_month_threshold_key" ON "ai_credit_alerts"("org_id", "month", "threshold");

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_statements_org_id_month_key" ON "ai_credit_statements"("org_id", "month");

-- AddForeignKey
ALTER TABLE "ai_credit_alerts" ADD CONSTRAINT "ai_credit_alerts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_credit_statements" ADD CONSTRAINT "ai_credit_statements_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
