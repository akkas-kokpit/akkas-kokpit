-- AlterTable
ALTER TABLE "PersonnelProfile" ADD COLUMN     "birthdayHidden" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "BirthdayWish" (
    "id" SERIAL NOT NULL,
    "senderId" INTEGER NOT NULL,
    "recipientId" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BirthdayWish_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BirthdayWish_recipientId_idx" ON "BirthdayWish"("recipientId");

-- CreateIndex
CREATE UNIQUE INDEX "BirthdayWish_senderId_recipientId_year_key" ON "BirthdayWish"("senderId", "recipientId", "year");

-- AddForeignKey
ALTER TABLE "BirthdayWish" ADD CONSTRAINT "BirthdayWish_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BirthdayWish" ADD CONSTRAINT "BirthdayWish_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
