-- Inspeção aceita com aviso e envios do app com problema (recusados ou aceitos com aviso), para o Painel do dia.
ALTER TABLE "Checklist" ADD COLUMN "syncWarning" TEXT;

CREATE TABLE "SubmissionIssue" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userName" TEXT,
    "vehicleLabel" TEXT,
    "reason" TEXT NOT NULL,
    "accepted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SubmissionIssue_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SubmissionIssue_tenantId_createdAt_idx" ON "SubmissionIssue"("tenantId", "createdAt");
ALTER TABLE "SubmissionIssue" ADD CONSTRAINT "SubmissionIssue_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
