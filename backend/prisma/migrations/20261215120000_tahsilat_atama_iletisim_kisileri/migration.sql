-- Cari Borçlar: tahsilat atamaları ve firma iletişim kişileri

-- Firmaya özel sorumlu
ALTER TABLE "ReceivableFirm" ADD COLUMN "assigneeId" INTEGER;
ALTER TABLE "ReceivableFirm" ADD CONSTRAINT "ReceivableFirm_assigneeId_fkey"
  FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ReceivableFirm_assigneeId_idx" ON "ReceivableFirm"("assigneeId");

-- Tahsilat Takibi değeri → sorumlu
CREATE TABLE "ReceivableCollectorAssignment" (
    "collector" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceivableCollectorAssignment_pkey" PRIMARY KEY ("collector")
);
CREATE INDEX "ReceivableCollectorAssignment_userId_idx" ON "ReceivableCollectorAssignment"("userId");
ALTER TABLE "ReceivableCollectorAssignment" ADD CONSTRAINT "ReceivableCollectorAssignment_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- İletişim kişileri
CREATE TABLE "ReceivableContact" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceivableContact_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReceivableContact_firmId_idx" ON "ReceivableContact"("firmId");
ALTER TABLE "ReceivableContact" ADD CONSTRAINT "ReceivableContact_firmId_fkey"
  FOREIGN KEY ("firmId") REFERENCES "ReceivableFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceivableContact" ADD CONSTRAINT "ReceivableContact_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Kokpit'ten girilmiş numaralar öncelikli iletişim kişisi olur (isim sonradan yazılır)
INSERT INTO "ReceivableContact" ("firmId", "name", "mobile", "isPrimary", "updatedAt")
SELECT "id", '', "mobileOverride", true, CURRENT_TIMESTAMP
FROM "ReceivableFirm" WHERE "mobileOverride" IS NOT NULL;

-- "Tüm tahsilatları gör": bugün Cari Borçlar'ı gören herkes görmeye devam etsin.
-- Kısıtlamak için Yetkilendirme'den bu izin kaldırılır.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'receivables:view-all' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "roleId", 'receivables:view-all' FROM "RolePermission" WHERE "permission" = 'receivables:view'
ON CONFLICT DO NOTHING;

INSERT INTO "UserPermission" ("userId", "permission")
SELECT "userId", 'receivables:view-all' FROM "UserPermission" WHERE "permission" = 'receivables:view'
ON CONFLICT DO NOTHING;
