-- Eğitim Araçları: Kokpit sayfasına bağlı olmayan eğitimler (DİA, Outlook…)

-- AlterTable
ALTER TABLE "TrainingTopic" ADD COLUMN     "category" TEXT,
ALTER COLUMN "pageHref" DROP NOT NULL,
ALTER COLUMN "pagePermission" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "TrainingTopic_category_sortOrder_idx" ON "TrainingTopic"("category", "sortOrder");
