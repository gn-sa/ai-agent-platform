-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "allowedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "tenant_mercadolivre_integrations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'disconnected',
    "sellerId" TEXT,
    "sellerNickname" TEXT,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "autoReplyQuestions" BOOLEAN NOT NULL DEFAULT true,
    "autoReplyMessages" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_mercadolivre_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_mercadolivre_integrations_tenantId_key" ON "tenant_mercadolivre_integrations"("tenantId");

-- CreateIndex
CREATE INDEX "tenant_mercadolivre_integrations_sellerId_status_idx" ON "tenant_mercadolivre_integrations"("sellerId", "status");

-- AddForeignKey
ALTER TABLE "tenant_mercadolivre_integrations" ADD CONSTRAINT "tenant_mercadolivre_integrations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
