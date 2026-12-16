-- Função Escala da empresa (ligada por padrão) e a escala lançada no app por mês: o motorista só vê a escala
-- de um mês depois que o gestor lança.
ALTER TABLE "Tenant" ADD COLUMN "scheduleEnabled" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "SchedulePublication" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "publishedByName" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SchedulePublication_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SchedulePublication_tenantId_month_key" ON "SchedulePublication"("tenantId", "month");
ALTER TABLE "SchedulePublication" ADD CONSTRAINT "SchedulePublication_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
