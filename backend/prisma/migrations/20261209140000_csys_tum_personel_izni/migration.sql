-- ÇSYS Tüm Personel Takibi: herkesi görme izni Admin rolüne verilir.
-- Diğer yöneticiler yalnız kendi ekiplerini görür.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'pdks:view-all' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
