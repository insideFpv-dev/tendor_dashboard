-- Application documents from a Google Drive folder (step 4)
ALTER TABLE "Tender" ADD COLUMN "appDriveUrl" TEXT;
ALTER TABLE "Tender" ADD COLUMN "appDriveFolderId" TEXT;
ALTER TABLE "Tender" ADD COLUMN "appDriveById" TEXT;
ALTER TABLE "Tender" ADD COLUMN "appDriveSyncedAt" TIMESTAMP(3);
ALTER TABLE "Tender" ADD COLUMN "appDriveError" TEXT;
ALTER TABLE "TenderDocument" ADD COLUMN "driveFileId" TEXT;
CREATE INDEX "TenderDocument_tenderId_driveFileId_idx" ON "TenderDocument"("tenderId", "driveFileId");
