-- Limits that are fair and clear (OL-07). Only adds. What each plan allows
-- while the "fair_limits" switch is on; daily_tutor_question_cap is still what
-- counts while it is off. Null means no limit.
ALTER TABLE "student_subscription_plans"
  ADD COLUMN "tutor_messages_per_day" INTEGER,
  ADD COLUMN "photos_per_day" INTEGER,
  ADD COLUMN "lookups_per_day" INTEGER,
  ADD COLUMN "syllabuses_per_month" INTEGER;

-- A plan that isn't one of these keeps the question limit it has.
UPDATE "student_subscription_plans" SET "tutor_messages_per_day" = "daily_tutor_question_cap", "photos_per_day" = 10, "lookups_per_day" = 5, "syllabuses_per_month" = 3;
UPDATE "student_subscription_plans" p
SET "tutor_messages_per_day" = v.messages, "photos_per_day" = v.photos, "lookups_per_day" = v.lookups, "syllabuses_per_month" = v.syllabuses
FROM (VALUES
  ('FREE', 15, 3, 2, 1),
  ('EARLY_YEARS', 40, 10, 0, 0),
  ('SUBJECT', 40, 10, 5, 3),
  ('CLASS', 80, 25, 15, 10),
  ('FAMILY', 80, 25, 15, 10)
) AS v(code, messages, photos, lookups, syllabuses)
WHERE p."code" = v.code;
