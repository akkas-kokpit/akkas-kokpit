-- Sayfa izinleri ayrıldı: Araç Taleplerim, Mail İmzam, Yazılım Talepleri artık
-- Ana sayfa izniyle (home:view) değil, kendi izinleriyle açılıyor. İş Envanterim
-- (my-assets:view) taban izinden, İzinlerim (leaves:view) otomatik kuraldan çıktı.
-- Kimse sayfa kaybetmesin diye yeni izinler bir kerelik mevcut rollere eklenir;
-- sonra Yetkilendirme'den istenmeyenler kapatılır.

-- 1) Admin dışındaki roller: bu sayfaların hepsi onlarda açıktı
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT r."id", p."permission"
FROM "Role" r
CROSS JOIN (VALUES
  ('my-vehicle-requests:view'),
  ('my-signature:view'),
  ('requests:view'),
  ('my-assets:view'),
  ('leaves:view')
) AS p("permission")
WHERE r."isSystem" = false
ON CONFLICT DO NOTHING;

-- 2) Admin (sabit rol): Ana sayfası açıksa bu üç sayfa da açıktı
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT rp."roleId", p."permission"
FROM "RolePermission" rp
JOIN "Role" r ON r."id" = rp."roleId" AND r."isSystem" = true
CROSS JOIN (VALUES
  ('my-vehicle-requests:view'),
  ('my-signature:view'),
  ('requests:view')
) AS p("permission")
WHERE rp."permission" = 'home:view'
ON CONFLICT DO NOTHING;
