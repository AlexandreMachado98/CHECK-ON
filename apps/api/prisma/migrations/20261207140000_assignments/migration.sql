-- CreateTable
CREATE TABLE "Assignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "driverId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "workFrontId" TEXT,
    "destinationName" TEXT,
    "notes" TEXT,
    "shiftStart" TEXT,
    "shiftEnd" TEXT,
    "riskAcceptedBy" TEXT,
    "riskAcceptedAt" TIMESTAMP(3),
    "riskNote" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Assignment_tenantId_day_idx" ON "Assignment"("tenantId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_tenantId_day_driverId_key" ON "Assignment"("tenantId", "day", "driverId");

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_workFrontId_fkey" FOREIGN KEY ("workFrontId") REFERENCES "WorkFront"("id") ON DELETE SET NULL ON UPDATE CASCADE;

