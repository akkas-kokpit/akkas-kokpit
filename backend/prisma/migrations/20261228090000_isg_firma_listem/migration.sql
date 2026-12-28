-- Uzmanın kendi listesine eklediği firmalar. Atamadan (IsgFirm.expertId) ayrıdır:
-- başka uzmana atalı firma da eklenebilir, ataması değişmez.
CREATE TABLE "IsgListedFirm" (
    "expertId" INTEGER NOT NULL,
    "firmId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IsgListedFirm_pkey" PRIMARY KEY ("expertId","firmId")
);

CREATE INDEX "IsgListedFirm_firmId_idx" ON "IsgListedFirm"("firmId");

ALTER TABLE "IsgListedFirm" ADD CONSTRAINT "IsgListedFirm_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "IsgListedFirm" ADD CONSTRAINT "IsgListedFirm_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "IsgFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
