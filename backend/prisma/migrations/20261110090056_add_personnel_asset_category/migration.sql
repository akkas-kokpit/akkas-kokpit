-- CreateEnum
CREATE TYPE "AssetCategory" AS ENUM ('DESKTOP', 'NOTEBOOK', 'TABLET', 'MONITOR', 'PROJECTOR', 'MOBILE_PHONE', 'DESK_PHONE', 'USB_DRIVE', 'HEADSET', 'OTHER');

-- AlterTable
ALTER TABLE "PersonnelAsset" ADD COLUMN     "category" "AssetCategory" NOT NULL DEFAULT 'NOTEBOOK';

-- CreateIndex
CREATE INDEX "PersonnelAsset_category_idx" ON "PersonnelAsset"("category");
