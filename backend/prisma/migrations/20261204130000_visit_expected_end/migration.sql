ALTER TABLE "Visit" ADD COLUMN "expectedEndAt" TIMESTAMP(3);
CREATE INDEX "Visit_roomId_status_idx" ON "Visit"("roomId", "status");
