-- CreateTable
CREATE TABLE "PersonnelGmailAccount" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "email" TEXT NOT NULL,
    "passwordEnc" TEXT,
    "passwordUpdatedAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonnelGmailAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PersonnelGmailAccount_userId_sortOrder_idx" ON "PersonnelGmailAccount"("userId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "PersonnelGmailAccount_userId_email_key" ON "PersonnelGmailAccount"("userId", "email");

-- AddForeignKey
ALTER TABLE "PersonnelGmailAccount" ADD CONSTRAINT "PersonnelGmailAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PersonnelProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Mevcut Gmail hesaplarını yeni çoklu hesap tablosuna taşı
INSERT INTO "PersonnelGmailAccount" (
    "userId",
    "email",
    "passwordEnc",
    "passwordUpdatedAt",
    "sortOrder",
    "createdAt",
    "updatedAt"
)
SELECT
    "userId",
    TRIM("companyGmail"),
    "gmailPasswordEnc",
    "gmailPasswordUpdatedAt",
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "PersonnelProfile"
WHERE "companyGmail" IS NOT NULL
  AND TRIM("companyGmail") <> '';