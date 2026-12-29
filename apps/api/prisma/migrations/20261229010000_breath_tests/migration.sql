-- Bafômetro no início do turno: configurações da empresa, aparelhos e testes.
-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "breathBlockRoute" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "breathEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "breathEnabledAt" TIMESTAMP(3),
ADD COLUMN     "breathLimit" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "breathValidHours" INTEGER NOT NULL DEFAULT 12;

-- CreateTable
CREATE TABLE "BreathDevice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "brand" TEXT NOT NULL,
    "model" TEXT,
    "serialNumber" TEXT NOT NULL,
    "calibrationExpiresAt" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BreathDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BreathTest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "deviceId" TEXT,
    "clientId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "resultMgL" DOUBLE PRECISION,
    "limitMgL" DOUBLE PRECISION NOT NULL,
    "testNumber" TEXT,
    "reason" TEXT,
    "note" TEXT,
    "photoKey" TEXT,
    "signatureKey" TEXT,
    "deviceInfo" TEXT,
    "testedAt" TIMESTAMP(3) NOT NULL,
    "decision" TEXT,
    "decidedById" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "originalResult" DOUBLE PRECISION,
    "editedByName" TEXT,
    "editedAt" TIMESTAMP(3),
    "editNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BreathTest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BreathDevice_tenantId_serialNumber_key" ON "BreathDevice"("tenantId", "serialNumber");

-- CreateIndex
CREATE INDEX "BreathTest_tenantId_testedAt_idx" ON "BreathTest"("tenantId", "testedAt");

-- CreateIndex
CREATE INDEX "BreathTest_tenantId_driverId_testedAt_idx" ON "BreathTest"("tenantId", "driverId", "testedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BreathTest_tenantId_clientId_key" ON "BreathTest"("tenantId", "clientId");

-- AddForeignKey
ALTER TABLE "BreathDevice" ADD CONSTRAINT "BreathDevice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreathTest" ADD CONSTRAINT "BreathTest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreathTest" ADD CONSTRAINT "BreathTest_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreathTest" ADD CONSTRAINT "BreathTest_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "BreathDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

