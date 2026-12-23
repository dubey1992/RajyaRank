-- CreateEnum
CREATE TYPE "DemoRequestReplyStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- AlterEnum
ALTER TYPE "DemoRequestStatus" ADD VALUE 'CONTACTED';

-- AlterTable
ALTER TABLE "demo_requests" ADD COLUMN     "last_replied_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "official_notices" ALTER COLUMN "eligible_qualifications" DROP DEFAULT,
ALTER COLUMN "eligible_categories" DROP DEFAULT;

-- CreateTable
CREATE TABLE "demo_request_replies" (
    "id" TEXT NOT NULL,
    "demo_request_id" TEXT NOT NULL,
    "author_user_id" TEXT NOT NULL,
    "to_email" TEXT NOT NULL,
    "cc_emails" TEXT[],
    "subject" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "status" "DemoRequestReplyStatus" NOT NULL DEFAULT 'QUEUED',
    "provider_message_id" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),

    CONSTRAINT "demo_request_replies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "demo_request_replies_demo_request_id_created_at_idx" ON "demo_request_replies"("demo_request_id", "created_at");

-- AddForeignKey
ALTER TABLE "demo_request_replies" ADD CONSTRAINT "demo_request_replies_demo_request_id_fkey" FOREIGN KEY ("demo_request_id") REFERENCES "demo_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
