-- CreateEnum
CREATE TYPE "ShipmentDirection" AS ENUM ('INCOMING', 'OUTGOING');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('WAITING', 'SHIPPED', 'DELIVERED', 'FORWARDED', 'RETURNED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AuditModule" ADD VALUE 'SHIPMENT';

-- CreateTable
CREATE TABLE "ShipmentCarrier" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "trackingUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShipmentCarrier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentPackageType" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isOfficial" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShipmentPackageType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "reminderDays" INTEGER NOT NULL DEFAULT 3,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShipmentSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shipment" (
    "id" SERIAL NOT NULL,
    "direction" "ShipmentDirection" NOT NULL,
    "status" "ShipmentStatus" NOT NULL,
    "carrierId" INTEGER,
    "trackingNo" TEXT,
    "packageTypeId" INTEGER NOT NULL,
    "pieces" INTEGER NOT NULL DEFAULT 1,
    "locationId" INTEGER,
    "employeeId" INTEGER,
    "senderName" TEXT,
    "recipientName" TEXT,
    "recipientCompany" TEXT,
    "recipientAddress" TEXT,
    "recipientPhone" TEXT,
    "note" TEXT,
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "deliveredTo" TEXT,
    "closeNote" TEXT,
    "createdById" INTEGER NOT NULL,
    "closedById" INTEGER,
    "employeeSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentCarrier_name_key" ON "ShipmentCarrier"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentPackageType_name_key" ON "ShipmentPackageType"("name");

-- CreateIndex
CREATE INDEX "Shipment_direction_status_idx" ON "Shipment"("direction", "status");

-- CreateIndex
CREATE INDEX "Shipment_status_registeredAt_idx" ON "Shipment"("status", "registeredAt");

-- CreateIndex
CREATE INDEX "Shipment_employeeId_registeredAt_idx" ON "Shipment"("employeeId", "registeredAt");

-- CreateIndex
CREATE INDEX "Shipment_closedAt_idx" ON "Shipment"("closedAt");

-- CreateIndex
CREATE INDEX "Shipment_trackingNo_idx" ON "Shipment"("trackingNo");

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_carrierId_fkey" FOREIGN KEY ("carrierId") REFERENCES "ShipmentCarrier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_packageTypeId_fkey" FOREIGN KEY ("packageTypeId") REFERENCES "ShipmentPackageType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "VisitLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Varsayılan listeler: firma bunları "Kargo Ayarları" ekranından değiştirir.
-- Takip bağlantısında {takipNo} yerine takip numarası yazılır. Yurtiçi
-- firmaların kendi takip adresleri sık değiştiği için 17track kullanılıyor;
-- firma isterse ayarlardan kargo firmasının kendi adresini yazar.
INSERT INTO "ShipmentCarrier" ("name", "trackingUrl", "sortOrder", "updatedAt")
VALUES
    ('Yurtiçi Kargo', 'https://t.17track.net/tr#nums={takipNo}', 0, CURRENT_TIMESTAMP),
    ('Aras Kargo', 'https://t.17track.net/tr#nums={takipNo}', 1, CURRENT_TIMESTAMP),
    ('MNG / DHL eCommerce', 'https://t.17track.net/tr#nums={takipNo}', 2, CURRENT_TIMESTAMP),
    ('PTT Kargo', 'https://t.17track.net/tr#nums={takipNo}', 3, CURRENT_TIMESTAMP),
    ('Sürat Kargo', 'https://t.17track.net/tr#nums={takipNo}', 4, CURRENT_TIMESTAMP),
    ('UPS', 'https://www.ups.com/track?tracknum={takipNo}', 5, CURRENT_TIMESTAMP),
    ('DHL Express', 'https://www.dhl.com/tr-tr/home/tracking.html?tracking-id={takipNo}', 6, CURRENT_TIMESTAMP),
    ('Moto kurye', NULL, 7, CURRENT_TIMESTAMP),
    ('Elden teslim', NULL, 8, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

INSERT INTO "ShipmentPackageType" ("name", "isOfficial", "sortOrder", "updatedAt")
VALUES
    ('Zarf', false, 0, CURRENT_TIMESTAMP),
    ('Koli', false, 1, CURRENT_TIMESTAMP),
    ('Evrak', false, 2, CURRENT_TIMESTAMP),
    ('Tebligat / resmi evrak', true, 3, CURRENT_TIMESTAMP),
    ('Diğer', false, 4, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

INSERT INTO "ShipmentSettings" ("id", "reminderDays", "updatedAt")
VALUES (1, 3, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

-- Admin rolüne kargo yönetimi ve ayar izinleri. "Kargolarım" çalışan
-- sayfası olduğu için Yetkilendirme'den rollere açılır.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'shipments:manage' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'shipments:settings' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;