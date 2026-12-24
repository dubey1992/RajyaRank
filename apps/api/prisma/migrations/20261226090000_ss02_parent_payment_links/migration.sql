-- AlterTable
ALTER TABLE "student_plan_checkouts" ADD COLUMN     "parent_link_id" TEXT;

-- CreateTable
CREATE TABLE "parent_payment_links" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "product_id" TEXT,
    "coupon_code" TEXT,
    "access_code" TEXT,
    "plan_id" TEXT,
    "billing_cycle" "BillingCycle",
    "amount_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parent_payment_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "parent_payment_links_token_hash_key" ON "parent_payment_links"("token_hash");

-- CreateIndex
CREATE INDEX "parent_payment_links_user_id_created_at_idx" ON "parent_payment_links"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "student_plan_checkouts_parent_link_id_idx" ON "student_plan_checkouts"("parent_link_id");

-- AddForeignKey
ALTER TABLE "student_plan_checkouts" ADD CONSTRAINT "student_plan_checkouts_parent_link_id_fkey" FOREIGN KEY ("parent_link_id") REFERENCES "parent_payment_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_payment_links" ADD CONSTRAINT "parent_payment_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_payment_links" ADD CONSTRAINT "parent_payment_links_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_payment_links" ADD CONSTRAINT "parent_payment_links_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "student_subscription_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

