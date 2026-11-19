ALTER TABLE "PdksWorkSession"
ADD COLUMN "isRemote" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "presenceRequestedAt" TIMESTAMP(3),
ADD COLUMN "presenceConfirmedAt" TIMESTAMP(3);
