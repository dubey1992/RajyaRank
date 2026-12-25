-- CreateEnum
CREATE TYPE "PlanExamAccess" AS ENUM ('NONE', 'ONE_EXAM', 'ALL_EXAMS');

-- AlterEnum
ALTER TYPE "ProductKind" ADD VALUE 'STUDENT_PLAN';

-- AlterTable
ALTER TABLE "parent_payment_links" ADD COLUMN     "exam_id" TEXT,
ADD COLUMN     "months" INTEGER,
ADD COLUMN     "subject" TEXT;

-- AlterTable
ALTER TABLE "student_plan_checkouts" ADD COLUMN     "exam_access" "PlanExamAccess" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "exam_id" TEXT,
ADD COLUMN     "months" INTEGER,
ADD COLUMN     "subject" TEXT;

-- AlterTable
ALTER TABLE "student_subscription_plans" ADD COLUMN     "exam_access" "PlanExamAccess" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "free_days" INTEGER,
ADD COLUMN     "price_quarterly_minor" INTEGER;

-- AlterTable
ALTER TABLE "student_subscriptions" ADD COLUMN     "exam_access" "PlanExamAccess" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "exam_id" TEXT,
ADD COLUMN     "months" INTEGER,
ADD COLUMN     "subject" TEXT;

-- CreateTable
CREATE TABLE "student_plan_purchases" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "exam_access" "PlanExamAccess" NOT NULL,
    "exam_id" TEXT,
    "subject" TEXT,
    "parent_link_id" TEXT,
    "queued_at" TIMESTAMP(3),
    "applied_at" TIMESTAMP(3),
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "refunded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_plan_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_plan_purchases_order_id_key" ON "student_plan_purchases"("order_id");

-- CreateIndex
CREATE INDEX "student_plan_purchases_user_id_queued_at_idx" ON "student_plan_purchases"("user_id", "queued_at");

-- CreateIndex
CREATE INDEX "student_plan_purchases_parent_link_id_idx" ON "student_plan_purchases"("parent_link_id");

-- CreateIndex
CREATE INDEX "student_subscriptions_current_period_end_idx" ON "student_subscriptions"("current_period_end");

-- AddForeignKey
ALTER TABLE "student_subscriptions" ADD CONSTRAINT "student_subscriptions_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_plan_purchases" ADD CONSTRAINT "student_plan_purchases_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_plan_purchases" ADD CONSTRAINT "student_plan_purchases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_plan_purchases" ADD CONSTRAINT "student_plan_purchases_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "student_subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_plan_purchases" ADD CONSTRAINT "student_plan_purchases_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_plan_purchases" ADD CONSTRAINT "student_plan_purchases_parent_link_id_fkey" FOREIGN KEY ("parent_link_id") REFERENCES "parent_payment_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- What each plan includes and its 3-month price. Today's prices, trial and
-- limits don't change here, and nothing uses these until the switch is on.
UPDATE "student_subscription_plans" SET "exam_access" = 'ONE_EXAM', "price_quarterly_minor" = 54900 WHERE "code" = 'SUBJECT';
UPDATE "student_subscription_plans" SET "exam_access" = 'ALL_EXAMS', "price_quarterly_minor" = 139900 WHERE "code" = 'CLASS';
UPDATE "student_subscription_plans" SET "exam_access" = 'ALL_EXAMS', "price_quarterly_minor" = 219900 WHERE "code" = 'FAMILY';
UPDATE "student_subscription_plans" SET "price_quarterly_minor" = 27900 WHERE "code" = 'EARLY_YEARS';
UPDATE "student_subscription_plans" SET "free_days" = 30 WHERE "code" = 'FREE';
