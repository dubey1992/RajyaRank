-- CreateTable
CREATE TABLE "shared_topic_lessons" (
    "id" TEXT NOT NULL,
    "topic_id" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "age_mode" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "lesson_id" TEXT NOT NULL,
    "lesson_hash" TEXT,
    "prompt_version" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "times_used" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),

    CONSTRAINT "shared_topic_lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_topic_question_sets" (
    "id" TEXT NOT NULL,
    "topic_id" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "age_mode" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "lesson_id" TEXT NOT NULL,
    "lesson_hash" TEXT,
    "prompt_version" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "times_used" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),

    CONSTRAINT "shared_topic_question_sets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shared_topic_lessons_topic_id_locale_age_mode_level_lesson__key" ON "shared_topic_lessons"("topic_id", "locale", "age_mode", "level", "lesson_id", "prompt_version");

-- CreateIndex
CREATE INDEX "shared_topic_question_sets_topic_id_locale_age_mode_level_l_idx" ON "shared_topic_question_sets"("topic_id", "locale", "age_mode", "level", "lesson_id", "prompt_version", "kind", "created_at");

-- AddForeignKey
ALTER TABLE "shared_topic_lessons" ADD CONSTRAINT "shared_topic_lessons_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_topic_question_sets" ADD CONSTRAINT "shared_topic_question_sets_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
