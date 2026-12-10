-- Payments: several bank credits per order, deductions with a review status, supporting documents
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'PAYMENT_DOCUMENT';

DROP INDEX IF EXISTS "Payment_supplyOrderId_key";
CREATE INDEX "Payment_supplyOrderId_idx" ON "Payment"("supplyOrderId");
ALTER TABLE "Payment" ADD COLUMN "docIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Deduction" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACCEPTED';
