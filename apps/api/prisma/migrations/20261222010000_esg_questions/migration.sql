-- AlterTable
ALTER TABLE "EsgAnswer" ADD COLUMN     "questionId" TEXT;

-- AlterTable
ALTER TABLE "EsgSurvey" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'TEMAS';

-- CreateTable
CREATE TABLE "EsgQuestion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "topicCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "topicIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "linkValidated" BOOLEAN NOT NULL DEFAULT false,
    "linkValidatedByName" TEXT,
    "dimensions" TEXT[] DEFAULT ARRAY['IMPACTO', 'FINANCEIRA']::TEXT[],
    "options" JSONB NOT NULL DEFAULT '[]',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EsgQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EsgQuestion_tenantId_surveyId_idx" ON "EsgQuestion"("tenantId", "surveyId");

-- CreateIndex
CREATE UNIQUE INDEX "EsgQuestion_surveyId_externalId_key" ON "EsgQuestion"("surveyId", "externalId");

-- CreateIndex
CREATE INDEX "EsgAnswer_questionId_idx" ON "EsgAnswer"("questionId");

-- AddForeignKey
ALTER TABLE "EsgAnswer" ADD CONSTRAINT "EsgAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "EsgQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EsgQuestion" ADD CONSTRAINT "EsgQuestion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EsgQuestion" ADD CONSTRAINT "EsgQuestion_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "EsgSurvey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

