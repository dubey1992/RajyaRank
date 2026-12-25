-- Photos sent to the tutor (OL-04). Only adds.
ALTER TABLE "agent_chat_messages" ADD COLUMN "photo_asset_id" TEXT;
CREATE INDEX "agent_chat_messages_photo_asset_id_idx" ON "agent_chat_messages"("photo_asset_id");
ALTER TABLE "agent_chat_messages" ADD CONSTRAINT "agent_chat_messages_photo_asset_id_fkey" FOREIGN KEY ("photo_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
