-- AlterTable
ALTER TABLE "ai_credit_transactions" ADD COLUMN     "chat_id" TEXT,
ADD COLUMN     "refund_of_id" TEXT,
ADD COLUMN     "role" TEXT,
ADD COLUMN     "topic_id" TEXT,
ADD COLUMN     "user_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_transactions_refund_of_id_key" ON "ai_credit_transactions"("refund_of_id");

-- CreateIndex
CREATE INDEX "ai_credit_transactions_ledger_id_user_id_created_at_idx" ON "ai_credit_transactions"("ledger_id", "user_id", "created_at");

-- AddForeignKey
ALTER TABLE "ai_credit_transactions" ADD CONSTRAINT "ai_credit_transactions_refund_of_id_fkey" FOREIGN KEY ("refund_of_id") REFERENCES "ai_credit_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

