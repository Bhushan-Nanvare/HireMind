-- Every step is safe to run twice, so a run cut off part-way can simply be retried

-- Interview answers can be required to be spoken, per job
ALTER TABLE "JobPosting" ADD COLUMN IF NOT EXISTS "voiceOnly" BOOLEAN NOT NULL DEFAULT false;

-- A failed match analysis is retried later instead of being lost
DO $$ BEGIN
  CREATE TYPE "AiStatus" AS ENUM ('READY', 'PENDING', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
ALTER TABLE "Application"
  ADD COLUMN IF NOT EXISTS "aiStatus" "AiStatus" NOT NULL DEFAULT 'READY',
  ADD COLUMN IF NOT EXISTS "aiAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "aiRetryAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Application_jobId_aiStatus_idx" ON "Application"("jobId", "aiStatus");

-- Applications saved without a score by the old fire-and-forget path get retried
UPDATE "Application" SET "aiStatus" = 'PENDING', "aiRetryAt" = CURRENT_TIMESTAMP
WHERE "matchScore" IS NULL AND "aiStatus" = 'READY';

-- New tests record tab switches without auto-submitting; existing tests keep their setting
ALTER TABLE "McqTest" ALTER COLUMN "tabSwitchLimit" SET DEFAULT 0;

-- Only events with a capture need a review
ALTER TABLE "McqEvent" ALTER COLUMN "reviewStatus" DROP NOT NULL, ALTER COLUMN "reviewStatus" DROP DEFAULT;
UPDATE "McqEvent" SET "reviewStatus" = NULL WHERE "cameraFrameUrl" IS NULL AND "screenshotUrl" IS NULL;
DROP INDEX IF EXISTS "McqEvent_reviewStatus_idx";
ALTER TABLE "McqEvent" DROP COLUMN IF EXISTS "reviewedBy";

-- Captures were saved as public URL paths ("/uploads/captures/x.jpg"); store them as relative refs like other uploads
UPDATE "McqEvent" SET "cameraFrameUrl" = substr("cameraFrameUrl", 2) WHERE "cameraFrameUrl" LIKE '/uploads/%';
UPDATE "McqEvent" SET "screenshotUrl" = substr("screenshotUrl", 2) WHERE "screenshotUrl" LIKE '/uploads/%';
