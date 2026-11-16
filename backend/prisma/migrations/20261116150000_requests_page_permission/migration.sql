-- Talepler sayfası artık ayrı bir izin yerine Ana sayfa iznini (home:view)
-- kullanıyor (Mail İmzam gibi). Kullanılmayan izin kaydı silinir.
DELETE FROM "RolePermission" WHERE "permission" = 'requests:view';
DELETE FROM "UserPermission" WHERE "permission" = 'requests:view';

-- Ana sayfa herkese açık bir izin; Admin rolünde de açık olsun ki
-- Admin Talepler sayfasını görebilsin.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'home:view' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
