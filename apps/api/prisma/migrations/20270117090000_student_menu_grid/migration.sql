-- RV-09: one row holding the Super Admin's saved student-menu age-group grid.
-- CreateTable
CREATE TABLE "student_menu_grid" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "grid" JSONB NOT NULL,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_menu_grid_pkey" PRIMARY KEY ("id")
);
