-- Kişiye özel kapatılan izinler: kişinin rolünden ya da ekip rolünden gelse
-- bile bu kişide kapalıdır. Boş başlar; kimsenin yetkisi değişmez.
CREATE TABLE "UserPermissionDeny" (
    "userId" INTEGER NOT NULL,
    "permission" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPermissionDeny_pkey" PRIMARY KEY ("userId","permission")
);

-- AddForeignKey
ALTER TABLE "UserPermissionDeny" ADD CONSTRAINT "UserPermissionDeny_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
