-- Warranty: start date and remarks; performance certificate: follow-up, receipt date, remarks
ALTER TABLE "SupplyOrder" ADD COLUMN "warrantyStartsOn" TIMESTAMP(3);
ALTER TABLE "SupplyOrder" ADD COLUMN "warrantyNote" TEXT;
ALTER TABLE "Atp" ADD COLUMN "perfCertFollowUpOn" TIMESTAMP(3);
ALTER TABLE "Atp" ADD COLUMN "perfCertReceivedOn" TIMESTAMP(3);
ALTER TABLE "Atp" ADD COLUMN "perfCertNote" TEXT;

-- Existing warranties start at ATP acceptance; certificates already attached count as received then
UPDATE "SupplyOrder" so SET "warrantyStartsOn" = a."completedAt" FROM "Atp" a WHERE a."supplyOrderId" = so."id" AND a."completedAt" IS NOT NULL;
UPDATE "Atp" a SET "perfCertReceivedOn" = d."uploadedAt" FROM "TenderDocument" d WHERE d."id" = a."perfCertDocId";
