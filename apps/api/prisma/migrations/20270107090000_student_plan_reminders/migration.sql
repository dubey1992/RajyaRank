-- AlterTable
ALTER TABLE "student_plan_checkouts" ADD COLUMN     "first_charge_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "student_free_days" (
    "user_id" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "held_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_free_days_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "student_plan_reminders" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_plan_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_free_days_ends_at_idx" ON "student_free_days"("ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "student_plan_reminders_user_id_kind_ends_at_key" ON "student_plan_reminders"("user_id", "kind", "ends_at");

-- AddForeignKey
ALTER TABLE "student_free_days" ADD CONSTRAINT "student_free_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_plan_reminders" ADD CONSTRAINT "student_plan_reminders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

