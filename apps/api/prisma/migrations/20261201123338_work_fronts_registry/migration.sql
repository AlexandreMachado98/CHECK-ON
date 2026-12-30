-- CreateTable
CREATE TABLE "WorkFront" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkFront_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkFront_tenantId_unitId_idx" ON "WorkFront"("tenantId", "unitId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkFront_unitId_name_key" ON "WorkFront"("unitId", "name");

-- AddForeignKey
ALTER TABLE "WorkFront" ADD CONSTRAINT "WorkFront_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkFront" ADD CONSTRAINT "WorkFront_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
