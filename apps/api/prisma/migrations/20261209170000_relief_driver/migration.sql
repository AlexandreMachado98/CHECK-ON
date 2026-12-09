-- Folguista: cobre as folgas de um grupo de motoristas.
ALTER TABLE "Employee" ADD COLUMN "isRelief" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Employee" ADD COLUMN "reliefId" TEXT;
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_reliefId_fkey" FOREIGN KEY ("reliefId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
