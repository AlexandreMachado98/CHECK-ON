-- Assinatura eletrônica de conferência dos checklists (Supervisor ou TST) e assinatura salva do responsável.
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "signatureUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "signatureUrl" TEXT;

-- CreateTable
CREATE TABLE "ChecklistSignature" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "checklistId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChecklistSignature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChecklistSignature_tenantId_signedAt_idx" ON "ChecklistSignature"("tenantId", "signedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistSignature_checklistId_userId_key" ON "ChecklistSignature"("checklistId", "userId");

-- AddForeignKey
ALTER TABLE "ChecklistSignature" ADD CONSTRAINT "ChecklistSignature_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistSignature" ADD CONSTRAINT "ChecklistSignature_checklistId_fkey" FOREIGN KEY ("checklistId") REFERENCES "Checklist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

