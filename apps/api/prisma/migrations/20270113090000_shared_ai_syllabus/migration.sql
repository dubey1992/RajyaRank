-- AlterTable
ALTER TABLE "syllabus_library" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'OFFICIAL';
ALTER TABLE "syllabus_library" ALTER COLUMN "source_title" DROP NOT NULL;
ALTER TABLE "syllabus_library" ALTER COLUMN "source_url" DROP NOT NULL;
