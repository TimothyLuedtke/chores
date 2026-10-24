-- AlterTable
ALTER TABLE "ProjectStep" ADD COLUMN     "plannedOn" DATE;

-- CreateIndex
CREATE INDEX "ProjectStep_plannedOn_idx" ON "ProjectStep"("plannedOn");
