-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'LEGITIMATE', 'VIOLATION', 'UNCLEAR');

-- AlterTable
ALTER TABLE "McqEvent" ADD COLUMN     "cameraFrameUrl" TEXT,
ADD COLUMN     "reviewNotes" TEXT,
ADD COLUMN     "reviewStatus" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedBy" TEXT,
ADD COLUMN     "screenshotUrl" TEXT;

-- CreateIndex
CREATE INDEX "McqEvent_reviewStatus_idx" ON "McqEvent"("reviewStatus");
