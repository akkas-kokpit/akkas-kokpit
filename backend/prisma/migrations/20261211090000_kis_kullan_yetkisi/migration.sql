-- "KİS'i kapat" (chat:blocked) kaldırıldı; yerine diğer yetkiler gibi çalışan
-- "KİS'i görüntüle" (chat:use) geldi: işaretli olan KİS'i görür, olmayan görmez.
-- "KİS'i kapat" yanlışlıkla geniş rollerde (ör. Çalışan) işaretlendiği için
-- herkese KİS yeniden açılır: bütün rollere ve rolü olmayan aktif kişilere
-- verilir. Bundan sonra kimin kullanacağı Yetkilendirme'den belirlenir.

INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'chat:use' FROM "Role"
ON CONFLICT DO NOTHING;

INSERT INTO "UserPermission" ("userId", "permission")
SELECT u."id", 'chat:use' FROM "User" u
WHERE u."isActive" = true
  AND NOT EXISTS (SELECT 1 FROM "UserRoleAssignment" a WHERE a."userId" = u."id")
ON CONFLICT DO NOTHING;

DELETE FROM "RolePermission" WHERE "permission" = 'chat:blocked';
DELETE FROM "UserPermission" WHERE "permission" = 'chat:blocked';
