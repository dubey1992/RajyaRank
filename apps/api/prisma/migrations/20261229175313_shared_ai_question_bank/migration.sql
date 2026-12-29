-- CreateTable
CREATE TABLE "shared_ai_questions" (
    "id" TEXT NOT NULL,
    "topic_id" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "difficulty" "Difficulty" NOT NULL DEFAULT 'MEDIUM',
    "text" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "correct_answer" JSONB NOT NULL,
    "explanation" TEXT,
    "fingerprint" TEXT NOT NULL,
    "times_used" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),

    CONSTRAINT "shared_ai_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shared_ai_questions_topic_id_locale_difficulty_times_used_idx" ON "shared_ai_questions"("topic_id", "locale", "difficulty", "times_used");

-- CreateIndex
CREATE UNIQUE INDEX "shared_ai_questions_topic_id_fingerprint_key" ON "shared_ai_questions"("topic_id", "fingerprint");

-- AddForeignKey
ALTER TABLE "shared_ai_questions" ADD CONSTRAINT "shared_ai_questions_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
