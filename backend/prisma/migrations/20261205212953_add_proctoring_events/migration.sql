-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "McqEventType" ADD VALUE 'FACE_NOT_DETECTED';
ALTER TYPE "McqEventType" ADD VALUE 'SOUND_DETECTED';
ALTER TYPE "McqEventType" ADD VALUE 'RESUMED_AFTER_EXIT';
