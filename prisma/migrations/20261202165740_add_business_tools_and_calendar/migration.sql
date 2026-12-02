-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "aiPaused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "handoffReason" TEXT,
ADD COLUMN     "handoffRequestedAt" TIMESTAMP(3),
ADD COLUMN     "handoffSummary" TEXT;

-- CreateTable
CREATE TABLE "lead_summaries" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "contactName" TEXT,
    "contactInfo" TEXT,
    "interest" TEXT NOT NULL,
    "qualificationLevel" TEXT NOT NULL DEFAULT 'warm',
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_calendar_integrations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'google',
    "status" TEXT NOT NULL DEFAULT 'disconnected',
    "calendarId" TEXT NOT NULL DEFAULT 'primary',
    "refreshToken" TEXT,
    "accessToken" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "businessHoursStart" TEXT NOT NULL DEFAULT '09:00',
    "businessHoursEnd" TEXT NOT NULL DEFAULT '18:00',
    "slotDurationMinutes" INTEGER NOT NULL DEFAULT 30,
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_calendar_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lead_summaries_tenantId_createdAt_idx" ON "lead_summaries"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_calendar_integrations_tenantId_key" ON "tenant_calendar_integrations"("tenantId");

-- AddForeignKey
ALTER TABLE "lead_summaries" ADD CONSTRAINT "lead_summaries_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_summaries" ADD CONSTRAINT "lead_summaries_conversationId_tenantId_fkey" FOREIGN KEY ("conversationId", "tenantId") REFERENCES "conversations"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_calendar_integrations" ADD CONSTRAINT "tenant_calendar_integrations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
