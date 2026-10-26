-- CreateTable
CREATE TABLE "Role" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "roleId" INTEGER NOT NULL,
    "permission" TEXT NOT NULL,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleId","permission")
);

-- CreateTable
CREATE TABLE "UserRoleAssignment" (
    "userId" INTEGER NOT NULL,
    "roleId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRoleAssignment_pkey" PRIMARY KEY ("userId","roleId")
);

-- CreateTable
CREATE TABLE "UserPermission" (
    "userId" INTEGER NOT NULL,
    "permission" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPermission_pkey" PRIMARY KEY ("userId","permission")
);

-- CreateIndex
CREATE UNIQUE INDEX "Role_name_key" ON "Role"("name");

-- CreateIndex
CREATE INDEX "UserRoleAssignment_roleId_idx" ON "UserRoleAssignment"("roleId");

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRoleAssignment" ADD CONSTRAINT "UserRoleAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRoleAssignment" ADD CONSTRAINT "UserRoleAssignment_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPermission" ADD CONSTRAINT "UserPermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------- Başlangıç verileri ----------

-- Roller (Admin sabit: bütün izinlere sahip, silinemez)
INSERT INTO "Role" ("name", "isSystem", "updatedAt") VALUES
  ('Admin', true, NOW()),
  ('Araç yöneticisi', false, NOW()),
  ('Satış yöneticisi', false, NOW()),
  ('Saha yöneticisi', false, NOW()),
  ('Yazılım yöneticisi', false, NOW()),
  ('Çalışan', false, NOW());

-- Rollerin izinleri (Admin'e satır yazılmaz; kod Admin'e her izni verir)
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT r."id", p.permission
FROM "Role" r
JOIN (VALUES
  ('Araç yöneticisi', 'home:view'),
  ('Araç yöneticisi', 'people:view'),
  ('Araç yöneticisi', 'vehicles:manage'),
  ('Araç yöneticisi', 'assignments:manage'),
  ('Araç yöneticisi', 'reports:view'),
  ('Araç yöneticisi', 'my-report:write'),
  ('Araç yöneticisi', 'work-reports:view'),
  ('Araç yöneticisi', 'checkup:manage'),

  ('Satış yöneticisi', 'home:view'),
  ('Satış yöneticisi', 'people:view'),
  ('Satış yöneticisi', 'my-report:write'),
  ('Satış yöneticisi', 'work-reports:view'),
  ('Satış yöneticisi', 'sales-visits:write'),
  ('Satış yöneticisi', 'sales-visits:view-all'),

  ('Saha yöneticisi', 'home:view'),
  ('Saha yöneticisi', 'people:view'),
  ('Saha yöneticisi', 'my-entries:manage'),
  ('Saha yöneticisi', 'my-report:write'),
  ('Saha yöneticisi', 'work-reports:view'),

  ('Yazılım yöneticisi', 'home:view'),
  ('Yazılım yöneticisi', 'people:view'),
  ('Yazılım yöneticisi', 'my-report:write'),
  ('Yazılım yöneticisi', 'work-reports:view'),

  ('Çalışan', 'home:view'),
  ('Çalışan', 'my-entries:manage'),
  ('Çalışan', 'my-report:write'),
  ('Çalışan', 'checkup:manage'),
  ('Çalışan', 'sales-visits:write')
) AS p(role_name, permission) ON p.role_name = r."name";

-- Mevcut kişileri bugünkü rollerine karşılık gelen yeni role bağla
INSERT INTO "UserRoleAssignment" ("userId", "roleId")
SELECT u."id", r."id"
FROM "User" u
JOIN "Role" r ON r."name" = CASE u."role"
  WHEN 'ADMIN' THEN 'Admin'
  WHEN 'VEHICLE_MANAGER' THEN 'Araç yöneticisi'
  ELSE 'Çalışan'
END;