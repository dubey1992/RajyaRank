-- AU-04 — data migration, run in its own transaction after the previous
-- migration added the three new enum values (Postgres can't use a brand
-- new enum value in the same transaction that adds it).
--
-- Existing DAY_10 rows become DAY_30: both mean "one checkpoint away from
-- DONE" on their respective ladders, which keeps the existing promise to
-- students (how many checkpoints remain) closer than any other mapping.
-- Existing DAY_3 rows are left as DAY_3 — same meaning, same position short
-- of the new ladder. See schema.prisma's MistakeRetestStage doc comment.
UPDATE "mistake_retests" SET "stage" = 'DAY_30' WHERE "stage" = 'DAY_10';
