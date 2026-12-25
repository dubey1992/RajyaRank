-- OL-03: a student's own topics sit under a subject, remember how they were
-- added, and can point at the RajyaRank topic with the same name.
ALTER TABLE "custom_topics" ADD COLUMN "subject" TEXT,
ADD COLUMN "class_level" TEXT,
ADD COLUMN "board" TEXT,
ADD COLUMN "source" TEXT NOT NULL DEFAULT 'TYPED',
ADD COLUMN "topic_id" TEXT;

ALTER TABLE "custom_topics" ADD CONSTRAINT "custom_topics_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE SET NULL ON UPDATE CASCADE;
