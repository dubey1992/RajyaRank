-- CreateTable
CREATE TABLE "topic_revision_sheets" (
    "id" TEXT NOT NULL,
    "topic_session_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "topic_revision_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "topic_revision_sheets_student_id_idx" ON "topic_revision_sheets"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "topic_revision_sheets_topic_session_id_locale_key" ON "topic_revision_sheets"("topic_session_id", "locale");

-- AddForeignKey
ALTER TABLE "topic_revision_sheets" ADD CONSTRAINT "topic_revision_sheets_topic_session_id_fkey" FOREIGN KEY ("topic_session_id") REFERENCES "topic_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topic_revision_sheets" ADD CONSTRAINT "topic_revision_sheets_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
