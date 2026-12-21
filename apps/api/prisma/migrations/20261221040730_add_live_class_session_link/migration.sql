-- AlterTable
ALTER TABLE "live_classes" ADD COLUMN "session_id" TEXT,
ADD COLUMN "attendance_synced_at" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "live_classes_session_id_key" ON "live_classes"("session_id");

-- AddForeignKey
ALTER TABLE "live_classes" ADD CONSTRAINT "live_classes_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "batch_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
