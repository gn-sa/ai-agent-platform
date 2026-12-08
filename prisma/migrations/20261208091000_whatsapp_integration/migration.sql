-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "whatsappConfig" JSONB;

-- AlterTable
ALTER TABLE "conversations" ALTER COLUMN "channel" SET DEFAULT 'web',
ADD COLUMN     "externalContactId" TEXT,
ADD COLUMN     "humanPausedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "conversation_messages" ADD COLUMN     "inputType" TEXT NOT NULL DEFAULT 'text',
ADD COLUMN     "externalMessageId" TEXT;

-- CreateIndex
CREATE INDEX "conversations_tenantId_externalContactId_idx" ON "conversations"("tenantId", "externalContactId");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_messages_tenantId_externalMessageId_key" ON "conversation_messages"("tenantId", "externalMessageId");
