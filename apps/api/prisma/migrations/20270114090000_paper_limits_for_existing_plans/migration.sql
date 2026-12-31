-- The daily paper and written-answer limits were added empty, and empty means
-- no limit. The seed only fills them for a plan it creates, so every plan that
-- was already there had none. Same numbers as the seed; a limit already set
-- is kept.
UPDATE "student_subscription_plans"
SET "papers_marked_per_day" = COALESCE("papers_marked_per_day", CASE WHEN "code" IN ('FREE', 'EARLY_YEARS') THEN 1 ELSE 5 END),
    "written_answers_per_day" = COALESCE("written_answers_per_day", CASE WHEN "code" IN ('FREE', 'EARLY_YEARS') THEN 1 ELSE 5 END);
