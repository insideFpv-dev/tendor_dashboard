-- AlterTable
ALTER TABLE "CalendarEvent" ADD COLUMN     "syncError" TEXT;

-- AlterTable
ALTER TABLE "SupplyOrder" ADD COLUMN     "erpError" TEXT,
ADD COLUMN     "erpSyncedAt" TIMESTAMP(3);
