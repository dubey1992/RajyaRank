-- CreateTable
CREATE TABLE "student_written_answers" (
    "id" TEXT NOT NULL,
    "paper_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "question_number" TEXT NOT NULL,
    "question_text" TEXT NOT NULL,
    "answer_text" TEXT,
    "answer_image_asset_id" TEXT,
    "marks_awarded" INTEGER,
    "max_marks" INTEGER,
    "feedback" TEXT,
    "marked_by_ai" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_written_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_written_answers_paper_id_idx" ON "student_written_answers"("paper_id");

-- CreateIndex
CREATE INDEX "student_written_answers_student_id_idx" ON "student_written_answers"("student_id");

-- AddForeignKey
ALTER TABLE "student_written_answers" ADD CONSTRAINT "student_written_answers_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "student_papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_written_answers" ADD CONSTRAINT "student_written_answers_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
