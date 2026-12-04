-- AlterTable
ALTER TABLE "NonConformity" ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "reportCategory" TEXT,
ADD COLUMN     "reportPhotoUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "reportText" TEXT,
ADD COLUMN     "reportedById" TEXT,
ADD COLUMN     "reportedByName" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'CHECKLIST',
ALTER COLUMN "answerId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "FuelRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "odometerKm" INTEGER NOT NULL,
    "liters" DOUBLE PRECISION NOT NULL,
    "totalCost" DOUBLE PRECISION,
    "fuelType" TEXT,
    "station" TEXT,
    "fullTank" BOOLEAN NOT NULL DEFAULT true,
    "photoUrl" TEXT,
    "filledAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FuelRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FuelRecord_tenantId_filledAt_idx" ON "FuelRecord"("tenantId", "filledAt");

-- CreateIndex
CREATE INDEX "FuelRecord_tenantId_vehicleId_filledAt_idx" ON "FuelRecord"("tenantId", "vehicleId", "filledAt");

-- CreateIndex
CREATE UNIQUE INDEX "FuelRecord_tenantId_clientId_key" ON "FuelRecord"("tenantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "NonConformity_tenantId_clientId_key" ON "NonConformity"("tenantId", "clientId");

-- AddForeignKey
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

