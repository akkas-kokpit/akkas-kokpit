-- İSG Takip artık modülle değil, yalnızca Yetkilendirme'deki izinlerle açılıyor
-- (isg-tracking:view, isg-tracking:manage). 20261221120000_isg_takip ile eklenen
-- ISG_TAKIP modül kaydı ve kişilere yapılmış atamaları kaldırılır.

DELETE FROM "UserModule"
WHERE "moduleId" IN (SELECT "id" FROM "Module" WHERE "code" = 'ISG_TAKIP');

DELETE FROM "Module" WHERE "code" = 'ISG_TAKIP';
