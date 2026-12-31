-- AlterEnum
ALTER TYPE "OtpPurpose" ADD VALUE 'FAMILY_PLAN';

-- CreateTable
CREATE TABLE "student_families" (
    "id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "manager_email" TEXT,
    "max_children" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_family_members" (
    "id" TEXT NOT NULL,
    "family_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMP(3),
    "removed_by" TEXT,

    CONSTRAINT "student_family_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_family_invites" (
    "id" TEXT NOT NULL,
    "family_id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_family_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_family_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "parent_email" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "answered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_family_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_families_holder_id_key" ON "student_families"("holder_id");

-- CreateIndex
CREATE INDEX "student_families_manager_email_idx" ON "student_families"("manager_email");

-- CreateIndex
CREATE INDEX "student_family_members_family_id_idx" ON "student_family_members"("family_id");

-- CreateIndex
CREATE INDEX "student_family_members_user_id_idx" ON "student_family_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_family_invites_code_hash_key" ON "student_family_invites"("code_hash");

-- CreateIndex
CREATE INDEX "student_family_invites_family_id_idx" ON "student_family_invites"("family_id");

-- CreateIndex
CREATE INDEX "student_family_requests_parent_email_idx" ON "student_family_requests"("parent_email");

-- CreateIndex
CREATE INDEX "student_family_requests_user_id_idx" ON "student_family_requests"("user_id");

-- AddForeignKey
ALTER TABLE "student_families" ADD CONSTRAINT "student_families_holder_id_fkey" FOREIGN KEY ("holder_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_family_members" ADD CONSTRAINT "student_family_members_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "student_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_family_members" ADD CONSTRAINT "student_family_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_family_invites" ADD CONSTRAINT "student_family_invites_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "student_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_family_requests" ADD CONSTRAINT "student_family_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Two children, unless a Super Admin already chose another number.
UPDATE "student_subscription_plans" SET "max_children" = 2 WHERE "code" = 'FAMILY' AND "max_children" = 4;

-- A child is on one family's plan at a time, however requests race.
CREATE UNIQUE INDEX "student_family_members_one_family" ON "student_family_members"("user_id") WHERE "removed_at" IS NULL;
