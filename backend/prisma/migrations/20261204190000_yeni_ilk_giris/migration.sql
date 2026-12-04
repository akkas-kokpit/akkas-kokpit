-- "Yeni" etiketi: Kişiler, Demirbaş Yönetimi, Günlük Raporlar ve ÇSYS dışındaki
-- bütün sayfalar, yetki eskiden beri olsa bile kişi ilk kez girene kadar yeni
-- görünür. Bu yüzden o sayfaların "girilmiş" kayıtları silinir; kişi sayfayı
-- açınca yeniden yazılır. Liste: src/utils/permission-grants.ts QUIET_NEW_PERMISSIONS
DELETE FROM "UserKnownPermission"
WHERE "permission" NOT IN (
  'people:view',
  'my-assets:view',
  'assets:view',
  'my-report:write',
  'work-reports:view',
  'pdks:manage',
  'pdks:admin'
);
