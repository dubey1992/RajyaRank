-- An institute's record that it holds a parent's consent (SS-01).
CREATE TABLE "institute_parent_consents" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "recorded_by" TEXT NOT NULL,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "institute_parent_consents_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "institute_parent_consents_student_id_org_id_key" ON "institute_parent_consents"("student_id", "org_id");
ALTER TABLE "institute_parent_consents" ADD CONSTRAINT "institute_parent_consents_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
