-- Até 3 fotos por item do checklist (a primeira continua em "photoUrl").
ALTER TABLE "ChecklistAnswer" ADD COLUMN "photoUrls" TEXT[] DEFAULT ARRAY[]::TEXT[];
UPDATE "ChecklistAnswer" SET "photoUrls" = ARRAY["photoUrl"] WHERE "photoUrl" IS NOT NULL;
