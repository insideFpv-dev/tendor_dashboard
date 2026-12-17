-- Delivery time in days (as GeM gives it), replacing months
ALTER TABLE "Tender" ADD COLUMN "deliveryDays" INTEGER;
UPDATE "Tender" SET "deliveryDays" = ROUND("deliveryMonths" * 30) WHERE "deliveryMonths" IS NOT NULL;
