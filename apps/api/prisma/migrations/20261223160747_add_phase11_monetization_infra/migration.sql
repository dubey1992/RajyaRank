-- CreateEnum
CREATE TYPE "AiCreditTransactionKind" AS ENUM ('CREDIT', 'DEBIT');

-- AlterEnum
ALTER TYPE "ProductKind" ADD VALUE 'AI_CREDIT_PACK';

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "ai_credit_amount" INTEGER;

-- AlterTable
ALTER TABLE "subscription_plans" ADD COLUMN     "ai_credits_monthly" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "student_subscription_plans" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name_hi" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "price_monthly_minor" INTEGER NOT NULL,
    "price_annual_minor" INTEGER,
    "daily_tutor_question_cap" INTEGER,
    "trial_days" INTEGER,
    "max_children" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_subscriptions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
    "razorpay_subscription_id" TEXT,
    "current_period_start" TIMESTAMP(3),
    "current_period_end" TIMESTAMP(3),
    "trial_ends_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_ai_credit_ledgers" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "auto_top_up_enabled" BOOLEAN NOT NULL DEFAULT false,
    "auto_top_up_pack_product_id" TEXT,
    "assistant_paused" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "org_ai_credit_ledgers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_credit_transactions" (
    "id" TEXT NOT NULL,
    "ledger_id" TEXT NOT NULL,
    "kind" "AiCreditTransactionKind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "action" TEXT,
    "batch_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_credit_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_subscription_plans_code_key" ON "student_subscription_plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "student_subscriptions_user_id_key" ON "student_subscriptions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_subscriptions_razorpay_subscription_id_key" ON "student_subscriptions"("razorpay_subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "org_ai_credit_ledgers_org_id_key" ON "org_ai_credit_ledgers"("org_id");

-- CreateIndex
CREATE INDEX "ai_credit_transactions_ledger_id_created_at_idx" ON "ai_credit_transactions"("ledger_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_credit_transactions_ledger_id_action_idx" ON "ai_credit_transactions"("ledger_id", "action");

-- CreateIndex
CREATE INDEX "ai_credit_transactions_ledger_id_batch_id_idx" ON "ai_credit_transactions"("ledger_id", "batch_id");

-- AddForeignKey
ALTER TABLE "student_subscriptions" ADD CONSTRAINT "student_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_subscriptions" ADD CONSTRAINT "student_subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "student_subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_ai_credit_ledgers" ADD CONSTRAINT "org_ai_credit_ledgers_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_credit_transactions" ADD CONSTRAINT "ai_credit_transactions_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "org_ai_credit_ledgers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
