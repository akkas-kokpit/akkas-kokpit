-- İK bildirimi: kişinin "X izinli" bildirimlerini en son gördüğü zaman
ALTER TABLE "User" ADD COLUMN "leaveInfoSeenAt" TIMESTAMP(3);
