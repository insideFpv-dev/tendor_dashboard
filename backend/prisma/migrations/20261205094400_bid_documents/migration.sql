-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'BID_SUBMISSION';
ALTER TYPE "DocumentType" ADD VALUE 'TEC_DOCUMENT';

-- AlterTable
ALTER TABLE "TenderDocument" ADD COLUMN     "mimeType" TEXT,
ADD COLUMN     "size" INTEGER,
ADD COLUMN     "title" TEXT;
