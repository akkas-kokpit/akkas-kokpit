-- Akkaş KVK: uzmanın gönderdiği aylık plan. Yalnız yeni tablo; var olan kayıtlara dokunmaz.
CREATE TABLE "KvkMonthPlan" (
    "userId" INTEGER NOT NULL,
    "month" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "changedAt" TIMESTAMP(3),

    CONSTRAINT "KvkMonthPlan_pkey" PRIMARY KEY ("userId","month")
);

ALTER TABLE "KvkMonthPlan" ADD CONSTRAINT "KvkMonthPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
