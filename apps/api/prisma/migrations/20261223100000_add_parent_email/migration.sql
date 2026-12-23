-- Parent weekly summary (Phase 10, App-5) — optional email leg alongside the
-- existing phone-OTP-verified parent contact. Additive, nullable.

-- AlterTable
ALTER TABLE "parent_consents"
  ADD COLUMN "parent_email" TEXT;
