-- CRAC recorded on its own (expected date, actual date, number, certificate) and the invoiced amount
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'CRAC_CERTIFICATE';

ALTER TABLE "SupplyOrder" ADD COLUMN "cracExpectedOn" TIMESTAMP(3);
ALTER TABLE "SupplyOrder" ADD COLUMN "cracOn" TIMESTAMP(3);
ALTER TABLE "SupplyOrder" ADD COLUMN "cracNumber" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "amount" DECIMAL(14,2);

-- Orders invoiced before: their CRAC date becomes the actual CRAC date
UPDATE "SupplyOrder" so SET "cracOn" = i."cracDate" FROM "Invoice" i WHERE i."supplyOrderId" = so."id";
