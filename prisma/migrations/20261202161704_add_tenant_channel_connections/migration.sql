-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "visitorId" TEXT;

-- CreateTable
CREATE TABLE "channel_connections" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'meta',
    "status" TEXT NOT NULL DEFAULT 'inactive',
    "verifyToken" TEXT,
    "accessToken" TEXT,
    "externalAccountId" TEXT,
    "apiBaseUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "channel_connections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_connections_tenantId_status_idx" ON "channel_connections"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "channel_connections_tenantId_channel_key" ON "channel_connections"("tenantId", "channel");

-- CreateIndex
CREATE INDEX "conversations_tenantId_channel_visitorId_status_idx" ON "conversations"("tenantId", "channel", "visitorId", "status");

-- AddForeignKey
ALTER TABLE "channel_connections" ADD CONSTRAINT "channel_connections_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
