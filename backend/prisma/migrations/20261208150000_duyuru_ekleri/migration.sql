-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN     "imageFileName" TEXT,
ADD COLUMN     "imageSize" INTEGER,
ADD COLUMN     "imageStoredName" TEXT;

-- CreateTable
CREATE TABLE "AnnouncementAttachment" (
    "id" SERIAL NOT NULL,
    "announcementId" INTEGER NOT NULL,
    "storedName" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnnouncementAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnnouncementAttachment_announcementId_idx" ON "AnnouncementAttachment"("announcementId");

-- AddForeignKey
ALTER TABLE "AnnouncementAttachment" ADD CONSTRAINT "AnnouncementAttachment_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
