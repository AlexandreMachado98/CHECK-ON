-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN     "code" TEXT;

-- CreateTable
CREATE TABLE "ScheduleMark" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "driverId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "notes" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduleMark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScheduleMark_tenantId_day_idx" ON "ScheduleMark"("tenantId", "day");

-- CreateIndex
CREATE INDEX "ScheduleMark_tenantId_code_idx" ON "ScheduleMark"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleMark_tenantId_day_driverId_key" ON "ScheduleMark"("tenantId", "day", "driverId");

-- AddForeignKey
ALTER TABLE "ScheduleMark" ADD CONSTRAINT "ScheduleMark_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleMark" ADD CONSTRAINT "ScheduleMark_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

