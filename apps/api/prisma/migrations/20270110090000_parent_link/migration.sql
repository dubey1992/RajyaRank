-- OL-08: a consent link the child can share, and a code that opens the parent's
-- view of progress. The parent's phone is no longer needed: it was never proven.
ALTER TYPE "OtpPurpose" ADD VALUE IF NOT EXISTS 'PARENT_PROGRESS';

ALTER TABLE "parent_consents" ALTER COLUMN "parent_phone" DROP NOT NULL;

CREATE TABLE "parent_consent_links" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL,
    "parent_email" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parent_consent_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "parent_consent_links_token_hash_key" ON "parent_consent_links"("token_hash");
CREATE INDEX "parent_consent_links_student_id_created_at_idx" ON "parent_consent_links"("student_id", "created_at");
ALTER TABLE "parent_consent_links" ADD CONSTRAINT "parent_consent_links_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "parent_consents_parent_email_idx" ON "parent_consents"("parent_email");
