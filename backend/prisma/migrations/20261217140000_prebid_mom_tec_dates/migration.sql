-- Minutes of the pre-bid meeting (required to finish step 5 when we attend)
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'PREBID_MOM';
-- TEC is now a date range without a time: last day (first day stays in tecDateTime)
ALTER TABLE "Tender" ADD COLUMN "tecDateTo" TIMESTAMP(3);
UPDATE "Tender" SET "tecDateTo" = "tecDateTime" WHERE "tecDateTime" IS NOT NULL;
