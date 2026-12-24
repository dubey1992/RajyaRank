-- CreateTable
CREATE TABLE "student_plan_checkouts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL,
    "razorpay_subscription_id" TEXT NOT NULL,
    "checkout_url" TEXT,
    "trial_ends_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_plan_checkouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_plan_checkouts_razorpay_subscription_id_key" ON "student_plan_checkouts"("razorpay_subscription_id");

-- CreateIndex
CREATE INDEX "student_plan_checkouts_user_id_created_at_idx" ON "student_plan_checkouts"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "student_plan_checkouts" ADD CONSTRAINT "student_plan_checkouts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_plan_checkouts" ADD CONSTRAINT "student_plan_checkouts_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "student_subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

