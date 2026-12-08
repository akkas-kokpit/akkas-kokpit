-- Rapor Takvimi ayrı yetkiler:
--   report-calendar:view      sayfa (yönetici kendi ekiplerini görür)
--   report-calendar:view-all  takvimde herkesi görür
-- Admin'in izinleri kutularla saklanıyor; yeni izin kendiliğinden eklenmez.
-- İkisi de Admin rolüne açılır; başkalarına Yetkilendirme'den verilir.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'report-calendar:view' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'report-calendar:view-all' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
