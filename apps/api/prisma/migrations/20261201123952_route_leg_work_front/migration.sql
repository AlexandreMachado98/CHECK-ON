-- AlterTable
ALTER TABLE "RouteLeg" ADD COLUMN     "workFrontId" TEXT;

-- AddForeignKey
ALTER TABLE "RouteLeg" ADD CONSTRAINT "RouteLeg_workFrontId_fkey" FOREIGN KEY ("workFrontId") REFERENCES "WorkFront"("id") ON DELETE SET NULL ON UPDATE CASCADE;
