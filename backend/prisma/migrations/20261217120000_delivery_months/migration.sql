-- Delivery time from the bid, in months (replaces offer validity on the bid details form)
ALTER TABLE "Tender" ADD COLUMN "deliveryMonths" DOUBLE PRECISION;
