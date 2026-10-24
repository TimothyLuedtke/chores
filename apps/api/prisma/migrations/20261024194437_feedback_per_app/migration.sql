-- CreateEnum
CREATE TYPE "FeedbackApp" AS ENUM ('CHORES', 'PROJECTS');

-- DropIndex
DROP INDEX "Feedback_householdId_updatedAt_idx";

-- AlterTable
ALTER TABLE "Feedback" ADD COLUMN     "app" "FeedbackApp" NOT NULL DEFAULT 'CHORES';

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "projectsFeedbackSeenAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Feedback_householdId_app_updatedAt_idx" ON "Feedback"("householdId", "app", "updatedAt");
