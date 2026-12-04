-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "cnhCategory" TEXT,
ADD COLUMN     "cnhExpiresAt" DATE,
ADD COLUMN     "cnhNumber" TEXT;

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "crlvExpiresAt" DATE,
ADD COLUMN     "insuranceExpiresAt" DATE,
ADD COLUMN     "tachographExpiresAt" DATE;

