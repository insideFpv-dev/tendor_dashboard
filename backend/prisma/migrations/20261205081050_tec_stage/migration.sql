-- CreateEnum
CREATE TYPE "TecSide" AS ENUM ('TECH', 'SALES');

-- AlterEnum
ALTER TYPE "TenderStatus" ADD VALUE 'TEC';

-- AlterTable
ALTER TABLE "BidResult" ADD COLUMN     "attendedTec" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Tender" ADD COLUMN     "tecVenue" TEXT;

-- CreateTable
CREATE TABLE "TecAttendee" (
    "tenderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "side" "TecSide" NOT NULL,

    CONSTRAINT "TecAttendee_pkey" PRIMARY KEY ("tenderId","userId")
);

-- AddForeignKey
ALTER TABLE "TecAttendee" ADD CONSTRAINT "TecAttendee_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TecAttendee" ADD CONSTRAINT "TecAttendee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
