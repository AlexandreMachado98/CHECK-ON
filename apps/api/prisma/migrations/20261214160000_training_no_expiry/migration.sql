-- Certificado com validade indeterminada (ex.: curso de transporte coletivo).
ALTER TABLE "EmployeeTraining" ADD COLUMN "noExpiry" BOOLEAN NOT NULL DEFAULT false;
