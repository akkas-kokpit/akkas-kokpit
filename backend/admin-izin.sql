INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'calls:manage' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
