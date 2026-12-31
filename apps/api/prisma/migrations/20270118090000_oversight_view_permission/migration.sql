-- Data only, no schema change: prisma/seed.ts never runs on staging or
-- production, so a new permission code has to be added here (as
-- 20261230060500_backfill_shared_content_moderate did). Safe to run again.
INSERT INTO "permissions" ("id", "code", "category", "is_high_risk")
VALUES (gen_random_uuid(), 'oversight.view', 'oversight', false)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "roles" r, "permissions" p
WHERE r."key" = 'SUPER_ADMIN' AND p."code" = 'oversight.view'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- Drops the role's cached permissions, so this works straight after a deploy.
UPDATE "roles" SET "perm_version" = "perm_version" + 1 WHERE "key" = 'SUPER_ADMIN';
