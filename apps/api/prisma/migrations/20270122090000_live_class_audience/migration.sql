-- Who a live class is for.
ALTER TABLE "live_classes" ADD COLUMN "audience" "ProductAudience" NOT NULL DEFAULT 'PUBLIC';

-- Institutes' classes on RajyaRank's shared courses become for their own
-- students. On an institute's own course nothing changes: outside students who
-- bought the course keep its classes.
UPDATE "live_classes" l SET "audience" = 'INSTITUTE'
FROM "courses" c, "organizations" o
WHERE c."id" = l."course_id" AND c."org_id" IS NULL AND o."id" = l."org_id";
