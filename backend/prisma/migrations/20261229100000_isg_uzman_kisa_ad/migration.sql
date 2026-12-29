-- Uzmanın firmaya kendi takviminde verdiği kısa ad; firmanın ortak adı ve öteki uzmanların takvimi değişmez
CREATE TABLE "IsgFirmNickname" (
    "expertId" INTEGER NOT NULL,
    "firmId" INTEGER NOT NULL,
    "shortName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IsgFirmNickname_pkey" PRIMARY KEY ("expertId","firmId")
);

CREATE INDEX "IsgFirmNickname_firmId_idx" ON "IsgFirmNickname"("firmId");

ALTER TABLE "IsgFirmNickname" ADD CONSTRAINT "IsgFirmNickname_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "IsgFirmNickname" ADD CONSTRAINT "IsgFirmNickname_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "IsgFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
