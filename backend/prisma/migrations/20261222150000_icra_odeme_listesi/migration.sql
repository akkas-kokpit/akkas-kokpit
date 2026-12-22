-- İcra/nafaka ödeme listesi: kesintinin bankaya gönderilmek üzere listeye alındığı an

-- AlterTable
ALTER TABLE "PayrollGarnishmentDeduction" ADD COLUMN "listedAt" TIMESTAMP(3),
ADD COLUMN "listedById" INTEGER;

-- AddForeignKey
ALTER TABLE "PayrollGarnishmentDeduction" ADD CONSTRAINT "PayrollGarnishmentDeduction_listedById_fkey" FOREIGN KEY ("listedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
