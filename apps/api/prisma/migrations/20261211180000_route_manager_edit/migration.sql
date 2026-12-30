-- Correção de trecho de rota pelo gestor e correção do km do veículo (com quem, quando e por quê).
ALTER TABLE "RouteLeg" ADD COLUMN "editedByName" TEXT, ADD COLUMN "editedAt" TIMESTAMP(3), ADD COLUMN "editNote" TEXT;
ALTER TABLE "Vehicle" ADD COLUMN "mileageNote" TEXT, ADD COLUMN "mileageEditedBy" TEXT, ADD COLUMN "mileageEditedAt" TIMESTAMP(3);
