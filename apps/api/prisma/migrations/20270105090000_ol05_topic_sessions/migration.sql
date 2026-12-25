-- Topic sessions (OL-05). Only adds, and lets a re-test come from a session
-- instead of a test answer. The API that is running now is not affected.
CREATE TABLE "topic_sessions" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "custom_topic_id" TEXT,
    "topic_id" TEXT,
    "content" JSONB NOT NULL DEFAULT '{}',
    "busy_until" TIMESTAMP(3),
    "passed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "topic_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "topic_sessions_student_id_custom_topic_id_key" ON "topic_sessions"("student_id", "custom_topic_id");
CREATE UNIQUE INDEX "topic_sessions_student_id_topic_id_key" ON "topic_sessions"("student_id", "topic_id");
ALTER TABLE "topic_sessions" ADD CONSTRAINT "topic_sessions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "topic_sessions" ADD CONSTRAINT "topic_sessions_custom_topic_id_fkey" FOREIGN KEY ("custom_topic_id") REFERENCES "custom_topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "topic_sessions" ADD CONSTRAINT "topic_sessions_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "mistake_retests" ALTER COLUMN "attempt_answer_id" DROP NOT NULL;
ALTER TABLE "mistake_retests" ADD COLUMN "topic_session_id" TEXT;
CREATE UNIQUE INDEX "mistake_retests_topic_session_id_key" ON "mistake_retests"("topic_session_id");
ALTER TABLE "mistake_retests" ADD CONSTRAINT "mistake_retests_topic_session_id_fkey" FOREIGN KEY ("topic_session_id") REFERENCES "topic_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
