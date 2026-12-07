/*
  Warnings:

  - You are about to drop the column `teamOtherMembers` on the `Tender` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Tender" DROP COLUMN "teamOtherMembers",
ADD COLUMN     "tecOtherSales" TEXT[] DEFAULT ARRAY[]::TEXT[];
