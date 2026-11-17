-- Talepler sadeleştirildi: durumlar 4'e indi (+ talep edenin geri çekmesi),
-- "bilgi bekleniyor" ve ihtiyaç tarihi kaldırıldı.

-- AlterEnum: İnceleniyor ve Bilgi bekleniyor → İşlemde
BEGIN;
CREATE TYPE "RequestStatus_new" AS ENUM ('NEW', 'IN_PROGRESS', 'DONE', 'REJECTED', 'CANCELLED');
ALTER TABLE "Request" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Request" ALTER COLUMN "status" TYPE "RequestStatus_new" USING (
  CASE "status"::text
    WHEN 'IN_REVIEW' THEN 'IN_PROGRESS'
    WHEN 'WAITING_INFO' THEN 'IN_PROGRESS'
    ELSE "status"::text
  END
)::"RequestStatus_new";
ALTER TYPE "RequestStatus" RENAME TO "RequestStatus_old";
ALTER TYPE "RequestStatus_new" RENAME TO "RequestStatus";
DROP TYPE "RequestStatus_old";
ALTER TABLE "Request" ALTER COLUMN "status" SET DEFAULT 'NEW';
COMMIT;

-- Geçmişteki eski durum adları da güncellenir
UPDATE "RequestEvent" SET "fromValue" = 'IN_PROGRESS' WHERE "type" = 'STATUS_CHANGED' AND "fromValue" IN ('IN_REVIEW', 'WAITING_INFO');
UPDATE "RequestEvent" SET "toValue" = 'IN_PROGRESS' WHERE "type" = 'STATUS_CHANGED' AND "toValue" IN ('IN_REVIEW', 'WAITING_INFO');

-- AlterTable
ALTER TABLE "Request" DROP COLUMN "neededBy",
DROP COLUMN "notifyRequester",
DROP COLUMN "pausedAt",
DROP COLUMN "pausedSeconds";
