-- İstisna: Onur Başkurt, Admin rolü olmadan Tüm Personel Takibi'nde herkesi görür
-- (kendi ekibine ek olarak tüm personel). Kişiye özel izin olarak verilir; rolü
-- değişmez. Yetkilendirme ekranında "Kişiye özel" olarak görünür, oradan kaldırılabilir.
INSERT INTO "UserPermission" ("userId", "permission")
SELECT u."id", p.permission
FROM "User" u
CROSS JOIN (VALUES ('pdks:admin'), ('pdks:view-all')) AS p(permission)
WHERE u."firstName" ILIKE 'onur' AND u."lastName" ILIKE 'ba_kurt'
ON CONFLICT DO NOTHING;
