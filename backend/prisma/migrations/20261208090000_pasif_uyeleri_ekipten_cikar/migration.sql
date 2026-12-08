-- İşten ayrılmış (pasif) kişiler ekip üyeliğinden çıkarılır. Bundan sonra
-- pasife alınan kişi zaten kendiliğinden çıkıyor; bu, öncekileri temizler.
-- Pasif kişinin yöneticisi olduğu ekipler değişmez (yeni yönetici seçilmeli).
DELETE FROM "TeamMember" AS tm
USING "User" AS u
WHERE tm."userId" = u."id"
  AND u."isActive" = false;
