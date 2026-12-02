-- CreateTable
CREATE TABLE "conversation_sessions" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_usage_windows" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_usage_windows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ip_rate_limit_windows" (
    "id" TEXT NOT NULL,
    "ip" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ip_rate_limit_windows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conversation_sessions_tokenHash_key" ON "conversation_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "conversation_sessions_tenantId_conversationId_idx" ON "conversation_sessions"("tenantId", "conversationId");

-- CreateIndex
CREATE INDEX "tenant_usage_windows_tenantId_windowStart_idx" ON "tenant_usage_windows"("tenantId", "windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_usage_windows_tenantId_windowStart_key" ON "tenant_usage_windows"("tenantId", "windowStart");

-- CreateIndex
CREATE INDEX "ip_rate_limit_windows_windowStart_idx" ON "ip_rate_limit_windows"("windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "ip_rate_limit_windows_ip_windowStart_key" ON "ip_rate_limit_windows"("ip", "windowStart");

-- AddForeignKey
ALTER TABLE "conversation_sessions" ADD CONSTRAINT "conversation_sessions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_sessions" ADD CONSTRAINT "conversation_sessions_conversationId_tenantId_fkey" FOREIGN KEY ("conversationId", "tenantId") REFERENCES "conversations"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_usage_windows" ADD CONSTRAINT "tenant_usage_windows_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
