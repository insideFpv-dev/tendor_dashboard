-- Standard specs (range, flight time, payload…) read from the tech specification, and the reading status
ALTER TABLE "Tender" ADD COLUMN "specs" JSONB;
ALTER TABLE "Tender" ADD COLUMN "specsStatus" TEXT;
