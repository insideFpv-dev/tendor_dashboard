-- CreateTable
CREATE TABLE "FinalBomLine" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "orderedQty" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FinalBomLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinalBomLine_tenderId_idx" ON "FinalBomLine"("tenderId");

-- AddForeignKey
ALTER TABLE "FinalBomLine" ADD CONSTRAINT "FinalBomLine_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "Tender"("id") ON DELETE CASCADE ON UPDATE CASCADE;
