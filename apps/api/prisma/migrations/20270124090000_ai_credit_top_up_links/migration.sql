-- AlterTable
ALTER TABLE "ai_credit_transactions" ADD COLUMN     "order_id" TEXT;

-- CreateTable
CREATE TABLE "ai_credit_top_up_links" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "provider_link_id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "threshold" INTEGER NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_credit_top_up_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_top_up_links_order_id_key" ON "ai_credit_top_up_links"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_top_up_links_provider_link_id_key" ON "ai_credit_top_up_links"("provider_link_id");

-- CreateIndex
CREATE INDEX "ai_credit_top_up_links_org_id_sent_at_idx" ON "ai_credit_top_up_links"("org_id", "sent_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_transactions_order_id_key" ON "ai_credit_transactions"("order_id");

-- AddForeignKey
ALTER TABLE "ai_credit_top_up_links" ADD CONSTRAINT "ai_credit_top_up_links_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_credit_top_up_links" ADD CONSTRAINT "ai_credit_top_up_links_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

