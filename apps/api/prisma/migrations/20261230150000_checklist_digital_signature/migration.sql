-- Assinatura eletrônica avançada da conferência do checklist (Lei 14.063/2020, art. 4º, II):
-- confirmada com a senha da conta, com código de verificação público e selo Ed25519 da plataforma.
-- As assinaturas antigas (imagem desenhada) continuam valendo e aparecem como "IMAGEM".
ALTER TABLE "ChecklistSignature" ALTER COLUMN "imageUrl" DROP NOT NULL;
ALTER TABLE "ChecklistSignature" ADD COLUMN "method" TEXT NOT NULL DEFAULT 'IMAGEM';
ALTER TABLE "ChecklistSignature" ADD COLUMN "code" TEXT;
ALTER TABLE "ChecklistSignature" ADD COLUMN "email" TEXT;
ALTER TABLE "ChecklistSignature" ADD COLUMN "seal" TEXT;
ALTER TABLE "ChecklistSignature" ADD COLUMN "sealKeyId" TEXT;
CREATE UNIQUE INDEX "ChecklistSignature_code_key" ON "ChecklistSignature"("code");
