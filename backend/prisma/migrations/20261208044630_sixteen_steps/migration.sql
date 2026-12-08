-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'PERFORMANCE_CERTIFICATE';
ALTER TYPE "DocumentType" ADD VALUE 'EPBG_DOCUMENT';
ALTER TYPE "DocumentType" ADD VALUE 'INVOICE_DOCUMENT';
ALTER TYPE "DocumentType" ADD VALUE 'CORRIGENDUM';
ALTER TYPE "DocumentType" ADD VALUE 'REPRESENTATION_LETTER';
ALTER TYPE "DocumentType" ADD VALUE 'BUYER_LETTER';

-- AlterEnum
ALTER TYPE "OrderStage" ADD VALUE 'INVOICED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TenderState" ADD VALUE 'WON_MATCHED';
ALTER TYPE "TenderState" ADD VALUE 'DISQUALIFIED';

-- AlterTable
ALTER TABLE "Atp" ADD COLUMN     "perfCertDocId" TEXT,
ADD COLUMN     "perfCertRequestedOn" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "amountExpected" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "SupplyOrder" ADD COLUMN     "gemContractNo" TEXT,
ADD COLUMN     "orderValue" DECIMAL(14,2),
ADD COLUMN     "quantity" INTEGER,
ADD COLUMN     "warrantyEndsOn" TIMESTAMP(3),
ADD COLUMN     "warrantyMonths" INTEGER;

-- AlterTable
ALTER TABLE "Tender" ADD COLUMN     "autoExtendDays" INTEGER,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledOn" TIMESTAMP(3),
ADD COLUMN     "emdExempt" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "lossCategory" TEXT,
ADD COLUMN     "noBidCategory" TEXT;

-- CreateTable
CREATE TABLE "BidItem" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "item" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'Nos',
    "qty" INTEGER NOT NULL,
    "costPerUnit" DECIMAL(14,2),
    "quotedPerUnit" DECIMAL(14,2),
    "finalPerUnit" DECIMAL(14,2),

    CONSTRAINT "BidItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Corrigendum" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "issuedOn" TIMESTAMP(3) NOT NULL,
    "summary" TEXT NOT NULL,
    "newBidEnd" TIMESTAMP(3),
    "newBidOpening" TIMESTAMP(3),
    "specChanged" BOOLEAN NOT NULL DEFAULT false,
    "docId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Corrigendum_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClarificationQuery" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "question" TEXT NOT NULL,
    "replyDue" TIMESTAMP(3) NOT NULL,
    "reply" TEXT,
    "repliedAt" TIMESTAMP(3),
    "ownerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClarificationQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReverseAuction" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "at" TIMESTAMP(3),
    "madeRa" BOOLEAN,
    "startPrice" DECIMAL(14,2),
    "finalPrice" DECIMAL(14,2),
    "closingRank" INTEGER,

    CONSTRAINT "ReverseAuction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchingOffer" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "receivedOn" TIMESTAMP(3) NOT NULL,
    "preference" TEXT NOT NULL,
    "priceToMatch" DECIMAL(14,2) NOT NULL,
    "respondBy" TIMESTAMP(3) NOT NULL,
    "decision" TEXT,
    "quantityAwarded" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,

    CONSTRAINT "MatchingOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Representation" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "disqualifiedOn" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "deadline" TIMESTAMP(3),
    "filedOn" TIMESTAMP(3),
    "filedById" TEXT,
    "letterDocId" TEXT,
    "outcome" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "Representation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Epbg" (
    "id" TEXT NOT NULL,
    "supplyOrderId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "submittedOn" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "docId" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Epbg_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Consignment" (
    "id" TEXT NOT NULL,
    "supplyOrderId" TEXT NOT NULL,
    "lot" INTEGER NOT NULL,
    "dispatchDate" TIMESTAMP(3),
    "qty" INTEGER NOT NULL,
    "challanDocId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "deliveredOn" TIMESTAMP(3),

    CONSTRAINT "Consignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryExtension" (
    "id" TEXT NOT NULL,
    "supplyOrderId" TEXT NOT NULL,
    "requestedOn" TIMESTAMP(3) NOT NULL,
    "newDeliverBy" TIMESTAMP(3) NOT NULL,
    "approved" BOOLEAN,
    "ldPercent" DECIMAL(5,2),
    "ldAmount" DECIMAL(14,2),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryExtension_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuantityChange" (
    "id" TEXT NOT NULL,
    "supplyOrderId" TEXT NOT NULL,
    "changedOn" TIMESTAMP(3) NOT NULL,
    "qtyBefore" INTEGER NOT NULL,
    "qtyAfter" INTEGER NOT NULL,
    "buyerLetterDocId" TEXT,
    "newDeliverBy" TIMESTAMP(3),
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuantityChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "supplyOrderId" TEXT NOT NULL,
    "cracDate" TIMESTAMP(3) NOT NULL,
    "invoiceNo" TEXT NOT NULL,
    "invoiceDate" TIMESTAMP(3) NOT NULL,
    "expectedPaymentOn" TIMESTAMP(3),
    "docId" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deduction" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "note" TEXT,

    CONSTRAINT "Deduction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BidItem_tenderId_idx" ON "BidItem"("tenderId");

-- CreateIndex
CREATE INDEX "Corrigendum_tenderId_idx" ON "Corrigendum"("tenderId");

-- CreateIndex
CREATE INDEX "ClarificationQuery_tenderId_idx" ON "ClarificationQuery"("tenderId");

-- CreateIndex
CREATE UNIQUE INDEX "ReverseAuction_tenderId_key" ON "ReverseAuction"("tenderId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchingOffer_tenderId_key" ON "MatchingOffer"("tenderId");

-- CreateIndex
CREATE UNIQUE INDEX "Representation_tenderId_key" ON "Representation"("tenderId");

-- CreateIndex
CREATE UNIQUE INDEX "Epbg_supplyOrderId_key" ON "Epbg"("supplyOrderId");

-- CreateIndex
CREATE INDEX "Consignment_supplyOrderId_idx" ON "Consignment"("supplyOrderId");

-- CreateIndex
CREATE INDEX "DeliveryExtension_supplyOrderId_idx" ON "DeliveryExtension"("supplyOrderId");

-- CreateIndex
CREATE INDEX "QuantityChange_supplyOrderId_idx" ON "QuantityChange"("supplyOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_supplyOrderId_key" ON "Invoice"("supplyOrderId");

-- CreateIndex
CREATE INDEX "Deduction_paymentId_idx" ON "Deduction"("paymentId");

-- AddForeignKey
ALTER TABLE "BidItem" ADD CONSTRAINT "BidItem_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Corrigendum" ADD CONSTRAINT "Corrigendum_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClarificationQuery" ADD CONSTRAINT "ClarificationQuery_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReverseAuction" ADD CONSTRAINT "ReverseAuction_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchingOffer" ADD CONSTRAINT "MatchingOffer_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Representation" ADD CONSTRAINT "Representation_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Epbg" ADD CONSTRAINT "Epbg_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consignment" ADD CONSTRAINT "Consignment_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryExtension" ADD CONSTRAINT "DeliveryExtension_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuantityChange" ADD CONSTRAINT "QuantityChange_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_supplyOrderId_fkey" FOREIGN KEY ("supplyOrderId") REFERENCES "SupplyOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deduction" ADD CONSTRAINT "Deduction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
