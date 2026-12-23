-- AlterTable
ALTER TABLE "EsgActionPlan" ADD COLUMN     "opportunity" TEXT,
ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'MEDIA',
ADD COLUMN     "suggested" BOOLEAN NOT NULL DEFAULT false;

