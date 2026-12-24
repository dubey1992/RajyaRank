-- SS-01: which contact the parent's code proved. Null means SMS (older rows).
ALTER TABLE "parent_consents" ADD COLUMN "verified_by" TEXT;
