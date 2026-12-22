-- AlterTable
ALTER TABLE "student_profiles" ADD COLUMN "date_of_birth" TIMESTAMP(3),
ADD COLUMN "is_minor" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "parent_consents" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "parent_name" TEXT,
    "parent_phone" TEXT NOT NULL,
    "otp_sent_at" TIMESTAMP(3),
    "otp_verified_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parent_consents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "parent_consents_student_id_key" ON "parent_consents"("student_id");

-- AddForeignKey
ALTER TABLE "parent_consents" ADD CONSTRAINT "parent_consents_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "AgentChatKind" AS ENUM ('STUDENT_TUTOR', 'STAFF_ASSISTANT');

-- CreateEnum
CREATE TYPE "AgentMessageRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "AgentFeedbackRating" AS ENUM ('UP', 'DOWN');

-- CreateTable
CREATE TABLE "agent_chats" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "org_id" TEXT,
    "kind" "AgentChatKind" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_chats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_chats_user_id_idx" ON "agent_chats"("user_id");

-- AddForeignKey
ALTER TABLE "agent_chats" ADD CONSTRAINT "agent_chats_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "agent_chat_messages" (
    "id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "role" "AgentMessageRole" NOT NULL,
    "body_text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_chat_messages_chat_id_created_at_idx" ON "agent_chat_messages"("chat_id", "created_at");

-- AddForeignKey
ALTER TABLE "agent_chat_messages" ADD CONSTRAINT "agent_chat_messages_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "agent_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "agent_tool_calls" (
    "id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "input_json" JSONB NOT NULL,
    "output_json" JSONB,
    "allowed" BOOLEAN NOT NULL,
    "deny_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_tool_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_tool_calls_chat_id_created_at_idx" ON "agent_tool_calls"("chat_id", "created_at");

-- CreateIndex
CREATE INDEX "agent_tool_calls_tool_name_idx" ON "agent_tool_calls"("tool_name");

-- AddForeignKey
ALTER TABLE "agent_tool_calls" ADD CONSTRAINT "agent_tool_calls_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "agent_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "agent_feedback" (
    "id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "rating" "AgentFeedbackRating" NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_feedback_chat_id_idx" ON "agent_feedback"("chat_id");

-- AddForeignKey
ALTER TABLE "agent_feedback" ADD CONSTRAINT "agent_feedback_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "agent_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_feedback" ADD CONSTRAINT "agent_feedback_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "agent_chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
