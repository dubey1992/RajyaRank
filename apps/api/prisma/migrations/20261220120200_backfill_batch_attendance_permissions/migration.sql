-- Data backfill, not a schema change — same reasoning as
-- 20260820233000_backfill_app_manage_super_admin: prisma/seed.ts is never run
-- against staging/production, so the four PermissionCodes added in this
-- change (packages/auth/src/permissions.ts: batch.manage, attendance.mark,
-- attendance.view, attendance.override) never reach a real environment's
-- `permissions` table on their own, and even a re-seed would skip granting
-- them to any role that already has role_permissions rows (every real role
-- does). This is the actual, deploy-pipeline-safe way to land them + their
-- default role grants. Idempotent (ON CONFLICT DO NOTHING), safe to re-run.

INSERT INTO "permissions" ("id", "code", "category", "is_high_risk")
VALUES
  (gen_random_uuid(), 'batch.manage', 'batch', false),
  (gen_random_uuid(), 'attendance.mark', 'attendance', false),
  (gen_random_uuid(), 'attendance.view', 'attendance', false),
  (gen_random_uuid(), 'attendance.override', 'attendance', true)
ON CONFLICT ("code") DO NOTHING;

-- TEACHER: attendance.mark, attendance.view
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r, "permissions" p
WHERE r."key" = 'TEACHER' AND p."code" IN ('attendance.mark', 'attendance.view')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- CONTENT_ADMIN: batch.manage, attendance.view
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r, "permissions" p
WHERE r."key" = 'CONTENT_ADMIN' AND p."code" IN ('batch.manage', 'attendance.view')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- ACADEMIC_HEAD: batch.manage, attendance.mark, attendance.view, attendance.override
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r, "permissions" p
WHERE r."key" = 'ACADEMIC_HEAD' AND p."code" IN ('batch.manage', 'attendance.mark', 'attendance.view', 'attendance.override')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- Busts every affected role's cached Principal (Redis, keyed by role
-- permVersion, ~300s TTL) so the new permissions are visible immediately
-- after this deploy instead of after the cache naturally expires.
UPDATE "roles" SET "perm_version" = "perm_version" + 1 WHERE "key" IN ('TEACHER', 'CONTENT_ADMIN', 'ACADEMIC_HEAD');
