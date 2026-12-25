-- OL-01: a child with no email of their own signs in with a parent's.
ALTER TABLE "student_profiles" ADD COLUMN "sign_in_email" TEXT;
CREATE INDEX "student_profiles_sign_in_email_idx" ON "student_profiles"("sign_in_email");
