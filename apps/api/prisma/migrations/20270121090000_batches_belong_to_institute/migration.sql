-- A batch or live class on one of RajyaRank's shared courses was saved without
-- the institute that runs it. Fill it in, from the surest sign to the least.
-- Rows that give no clear answer stay RajyaRank's own, closed to institutes.

-- 1. The course belongs to an institute.
UPDATE "batches" b SET "org_id" = c."org_id"
FROM "courses" c
WHERE c."id" = b."course_id" AND b."org_id" IS NULL AND c."org_id" IS NOT NULL;

-- 2. The person who made the batch works for an institute.
UPDATE "batches" b SET "org_id" = u."org_id"
FROM "audit_logs" a JOIN "users" u ON u."id" = a."actor_user_id"
WHERE a."action" = 'batch.create' AND a."target_type" = 'Batch' AND a."target_id" = b."id"
  AND b."org_id" IS NULL AND u."org_id" IS NOT NULL;

-- 3. Everyone who teaches it works for one institute.
UPDATE "batches" b SET "org_id" = t."org_id"
FROM (
  SELECT x."batch_id", MIN(u."org_id") AS "org_id"
  FROM (
    SELECT "batch_id", "teacher_id" FROM "batch_schedules" WHERE "teacher_id" IS NOT NULL
    UNION SELECT "batch_id", "teacher_id" FROM "batch_sessions" WHERE "teacher_id" IS NOT NULL
  ) x JOIN "users" u ON u."id" = x."teacher_id"
  GROUP BY x."batch_id"
  HAVING COUNT(DISTINCT u."org_id") = 1 AND BOOL_AND(u."org_id" IS NOT NULL)
) t
WHERE t."batch_id" = b."id" AND b."org_id" IS NULL;

-- 4. All its students belong to one institute.
UPDATE "batches" b SET "org_id" = m."org_id"
FROM (
  SELECT bm."batch_id", MIN(u."org_id") AS "org_id"
  FROM "batch_memberships" bm JOIN "users" u ON u."id" = bm."student_id"
  WHERE bm."status" <> 'REMOVED'
  GROUP BY bm."batch_id"
  HAVING COUNT(DISTINCT u."org_id") = 1 AND BOOL_AND(u."org_id" IS NOT NULL)
) m
WHERE m."batch_id" = b."id" AND b."org_id" IS NULL;

-- Live classes: the course's institute, then the batch's, then the host's.
UPDATE "live_classes" l SET "org_id" = c."org_id"
FROM "courses" c
WHERE c."id" = l."course_id" AND l."org_id" IS NULL AND c."org_id" IS NOT NULL;

UPDATE "live_classes" l SET "org_id" = b."org_id"
FROM "batches" b
WHERE b."id" = l."batch_id" AND l."org_id" IS NULL AND b."org_id" IS NOT NULL;

UPDATE "live_classes" l SET "org_id" = u."org_id"
FROM "users" u
WHERE u."id" = l."host_user_id" AND l."org_id" IS NULL AND u."org_id" IS NOT NULL;
