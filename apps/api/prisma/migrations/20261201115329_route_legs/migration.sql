-- CreateTable
CREATE TABLE "RouteLeg" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "originName" TEXT,
    "destinationName" TEXT,
    "startKm" INTEGER NOT NULL,
    "endKm" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RouteLeg_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RouteLeg_tenantId_startedAt_idx" ON "RouteLeg"("tenantId", "startedAt");

-- CreateIndex
CREATE INDEX "RouteLeg_tenantId_driverId_startedAt_idx" ON "RouteLeg"("tenantId", "driverId", "startedAt");

-- CreateIndex
CREATE INDEX "RouteLeg_tenantId_vehicleId_startedAt_idx" ON "RouteLeg"("tenantId", "vehicleId", "startedAt");

-- CreateIndex
CREATE INDEX "RouteLeg_tripId_idx" ON "RouteLeg"("tripId");

-- CreateIndex
CREATE UNIQUE INDEX "RouteLeg_tenantId_clientId_key" ON "RouteLeg"("tenantId", "clientId");

-- AddForeignKey
ALTER TABLE "RouteLeg" ADD CONSTRAINT "RouteLeg_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteLeg" ADD CONSTRAINT "RouteLeg_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteLeg" ADD CONSTRAINT "RouteLeg_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
