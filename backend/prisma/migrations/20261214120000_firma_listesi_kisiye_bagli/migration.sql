-- Firma listesi artık yalnız "Firma adı önerilerini görüntüle" (companies:suggest)
-- izniyle açılıyor; teklif hazırlama (offers:create) açmıyor ve ekip rolünden gelmiyor.
-- Bugüne kadar teklif iznini KENDİSİNE ya da KENDİ ROLÜNDEN almış aktif kişiler
-- firma listesini kaybetmesin: onlara kişiye özel companies:suggest verilir.
-- İzni yalnız ekipten gelenlere verilmez (ekibe yeni katılanlar görmesin).
INSERT INTO "UserPermission" ("userId", "permission")
SELECT DISTINCT u."id", 'companies:suggest'
FROM "User" u
WHERE u."isActive"
  AND (
    EXISTS (
      SELECT 1 FROM "UserPermission" up
      WHERE up."userId" = u."id" AND up."permission" = 'offers:create'
    )
    OR EXISTS (
      SELECT 1
      FROM "UserRoleAssignment" ura
      JOIN "Role" r ON r."id" = ura."roleId" AND NOT r."isSystem"
      JOIN "RolePermission" rp ON rp."roleId" = r."id" AND rp."permission" = 'offers:create'
      WHERE ura."userId" = u."id"
    )
  )
ON CONFLICT ("userId", "permission") DO NOTHING;
