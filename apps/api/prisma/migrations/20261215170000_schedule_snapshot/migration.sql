-- Cópia da escala antes de limpar ou de gerar automaticamente: o "Restaurar escala" volta a ela.
CREATE TABLE "ScheduleSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "scope" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "createdByName" TEXT,
    "restoredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScheduleSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ScheduleSnapshot_tenantId_month_createdAt_idx" ON "ScheduleSnapshot"("tenantId", "month", "createdAt");
ALTER TABLE "ScheduleSnapshot" ADD CONSTRAINT "ScheduleSnapshot_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
