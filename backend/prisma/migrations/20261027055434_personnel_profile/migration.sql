-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('FEMALE', 'MALE');

-- CreateEnum
CREATE TYPE "MaritalStatus" AS ENUM ('SINGLE', 'MARRIED');

-- CreateEnum
CREATE TYPE "EmploymentStatus" AS ENUM ('WORKING', 'LEFT');

-- CreateEnum
CREATE TYPE "BloodType" AS ENUM ('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG');

-- CreateEnum
CREATE TYPE "DependentRelation" AS ENUM ('SPOUSE', 'CHILD');

-- CreateEnum
CREATE TYPE "SensitiveField" AS ENUM ('GMAIL_PASSWORD');

-- CreateTable
CREATE TABLE "GroupCompany" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupCompany_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobTitle" (
    "id" SERIAL NOT NULL,
    "nameTr" TEXT NOT NULL,
    "nameEn" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobTitle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonnelProfile" (
    "userId" INTEGER NOT NULL,
    "maidenName" TEXT,
    "birthDate" DATE,
    "gender" "Gender",
    "maritalStatus" "MaritalStatus",
    "bloodType" "BloodType",
    "companyId" INTEGER,
    "jobTitleId" INTEGER,
    "employmentStatus" "EmploymentStatus" NOT NULL DEFAULT 'WORKING',
    "companyGmail" TEXT,
    "gmailPasswordEnc" TEXT,
    "gmailPasswordUpdatedAt" TIMESTAMP(3),
    "extension" TEXT,
    "personalEmail" TEXT,
    "personalPhone" TEXT,
    "actualStartDate" DATE,
    "officialStartDate" DATE,
    "leaveDate" DATE,
    "leaveReason" TEXT,
    "hasBes" BOOLEAN,
    "hasIep" BOOLEAN,
    "hasMesem" BOOLEAN,
    "tcNoEnc" TEXT,
    "ibanEnc" TEXT,
    "address" TEXT,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonnelProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Dependent" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "relation" "DependentRelation" NOT NULL,
    "fullName" TEXT,
    "tcNoEnc" TEXT,
    "birthDate" DATE,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dependent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyContact" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "fullName" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmergencyContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SensitiveAccessLog" (
    "id" SERIAL NOT NULL,
    "viewerId" INTEGER NOT NULL,
    "targetUserId" INTEGER NOT NULL,
    "field" "SensitiveField" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SensitiveAccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GroupCompany_name_key" ON "GroupCompany"("name");

-- CreateIndex
CREATE UNIQUE INDEX "JobTitle_nameTr_key" ON "JobTitle"("nameTr");

-- CreateIndex
CREATE INDEX "PersonnelProfile_companyId_idx" ON "PersonnelProfile"("companyId");

-- CreateIndex
CREATE INDEX "PersonnelProfile_jobTitleId_idx" ON "PersonnelProfile"("jobTitleId");

-- CreateIndex
CREATE INDEX "PersonnelProfile_employmentStatus_idx" ON "PersonnelProfile"("employmentStatus");

-- CreateIndex
CREATE INDEX "Dependent_userId_idx" ON "Dependent"("userId");

-- CreateIndex
CREATE INDEX "EmergencyContact_userId_idx" ON "EmergencyContact"("userId");

-- CreateIndex
CREATE INDEX "SensitiveAccessLog_targetUserId_createdAt_idx" ON "SensitiveAccessLog"("targetUserId", "createdAt");

-- CreateIndex
CREATE INDEX "SensitiveAccessLog_viewerId_createdAt_idx" ON "SensitiveAccessLog"("viewerId", "createdAt");

-- AddForeignKey
ALTER TABLE "PersonnelProfile" ADD CONSTRAINT "PersonnelProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonnelProfile" ADD CONSTRAINT "PersonnelProfile_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonnelProfile" ADD CONSTRAINT "PersonnelProfile_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "GroupCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonnelProfile" ADD CONSTRAINT "PersonnelProfile_jobTitleId_fkey" FOREIGN KEY ("jobTitleId") REFERENCES "JobTitle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dependent" ADD CONSTRAINT "Dependent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PersonnelProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyContact" ADD CONSTRAINT "EmergencyContact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PersonnelProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SensitiveAccessLog" ADD CONSTRAINT "SensitiveAccessLog_viewerId_fkey" FOREIGN KEY ("viewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SensitiveAccessLog" ADD CONSTRAINT "SensitiveAccessLog_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
