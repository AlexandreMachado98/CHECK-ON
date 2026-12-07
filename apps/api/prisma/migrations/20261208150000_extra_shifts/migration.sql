-- Trabalho fora da escala avisado pelo app (pendente até o gestor confirmar ou recusar).
CREATE TABLE "ExtraShift" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "driverId" TEXT NOT NULL,
    "workFrontId" TEXT,
    "reason" TEXT NOT NULL,
    "authorizerId" TEXT,
    "authorizerName" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExtraShift_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExtraShift_tenantId_day_driverId_key" ON "ExtraShift"("tenantId", "day", "driverId");
CREATE INDEX "ExtraShift_tenantId_status_idx" ON "ExtraShift"("tenantId", "status");
ALTER TABLE "ExtraShift" ADD CONSTRAINT "ExtraShift_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraShift" ADD CONSTRAINT "ExtraShift_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraShift" ADD CONSTRAINT "ExtraShift_workFrontId_fkey" FOREIGN KEY ("workFrontId") REFERENCES "WorkFront"("id") ON DELETE SET NULL ON UPDATE CASCADE;
