-- CreateTable
CREATE TABLE "LegalRequirement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "unitId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "description" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'EMPRESA',
    "responsible" TEXT NOT NULL,
    "frequencyDays" INTEGER NOT NULL,
    "evidence" TEXT,
    "indicator" TEXT,
    "nextCheckAt" DATE NOT NULL,
    "lastCheckAt" DATE,
    "lastResult" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequirementCheck" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "checkedAt" DATE NOT NULL,
    "result" TEXT NOT NULL,
    "notes" TEXT,
    "evidenceUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "evidenceRef" TEXT,
    "indicatorText" TEXT,
    "actionPlan" TEXT,
    "actionOwner" TEXT,
    "actionDueAt" DATE,
    "actionDoneAt" TIMESTAMP(3),
    "actionDoneNote" TEXT,
    "actionDoneBy" TEXT,
    "byId" TEXT,
    "byName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequirementCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LegalRequirement_tenantId_isActive_nextCheckAt_idx" ON "LegalRequirement"("tenantId", "isActive", "nextCheckAt");

-- CreateIndex
CREATE INDEX "LegalRequirement_unitId_idx" ON "LegalRequirement"("unitId");

-- CreateIndex
CREATE INDEX "RequirementCheck_tenantId_requirementId_idx" ON "RequirementCheck"("tenantId", "requirementId");

-- CreateIndex
CREATE INDEX "RequirementCheck_requirementId_checkedAt_idx" ON "RequirementCheck"("requirementId", "checkedAt");

-- AddForeignKey
ALTER TABLE "LegalRequirement" ADD CONSTRAINT "LegalRequirement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalRequirement" ADD CONSTRAINT "LegalRequirement_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementCheck" ADD CONSTRAINT "RequirementCheck_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementCheck" ADD CONSTRAINT "RequirementCheck_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "LegalRequirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

