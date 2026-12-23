-- CreateTable
CREATE TABLE "batch_courses" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batch_courses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "batch_courses_course_id_idx" ON "batch_courses"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "batch_courses_batch_id_course_id_key" ON "batch_courses"("batch_id", "course_id");

-- AddForeignKey
ALTER TABLE "batch_courses" ADD CONSTRAINT "batch_courses_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_courses" ADD CONSTRAINT "batch_courses_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
