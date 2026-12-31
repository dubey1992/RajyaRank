-- AlterTable
ALTER TABLE "current_affairs" ADD COLUMN     "drafted_by_ai" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "quiz" JSONB;
