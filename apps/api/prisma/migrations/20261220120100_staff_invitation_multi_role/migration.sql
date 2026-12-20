-- Lifts the single-role constraint on staff invitations (see InviteStaff.tsx's
-- role checkboxes / staff-admin.service.ts#updateStaff — UserRole itself was
-- already a proper M:N join, this was the one place that only ever carried a
-- single role). Backfills every existing invitation's one role_key into the
-- new array column before dropping the old one, so no in-flight invitation
-- (PENDING or otherwise) loses its role.

-- AlterTable
ALTER TABLE "staff_invitations" ADD COLUMN "role_keys" "RoleKey"[] NOT NULL DEFAULT ARRAY[]::"RoleKey"[];

-- Backfill: carry each existing row's single role into the new array column.
UPDATE "staff_invitations" SET "role_keys" = ARRAY["role_key"] WHERE "role_key" IS NOT NULL;

-- The default above only covered the brief window before the backfill ran;
-- every row now has an explicit value, so new rows should always state theirs.
ALTER TABLE "staff_invitations" ALTER COLUMN "role_keys" DROP DEFAULT;

-- AlterTable
ALTER TABLE "staff_invitations" DROP COLUMN "role_key";
