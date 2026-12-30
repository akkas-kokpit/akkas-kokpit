-- Akkaş KVK: uzmanın kendi takvimi. Yalnız yeni tablo; var olan kayıtlara dokunmaz.

-- CreateTable
CREATE TABLE "KvkCalendarCell" (
    "userId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "row" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KvkCalendarCell_pkey" PRIMARY KEY ("userId","date","row")
);

-- AddForeignKey
ALTER TABLE "KvkCalendarCell" ADD CONSTRAINT "KvkCalendarCell_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
