-- Hukuk Takip: her sekmenin kendi izinleri. Eski üç izin kalkar, taşıyanlara karşılığı yazılır:
--   legal:manage    -> Hukuki Dosyalar herkesinki, Avukatlar yönet, Alacak Takibi yönet
--   legal:view-all  -> Hukuki Dosyalar kendi dosyası (görüntüle), Avukatlar görüntüle, Alacak Takibi görüntüle
--                      ("hepsini yalnızca görür" izni kalktı; kimseye kendiliğinden düzenleme yetkisi verilmez)
--   legal:view      -> Hukuki Dosyalar kendi dosyası (görüntüle)
-- Özel Dosyalar izinleri değişmez.

INSERT INTO "RolePermission" ("roleId", "permission")
SELECT DISTINCT p."roleId", m."new"
FROM "RolePermission" p
JOIN (VALUES
    ('legal:manage', 'legal-cases:view'),
    ('legal:manage', 'legal-cases:manage'),
    ('legal:manage', 'legal-cases:manage-all'),
    ('legal:manage', 'legal-lawyers:view'),
    ('legal:manage', 'legal-lawyers:manage'),
    ('legal:manage', 'legal-debts:view'),
    ('legal:manage', 'legal-debts:manage'),
    ('legal:view-all', 'legal-cases:view'),
    ('legal:view-all', 'legal-lawyers:view'),
    ('legal:view-all', 'legal-debts:view'),
    ('legal:view', 'legal-cases:view')
) AS m("old", "new") ON m."old" = p."permission"
ON CONFLICT DO NOTHING;

INSERT INTO "UserPermission" ("userId", "permission")
SELECT DISTINCT p."userId", m."new"
FROM "UserPermission" p
JOIN (VALUES
    ('legal:manage', 'legal-cases:view'),
    ('legal:manage', 'legal-cases:manage'),
    ('legal:manage', 'legal-cases:manage-all'),
    ('legal:manage', 'legal-lawyers:view'),
    ('legal:manage', 'legal-lawyers:manage'),
    ('legal:manage', 'legal-debts:view'),
    ('legal:manage', 'legal-debts:manage'),
    ('legal:view-all', 'legal-cases:view'),
    ('legal:view-all', 'legal-lawyers:view'),
    ('legal:view-all', 'legal-debts:view'),
    ('legal:view', 'legal-cases:view')
) AS m("old", "new") ON m."old" = p."permission"
ON CONFLICT DO NOTHING;

-- Kişiye özel kapatılanlar: kapalı olan kapalı kalır. Eski sayfa izni kapalıysa bütün sekmeler kapanır.
INSERT INTO "UserPermissionDeny" ("userId", "permission")
SELECT DISTINCT p."userId", m."new"
FROM "UserPermissionDeny" p
JOIN (VALUES
    ('legal:manage', 'legal-cases:manage'),
    ('legal:manage', 'legal-cases:manage-all'),
    ('legal:manage', 'legal-lawyers:manage'),
    ('legal:view-all', 'legal-cases:manage-all'),
    ('legal:view-all', 'legal-lawyers:view'),
    ('legal:view-all', 'legal-lawyers:manage'),
    ('legal:view', 'legal-cases:view'),
    ('legal:view', 'legal-cases:manage'),
    ('legal:view', 'legal-cases:manage-all'),
    ('legal:view', 'legal-debts:view'),
    ('legal:view', 'legal-debts:manage'),
    ('legal:view', 'legal-private:view'),
    ('legal:view', 'legal-private:manage'),
    ('legal:view', 'legal-private:manage-all'),
    ('legal:view', 'legal-lawyers:view'),
    ('legal:view', 'legal-lawyers:manage')
) AS m("old", "new") ON m."old" = p."permission"
ON CONFLICT DO NOTHING;

DELETE FROM "RolePermission" WHERE "permission" IN ('legal:view', 'legal:view-all', 'legal:manage');
DELETE FROM "UserPermission" WHERE "permission" IN ('legal:view', 'legal:view-all', 'legal:manage');
DELETE FROM "UserPermissionDeny" WHERE "permission" IN ('legal:view', 'legal:view-all', 'legal:manage');
