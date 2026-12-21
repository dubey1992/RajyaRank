-- CreateTable
CREATE TABLE "batch_match_rule_templates" (
    "id" TEXT NOT NULL,
    "org_id" TEXT,
    "name_hi" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "conditions" JSONB NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "batch_match_rule_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "batch_match_rule_templates_org_id_idx" ON "batch_match_rule_templates"("org_id");
