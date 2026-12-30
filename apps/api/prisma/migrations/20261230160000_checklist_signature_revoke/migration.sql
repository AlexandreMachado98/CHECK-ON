-- Exclusão da assinatura da conferência: o registro fica (auditoria e página de verificação mostram
-- "assinatura excluída"), marcado com quem excluiu, quando e o motivo.
ALTER TABLE "ChecklistSignature" ADD COLUMN "revokedAt" TIMESTAMP(3);
ALTER TABLE "ChecklistSignature" ADD COLUMN "revokedById" TEXT;
ALTER TABLE "ChecklistSignature" ADD COLUMN "revokedByName" TEXT;
ALTER TABLE "ChecklistSignature" ADD COLUMN "revokedReason" TEXT;

-- Uma assinatura válida por pessoa e checklist; depois de excluída, a pessoa pode assinar de novo.
-- (Índice parcial: o Prisma não descreve no schema, por isso o schema tem só o índice comum.)
DROP INDEX "ChecklistSignature_checklistId_userId_key";
CREATE INDEX "ChecklistSignature_checklistId_userId_idx" ON "ChecklistSignature"("checklistId", "userId");
CREATE UNIQUE INDEX "ChecklistSignature_active_checklist_user_key" ON "ChecklistSignature"("checklistId", "userId") WHERE "revokedAt" IS NULL;
