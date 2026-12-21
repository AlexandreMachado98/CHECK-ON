-- Materialidade ESG (dupla materialidade): temas, públicos, questionários, respostas, evidências e planos.

CREATE TABLE "EsgTopic" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "pillar" TEXT NOT NULL,
    "groupIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "impactScore" DOUBLE PRECISION,
    "financialScore" DOUBLE PRECISION,
    "classification" TEXT,
    "referenceYear" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EsgTopic_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgStakeholderGroup" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "keywords" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EsgStakeholderGroup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgSurvey" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "referenceYear" INTEGER NOT NULL,
    "unitName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "anonymous" BOOLEAN NOT NULL DEFAULT true,
    "requireJustification" BOOLEAN NOT NULL DEFAULT false,
    "requireAllTopics" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "config" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "publicToken" TEXT NOT NULL,
    "createdByName" TEXT,
    "publishedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EsgSurvey_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgSurveyVersion" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EsgSurveyVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgResponse" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "surveyVersion" INTEGER NOT NULL,
    "groupId" TEXT,
    "groupName" TEXT NOT NULL,
    "unitName" TEXT,
    "respondentName" TEXT,
    "respondentContact" TEXT,
    "suggestions" TEXT,
    "newTopics" TEXT,
    "deviceHash" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EsgResponse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgAnswer" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "topicId" TEXT,
    "topicCode" TEXT NOT NULL,
    "topicName" TEXT NOT NULL,
    "pillar" TEXT NOT NULL,
    "impact" INTEGER,
    "financial" INTEGER,
    "justification" TEXT,

    CONSTRAINT "EsgAnswer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgConsultation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "groupId" TEXT,
    "groupName" TEXT,
    "method" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "date" DATE NOT NULL,
    "referenceYear" INTEGER NOT NULL,
    "attachmentUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EsgConsultation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgValidation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "referenceYear" INTEGER NOT NULL,
    "responsibleName" TEXT NOT NULL,
    "responsibleRole" TEXT,
    "decision" TEXT NOT NULL,
    "approvedTopics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "validatedByName" TEXT,
    "validatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EsgValidation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgActionPlan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "topicId" TEXT,
    "referenceYear" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "objective" TEXT,
    "goal" TEXT,
    "indicator" TEXT,
    "owner" TEXT,
    "dueDate" DATE,
    "status" TEXT NOT NULL DEFAULT 'PLANEJADO',
    "evidence" TEXT,
    "evidenceUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EsgActionPlan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgSettings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bands" JSONB NOT NULL,
    "materialityLimit" DOUBLE PRECISION NOT NULL DEFAULT 4,
    "minValidAnswers" INTEGER NOT NULL DEFAULT 3,
    "methodology" TEXT,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EsgSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EsgAuditLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "action" TEXT NOT NULL,
    "actorName" TEXT,
    "detail" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EsgAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EsgTopic_tenantId_referenceYear_idx" ON "EsgTopic"("tenantId", "referenceYear");

CREATE UNIQUE INDEX "EsgTopic_tenantId_referenceYear_code_key" ON "EsgTopic"("tenantId", "referenceYear", "code");

CREATE INDEX "EsgStakeholderGroup_tenantId_idx" ON "EsgStakeholderGroup"("tenantId");

CREATE UNIQUE INDEX "EsgStakeholderGroup_tenantId_name_key" ON "EsgStakeholderGroup"("tenantId", "name");

CREATE UNIQUE INDEX "EsgSurvey_publicToken_key" ON "EsgSurvey"("publicToken");

CREATE INDEX "EsgSurvey_tenantId_referenceYear_idx" ON "EsgSurvey"("tenantId", "referenceYear");

CREATE UNIQUE INDEX "EsgSurveyVersion_surveyId_version_key" ON "EsgSurveyVersion"("surveyId", "version");

CREATE INDEX "EsgResponse_tenantId_surveyId_idx" ON "EsgResponse"("tenantId", "surveyId");

CREATE INDEX "EsgResponse_surveyId_deviceHash_idx" ON "EsgResponse"("surveyId", "deviceHash");

CREATE INDEX "EsgAnswer_tenantId_topicId_idx" ON "EsgAnswer"("tenantId", "topicId");

CREATE INDEX "EsgAnswer_responseId_idx" ON "EsgAnswer"("responseId");

CREATE INDEX "EsgConsultation_tenantId_referenceYear_idx" ON "EsgConsultation"("tenantId", "referenceYear");

CREATE INDEX "EsgValidation_tenantId_referenceYear_idx" ON "EsgValidation"("tenantId", "referenceYear");

CREATE INDEX "EsgActionPlan_tenantId_referenceYear_idx" ON "EsgActionPlan"("tenantId", "referenceYear");

CREATE UNIQUE INDEX "EsgSettings_tenantId_key" ON "EsgSettings"("tenantId");

CREATE INDEX "EsgAuditLog_tenantId_at_idx" ON "EsgAuditLog"("tenantId", "at" DESC);

ALTER TABLE "EsgTopic" ADD CONSTRAINT "EsgTopic_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgStakeholderGroup" ADD CONSTRAINT "EsgStakeholderGroup_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgSurvey" ADD CONSTRAINT "EsgSurvey_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgSurveyVersion" ADD CONSTRAINT "EsgSurveyVersion_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "EsgSurvey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgResponse" ADD CONSTRAINT "EsgResponse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgResponse" ADD CONSTRAINT "EsgResponse_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "EsgSurvey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgAnswer" ADD CONSTRAINT "EsgAnswer_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "EsgResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgAnswer" ADD CONSTRAINT "EsgAnswer_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "EsgTopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EsgConsultation" ADD CONSTRAINT "EsgConsultation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgValidation" ADD CONSTRAINT "EsgValidation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgActionPlan" ADD CONSTRAINT "EsgActionPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgActionPlan" ADD CONSTRAINT "EsgActionPlan_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "EsgTopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EsgSettings" ADD CONSTRAINT "EsgSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EsgAuditLog" ADD CONSTRAINT "EsgAuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
