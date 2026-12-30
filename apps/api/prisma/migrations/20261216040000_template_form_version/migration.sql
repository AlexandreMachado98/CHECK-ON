-- Versão do formulário do cliente no modelo de checklist e no checklist feito.
ALTER TABLE "Template" ADD COLUMN "formVersion" TEXT;
ALTER TABLE "Template" ADD COLUMN "formUpdatedAt" DATE;
ALTER TABLE "Checklist" ADD COLUMN "formVersion" TEXT;
