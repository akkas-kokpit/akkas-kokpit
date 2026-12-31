-- Akkaş KVK: yönetici gönderilen planı ne zaman açtı (menüdeki sayı için). Yalnız yeni tablo.
CREATE TABLE "KvkPlanSeen" (
    "viewerId" INTEGER NOT NULL,
    "expertId" INTEGER NOT NULL,
    "month" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KvkPlanSeen_pkey" PRIMARY KEY ("viewerId","expertId","month")
);

ALTER TABLE "KvkPlanSeen" ADD CONSTRAINT "KvkPlanSeen_viewerId_fkey" FOREIGN KEY ("viewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KvkPlanSeen" ADD CONSTRAINT "KvkPlanSeen_expertId_month_fkey" FOREIGN KEY ("expertId", "month") REFERENCES "KvkMonthPlan"("userId", "month") ON DELETE CASCADE ON UPDATE CASCADE;
