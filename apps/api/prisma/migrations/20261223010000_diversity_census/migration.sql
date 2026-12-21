-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "logoUrl" TEXT;

-- CreateTable
CREATE TABLE "DiCensus" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "referenceYear" INTEGER NOT NULL,
    "unitName" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "eligibleCount" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "publicToken" TEXT NOT NULL,
    "privacyNotice" TEXT,
    "minGroupSize" INTEGER NOT NULL DEFAULT 5,
    "retentionMonths" INTEGER,
    "dpoName" TEXT,
    "dpoRole" TEXT,
    "dpoNotes" TEXT,
    "dpoApprovedAt" TIMESTAMP(3),
    "dpoApprovedVersion" INTEGER,
    "analystName" TEXT,
    "analysisSummary" TEXT,
    "validatedByName" TEXT,
    "validationRole" TEXT,
    "validationDecision" TEXT,
    "validatedAt" TIMESTAMP(3),
    "resultsSnapshot" JSONB,
    "responsesPurgedAt" TIMESTAMP(3),
    "createdByName" TEXT,
    "publishedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiCensus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiCensusVersion" (
    "id" TEXT NOT NULL,
    "censusId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiCensusVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiQuestion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "censusId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "indicator" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiResponse" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "censusId" TEXT NOT NULL,
    "censusVersion" INTEGER NOT NULL,
    "submittedOn" DATE NOT NULL,

    CONSTRAINT "DiResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiAnswer" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "values" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "text" TEXT,

    CONSTRAINT "DiAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiParticipation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "censusId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "DiParticipation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiEvidence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "censusId" TEXT,
    "referenceYear" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "date" DATE NOT NULL,
    "attachmentUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiActionPlan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "censusId" TEXT,
    "referenceYear" INTEGER NOT NULL,
    "indicator" TEXT,
    "opportunity" TEXT,
    "description" TEXT NOT NULL,
    "objective" TEXT,
    "goal" TEXT,
    "owner" TEXT,
    "dueDate" DATE,
    "priority" TEXT NOT NULL DEFAULT 'MEDIA',
    "status" TEXT NOT NULL DEFAULT 'PLANEJADO',
    "suggested" BOOLEAN NOT NULL DEFAULT false,
    "evidence" TEXT,
    "evidenceUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "effectiveness" TEXT,
    "approvedByName" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiActionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiAuditLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "action" TEXT NOT NULL,
    "actorName" TEXT,
    "detail" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DiCensus_publicToken_key" ON "DiCensus"("publicToken");

-- CreateIndex
CREATE INDEX "DiCensus_tenantId_referenceYear_idx" ON "DiCensus"("tenantId", "referenceYear");

-- CreateIndex
CREATE UNIQUE INDEX "DiCensusVersion_censusId_version_key" ON "DiCensusVersion"("censusId", "version");

-- CreateIndex
CREATE INDEX "DiQuestion_tenantId_censusId_idx" ON "DiQuestion"("tenantId", "censusId");

-- CreateIndex
CREATE UNIQUE INDEX "DiQuestion_censusId_externalId_key" ON "DiQuestion"("censusId", "externalId");

-- CreateIndex
CREATE INDEX "DiResponse_tenantId_censusId_idx" ON "DiResponse"("tenantId", "censusId");

-- CreateIndex
CREATE INDEX "DiAnswer_questionId_idx" ON "DiAnswer"("questionId");

-- CreateIndex
CREATE INDEX "DiAnswer_responseId_idx" ON "DiAnswer"("responseId");

-- CreateIndex
CREATE UNIQUE INDEX "DiParticipation_censusId_hash_key" ON "DiParticipation"("censusId", "hash");

-- CreateIndex
CREATE INDEX "DiEvidence_tenantId_referenceYear_idx" ON "DiEvidence"("tenantId", "referenceYear");

-- CreateIndex
CREATE INDEX "DiActionPlan_tenantId_referenceYear_idx" ON "DiActionPlan"("tenantId", "referenceYear");

-- CreateIndex
CREATE INDEX "DiAuditLog_tenantId_at_idx" ON "DiAuditLog"("tenantId", "at" DESC);

-- AddForeignKey
ALTER TABLE "DiCensus" ADD CONSTRAINT "DiCensus_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiCensusVersion" ADD CONSTRAINT "DiCensusVersion_censusId_fkey" FOREIGN KEY ("censusId") REFERENCES "DiCensus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiQuestion" ADD CONSTRAINT "DiQuestion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiQuestion" ADD CONSTRAINT "DiQuestion_censusId_fkey" FOREIGN KEY ("censusId") REFERENCES "DiCensus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiResponse" ADD CONSTRAINT "DiResponse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiResponse" ADD CONSTRAINT "DiResponse_censusId_fkey" FOREIGN KEY ("censusId") REFERENCES "DiCensus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiAnswer" ADD CONSTRAINT "DiAnswer_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "DiResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiAnswer" ADD CONSTRAINT "DiAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "DiQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiParticipation" ADD CONSTRAINT "DiParticipation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiParticipation" ADD CONSTRAINT "DiParticipation_censusId_fkey" FOREIGN KEY ("censusId") REFERENCES "DiCensus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiEvidence" ADD CONSTRAINT "DiEvidence_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiActionPlan" ADD CONSTRAINT "DiActionPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiAuditLog" ADD CONSTRAINT "DiAuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

