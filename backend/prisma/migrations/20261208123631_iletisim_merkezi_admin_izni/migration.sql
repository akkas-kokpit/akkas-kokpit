-- This is an empty migration.-- Admin rolüne Gelen Aramalar (İletişim Merkezi) izni
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'calls:manage' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;