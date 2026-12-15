-- KİS: 10 Aralık'ta herkes grup kurabildiği için "KİS'te grup kur"
-- (chat:create-group) bütün rollere otomatik verilmişti. KİS'i kimin
-- kullanacağı artık Yetkilendirme'den seçildiği için, "KİS'i görüntüle"
-- (chat:use) olmayan rollerdeki grup kurma ve toplu mesaj izinleri kaldırılır
-- (bu rollerde zaten işe yaramıyorlardı). Admin (sabit rol) olduğu gibi kalır.
-- Kişiye özel izinlerde de aynı temizlik yapılır.

DELETE FROM "RolePermission" rp
USING "Role" r
WHERE rp."roleId" = r."id"
  AND r."isSystem" = false
  AND rp."permission" IN ('chat:create-group', 'chat:broadcast')
  AND NOT EXISTS (
    SELECT 1 FROM "RolePermission" u
    WHERE u."roleId" = r."id" AND u."permission" = 'chat:use'
  );

DELETE FROM "UserPermission" up
WHERE up."permission" IN ('chat:create-group', 'chat:broadcast')
  AND NOT EXISTS (
    SELECT 1 FROM "UserPermission" u
    WHERE u."userId" = up."userId" AND u."permission" = 'chat:use'
  )
  AND NOT EXISTS (
    SELECT 1 FROM "UserRoleAssignment" a
    JOIN "RolePermission" rp ON rp."roleId" = a."roleId" AND rp."permission" = 'chat:use'
    WHERE a."userId" = up."userId"
  );
