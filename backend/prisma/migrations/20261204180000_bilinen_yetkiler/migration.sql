-- Kişinin daha önce erişip girdiği sayfaların izinleri (menüdeki "Yeni" etiketi için)
CREATE TABLE "UserKnownPermission" (
    "userId" INTEGER NOT NULL,
    "permission" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserKnownPermission_pkey" PRIMARY KEY ("userId","permission")
);

ALTER TABLE "UserKnownPermission" ADD CONSTRAINT "UserKnownPermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Şu an kişide olan bütün yetkiler "biliniyor" sayılır: ileride rol değişse ya da
-- yetki alınıp yeniden verilse de bunlarda "Yeni" çıkmaz.
INSERT INTO "UserKnownPermission" ("userId", "permission")
SELECT ura."userId", rp."permission"
FROM "UserRoleAssignment" ura
JOIN "RolePermission" rp ON rp."roleId" = ura."roleId"
UNION
SELECT up."userId", up."permission"
FROM "UserPermission" up
ON CONFLICT DO NOTHING;
