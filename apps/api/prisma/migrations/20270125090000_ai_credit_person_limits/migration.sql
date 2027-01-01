-- CreateTable
CREATE TABLE "ai_credit_limits" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "user_id" TEXT,
    "batch_id" TEXT,
    "monthly_limit" INTEGER,
    "off_at" TIMESTAMP(3),
    "off_reason" TEXT,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_credit_limits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_credit_person_notices" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_credit_person_notices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_limits_org_id_user_id_key" ON "ai_credit_limits"("org_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_limits_org_id_batch_id_key" ON "ai_credit_limits"("org_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_person_notices_org_id_user_id_kind_period_key" ON "ai_credit_person_notices"("org_id", "user_id", "kind", "period");

-- AddForeignKey
ALTER TABLE "ai_credit_limits" ADD CONSTRAINT "ai_credit_limits_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_credit_limits" ADD CONSTRAINT "ai_credit_limits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_credit_limits" ADD CONSTRAINT "ai_credit_limits_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One row is for a person or for a batch, never both.
ALTER TABLE "ai_credit_limits" ADD CONSTRAINT "ai_credit_limits_one_target" CHECK (("user_id" IS NULL) <> ("batch_id" IS NULL));
