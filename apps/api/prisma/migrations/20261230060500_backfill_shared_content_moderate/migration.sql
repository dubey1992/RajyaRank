-- Data backfill, not a schema change — same reasoning as
-- 20260820233000_backfill_app_manage_super_admin and
-- 20261220120200_backfill_batch_attendance_permissions: prisma/seed.ts is
-- never run against staging/production, so the new PermissionCode added in
-- this change (packages/auth/src/permissions.ts: shared_content.moderate)
-- never reaches a real environment's `permissions` table on its own, and
-- even a re-seed would skip granting it to any role that already has
-- role_permissions rows (every real role does). This is the actual,
-- deploy-pipeline-safe way to land it + its default role grants. Idempotent
-- (ON CONFLICT DO NOTHING), safe to re-run.

INSERT INTO "permissions" ("id", "code", "category", "is_high_risk")
VALUES
  (gen_random_uuid(), 'shared_content.moderate', 'shared_content', false)
ON CONFLICT ("code") DO NOTHING;

-- CONTENT_ADMIN and SUPER_ADMIN: shared_content.moderate (see
-- permissions.ts's own comment on ROLE_PERMISSIONS.SUPER_ADMIN for why this
-- sits with Super Admin rather than Academic Head — platform-wide, not
-- institute-scoped, same as syllabus.moderate).
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r, "permissions" p
WHERE r."key" IN ('CONTENT_ADMIN', 'SUPER_ADMIN') AND p."code" = 'shared_content.moderate'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- Busts both roles' cached Principal (Redis, keyed by role permVersion,
-- ~300s TTL) so the new permission is visible immediately after this
-- deploy instead of after the cache naturally expires.
UPDATE "roles" SET "perm_version" = "perm_version" + 1 WHERE "key" IN ('CONTENT_ADMIN', 'SUPER_ADMIN');
