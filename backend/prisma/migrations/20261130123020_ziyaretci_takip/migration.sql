-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('EXPECTED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AuditModule" ADD VALUE 'VISITOR';

-- CreateTable
CREATE TABLE "VisitLocation" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisitLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingRoom" (
    "id" SERIAL NOT NULL,
    "locationId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MeetingRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitPurpose" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisitPurpose_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Visit" (
    "id" SERIAL NOT NULL,
    "visitorName" TEXT NOT NULL,
    "company" TEXT,
    "phone" TEXT,
    "guestCount" INTEGER NOT NULL DEFAULT 1,
    "hostId" INTEGER NOT NULL,
    "purposeId" INTEGER NOT NULL,
    "locationId" INTEGER NOT NULL,
    "roomId" INTEGER,
    "status" "VisitStatus" NOT NULL,
    "expectedAt" TIMESTAMP(3),
    "checkedInAt" TIMESTAMP(3),
    "checkedOutAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "badgeNo" TEXT,
    "note" TEXT,
    "noticeShown" BOOLEAN NOT NULL DEFAULT false,
    "createdById" INTEGER NOT NULL,
    "checkedInById" INTEGER,
    "checkedOutById" INTEGER,
    "hostSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VisitLocation_name_key" ON "VisitLocation"("name");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingRoom_locationId_name_key" ON "MeetingRoom"("locationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "VisitPurpose_name_key" ON "VisitPurpose"("name");

-- CreateIndex
CREATE INDEX "Visit_status_expectedAt_idx" ON "Visit"("status", "expectedAt");

-- CreateIndex
CREATE INDEX "Visit_status_checkedInAt_idx" ON "Visit"("status", "checkedInAt");

-- CreateIndex
CREATE INDEX "Visit_status_checkedOutAt_idx" ON "Visit"("status", "checkedOutAt");

-- CreateIndex
CREATE INDEX "Visit_hostId_createdAt_idx" ON "Visit"("hostId", "createdAt");

-- CreateIndex
CREATE INDEX "Visit_locationId_status_idx" ON "Visit"("locationId", "status");

-- AddForeignKey
ALTER TABLE "MeetingRoom" ADD CONSTRAINT "MeetingRoom_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "VisitLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_purposeId_fkey" FOREIGN KEY ("purposeId") REFERENCES "VisitPurpose"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "VisitLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "MeetingRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_checkedInById_fkey" FOREIGN KEY ("checkedInById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_checkedOutById_fkey" FOREIGN KEY ("checkedOutById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Varsayılan liste: her kurulum tek lokasyon ve yaygın ziyaret amaçlarıyla
-- başlar. Firma bunları "Ziyaretçi Ayarları" ekranından değiştirir.
INSERT INTO "VisitLocation" ("name", "sortOrder", "updatedAt")
VALUES ('Merkez Ofis', 0, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

INSERT INTO "VisitPurpose" ("name", "sortOrder", "updatedAt")
VALUES
    ('Toplantı', 0, CURRENT_TIMESTAMP),
    ('Müşteri görüşmesi', 1, CURRENT_TIMESTAMP),
    ('Mülakat', 2, CURRENT_TIMESTAMP),
    ('Servis / teknik', 3, CURRENT_TIMESTAMP),
    ('Teslimat', 4, CURRENT_TIMESTAMP),
    ('Diğer', 5, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

-- Admin rolüne ziyaretçi yönetimi ve ayar izinleri (Admin'in izinleri
-- kutularla saklanıyor; yeni izin kendiliğinden eklenmez). "Ziyaretçilerim"
-- çalışan sayfası olduğu için Yetkilendirme'den rollere açılır.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'visitors:manage' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'visitors:settings' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;