-- CreateTable
CREATE TABLE "PersonnelAsset" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "pcBrand" TEXT NOT NULL,
    "pcModel" TEXT NOT NULL,
    "specifications" TEXT,
    "receivedAt" DATE NOT NULL,
    "returnedAt" DATE,
    "isChanged" BOOLEAN NOT NULL DEFAULT false,
    "hasFault" BOOLEAN NOT NULL DEFAULT false,
    "changeReason" TEXT,
    "reportFileName" TEXT,
    "reportFilePath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonnelAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PersonnelAsset_userId_idx" ON "PersonnelAsset"("userId");

-- AddForeignKey
ALTER TABLE "PersonnelAsset" ADD CONSTRAINT "PersonnelAsset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PersonnelProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
