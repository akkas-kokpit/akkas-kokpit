/*
  Warnings:

  - A unique constraint covering the columns `[osgbUsername]` on the table `User` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "osgbUsername" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_osgbUsername_key" ON "User"("osgbUsername");
