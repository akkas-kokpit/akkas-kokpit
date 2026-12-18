-- İSG takviminin altındaki kontrol tablolarına uzmanın elle yazdığı satırlar

-- CreateEnum
CREATE TYPE "IsgCheckCategory" AS ENUM ('MUKERRER', 'OP_OLAN_BURADA_OLMAYAN', 'OP_BULUNAMAYAN', 'OP_FARKLI_UZMANDA', 'GIDEN_VE_ATALI', 'IPTAL');

-- CreateTable
CREATE TABLE "IsgCheckNote" (
    "id" SERIAL NOT NULL,
    "expertId" INTEGER NOT NULL,
    "month" TEXT NOT NULL,
    "category" "IsgCheckCategory" NOT NULL,
    "firmId" INTEGER,
    "text" TEXT NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IsgCheckNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IsgCheckNote_expertId_month_idx" ON "IsgCheckNote"("expertId", "month");

-- AddForeignKey
ALTER TABLE "IsgCheckNote" ADD CONSTRAINT "IsgCheckNote_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgCheckNote" ADD CONSTRAINT "IsgCheckNote_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "IsgFirm"("id") ON DELETE SET NULL ON UPDATE CASCADE;
