-- OL-02: what a student studies, without needing a course for it.
ALTER TABLE "student_profiles" ADD COLUMN "class_level" TEXT,
ADD COLUMN "board" TEXT,
ADD COLUMN "college_course" TEXT;
