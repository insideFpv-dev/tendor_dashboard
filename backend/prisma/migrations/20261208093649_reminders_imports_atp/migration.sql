-- AlterEnum
ALTER TYPE "DocumentType" ADD VALUE 'ATP_PHOTO';

-- AlterTable
ALTER TABLE "Atp" ADD COLUMN     "failureNote" TEXT;

-- AlterTable
ALTER TABLE "ClarificationQuery" ADD COLUMN     "escalatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Tender" ADD COLUMN     "importBatchId" TEXT;

-- CreateTable
CREATE TABLE "ReminderRule" (
    "event" TEXT NOT NULL,
    "offsets" TEXT NOT NULL,
    "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "escalateAfterHours" INTEGER,
    "escalateTo" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderRule_pkey" PRIMARY KEY ("event")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "byId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "rows" INTEGER NOT NULL,
    "created" INTEGER NOT NULL,
    "skipped" INTEGER NOT NULL,
    "errors" INTEGER NOT NULL,
    "customerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "competitorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Tender" ADD CONSTRAINT "Tender_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
