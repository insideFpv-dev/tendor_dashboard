-- AlterTable
ALTER TABLE "Tender" ADD COLUMN     "prebidOtherAttendees" TEXT[] DEFAULT ARRAY[]::TEXT[];
