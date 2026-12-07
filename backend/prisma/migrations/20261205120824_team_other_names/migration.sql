-- AlterTable
ALTER TABLE "Tender" ADD COLUMN     "teamOtherMembers" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "tecOtherTech" TEXT[] DEFAULT ARRAY[]::TEXT[];
