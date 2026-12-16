-- KİS yetkileri.
-- "KİS'te grup kur" (chat:create-group): bugüne kadar herkes grup kurabildiği
-- için kimse bu hakkı kaybetmesin diye mevcut bütün rollere (Admin dahil)
-- verilir. Hiç rolü olmayan aktif kişilere de kişiye özel izin olarak açılır.
-- Sonradan Yetkilendirme'den istenen rolden kaldırılabilir.
-- "KİS'i kapat" (chat:blocked) kimseye verilmez: herkes KİS'i kullanmaya devam eder.

INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'chat:create-group' FROM "Role"
ON CONFLICT DO NOTHING;

INSERT INTO "UserPermission" ("userId", "permission")
SELECT u."id", 'chat:create-group' FROM "User" u
WHERE u."isActive" = true
  AND NOT EXISTS (SELECT 1 FROM "UserRoleAssignment" a WHERE a."userId" = u."id")
ON CONFLICT DO NOTHING;
