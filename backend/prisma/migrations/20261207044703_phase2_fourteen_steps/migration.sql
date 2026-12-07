-- CreateEnum
CREATE TYPE "TenderState" AS ENUM ('OPEN', 'NO_BID', 'WON', 'LOST', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SpecResult" AS ENUM ('MET', 'NOT_MET', 'DEVIATION');

-- CreateEnum
CREATE TYPE "ContactRole" AS ENUM ('CO', 'TWO_IC', 'PROJECT_OFFICER', 'OTHER');

-- CreateEnum
CREATE TYPE "CompetitorType" AS ENUM ('OEM', 'TRADER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "CalendarKind" AS ENUM ('PREBID', 'TEC', 'ATP');

-- CreateEnum
CREATE TYPE "CalendarStatus" AS ENUM ('SCHEDULED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OrderStage" AS ENUM ('SUPPLY_ORDER', 'DELIVERY', 'ATP', 'COMPLETED', 'PAYMENT_RECEIVED');

-- CreateEnum
CREATE TYPE "DocumentStage" AS ENUM ('BID', 'TEC', 'ORDER', 'DELIVERY', 'ATP');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'DELIVERY_CHALLAN';
ALTER TYPE "DocumentType" ADD VALUE 'ACCEPTANCE_LETTER';
ALTER TYPE "DocumentType" ADD VALUE 'TRAINING_SHEET';
ALTER TYPE "DocumentType" ADD VALUE 'ATP_CERTIFICATE';

-- AlterTable
ALTER TABLE "Tender" ADD COLUMN     "appliedAt" TIMESTAMP(3),
ADD COLUMN     "bidOpeningAt" TIMESTAMP(3),
ADD COLUMN     "bidType" TEXT,
ADD COLUMN     "currentStep" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "department" TEXT,
ADD COLUMN     "experienceYears" INTEGER,
ADD COLUMN     "lostReason" TEXT,
ADD COLUMN     "miiClass1Required" BOOLEAN,
ADD COLUMN     "ministry" TEXT,
ADD COLUMN     "mseRelaxation" BOOLEAN,
ADD COLUMN     "noBidReason" TEXT,
ADD COLUMN     "offerValidityDays" INTEGER,
ADD COLUMN     "onHold" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "organisation" TEXT,
ADD COLUMN     "pastPerformancePct" INTEGER,
ADD COLUMN     "raRule" TEXT,
ADD COLUMN     "reverseAuction" BOOLEAN,
ADD COLUMN     "startupRelaxation" BOOLEAN,
ADD COLUMN     "state" "TenderState" NOT NULL DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "TenderDocument" ADD COLUMN     "stage" "DocumentStage" NOT NULL DEFAULT 'BID',
ADD COLUMN     "supplyOrderId" TEXT;

-- CreateTable
CREATE TABLE "SpecRequirement" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "text" TEXT NOT NULL,
    "result" "SpecResult",
    "note" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "SpecRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "unitName" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "organisation" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "role" "ContactRole" NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Competitor" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "type" "CompetitorType" NOT NULL DEFAULT 'UNKNOWN',
    "class1" BOOLEAN,
    "isOurCompany" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Competitor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenderCompetitor" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "competitorId" TEXT NOT NULL,
    "attendedTec" BOOLEAN NOT NULL DEFAULT true,
    "qualified" BOOLEAN,
    "finalPrice" DECIMAL(14,2),
    "rank" INTEGER,

    CONSTRAINT "TenderCompetitor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarEvent" (
    "id" TEXT NOT NULL,
    "kind" "CalendarKind" NOT NULL,
    "tenderId" TEXT,
    "supplyOrderId" TEXT,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3),
    "location" TEXT,
    "status" "CalendarStatus" NOT NULL DEFAULT 'SCHEDULED',
    "googleEventId" TEXT,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyOrder" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "orderNo" TEXT,
    "orderDate" TIMESTAMP(3) NOT NULL,
    "daysToDeliver" INTEGER NOT NULL,
    "deliverBy" TIMESTAMP(3) NOT NULL,
    "deliveryCity" TEXT,
    "deliveryState" TEXT,
    "transitDays" INTEGER,
    "dispatchBy" TIMESTAMP(3),
    "erpBomName" TEXT,
    "stage" "OrderStage" NOT NULL DEFAULT 'SUPPLY_ORDER',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplyOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" TEXT NOT NULL,
    "supplyOrderId" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3),
    "challanDocId" TEXT,
    "acceptanceLetterDocId" TEXT,
    "trainingSheetDocId" TEXT,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryLine" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "orderedQty" INTEGER NOT NULL,
    "deliveredQty" INTEGER,

    CONSTRAINT "DeliveryLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Atp" (
    "id" TEXT NOT NULL,
    "supplyOrderId" TEXT NOT NULL,
    "at" TIMESTAMP(3),
    "location" TEXT,
    "techTeam" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "salesTeam" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dronesTested" INTEGER,
    "dronesPassed" INTEGER,
    "certificateDocId" TEXT,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "Atp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "supplyOrderId" TEXT NOT NULL,
    "receivedOn" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "bankRef" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransitTime" (
    "id" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "days" INTEGER NOT NULL,

    CONSTRAINT "TransitTime_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SpecRequirement_tenderId_position_idx" ON "SpecRequirement"("tenderId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_nameKey_key" ON "Customer"("nameKey");

-- CreateIndex
CREATE INDEX "Contact_customerId_idx" ON "Contact"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Competitor_nameKey_key" ON "Competitor"("nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "TenderCompetitor_tenderId_competitorId_key" ON "TenderCompetitor"("tenderId", "competitorId");

-- CreateIndex
CREATE INDEX "CalendarEvent_start_idx" ON "CalendarEvent"("start");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyOrder_tenderId_key" ON "SupplyOrder"("tenderId");

-- CreateIndex
CREATE INDEX "SupplyOrder_stage_idx" ON "SupplyOrder"("stage");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_supplyOrderId_key" ON "Delivery"("supplyOrderId");

-- CreateIndex
CREATE INDEX "DeliveryLine_deliveryId_idx" ON "DeliveryLine"("deliveryId");

-- CreateIndex
CREATE UNIQUE INDEX "Atp_supplyOrderId_key" ON "Atp"("supplyOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_supplyOrderId_key" ON "Payment"("supplyOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "TransitTime_key_key" ON "TransitTime"("key");

-- CreateIndex
CREATE INDEX "Tender_state_currentStep_idx" ON "Tender"("state", "currentStep");

-- CreateIndex
CREATE INDEX "TenderDocument_tenderId_stage_idx" ON "TenderDocument"("tenderId", "stage");

-- AddForeignKey
ALTER TABLE "Tender" ADD CONSTRAINT "Tender_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenderDocument" ADD CONSTRAINT "TenderDocument_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecRequirement" ADD CONSTRAINT "SpecRequirement_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecRequirement" ADD CONSTRAINT "SpecRequirement_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenderCompetitor" ADD CONSTRAINT "TenderCompetitor_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenderCompetitor" ADD CONSTRAINT "TenderCompetitor_competitorId_fkey" FOREIGN KEY ("competitorId") REFERENCES "Competitor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyOrder" ADD CONSTRAINT "SupplyOrder_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyOrder" ADD CONSTRAINT "SupplyOrder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryLine" ADD CONSTRAINT "DeliveryLine_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Atp" ADD CONSTRAINT "Atp_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
