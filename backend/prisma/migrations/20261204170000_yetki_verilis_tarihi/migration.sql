-- Rolün izni aldığı an (menüdeki "Yeni" etiketi için)
ALTER TABLE "RolePermission" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Şimdiye kadarki yetkiler "yeni" sayılmasın. Kişi ve rol kayıtları her
-- kaydedişte silinip yeniden yazıldığı için eski tarihler zaten güvenilir değildi.
UPDATE "RolePermission" SET "createdAt" = '2000-01-01';
UPDATE "UserPermission" SET "createdAt" = '2000-01-01';
UPDATE "UserRoleAssignment" SET "createdAt" = '2000-01-01';
