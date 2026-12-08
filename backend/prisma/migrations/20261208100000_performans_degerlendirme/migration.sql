-- Performans değerlendirmesi: yönetici, departmanlar arası ve öz değerlendirme

-- CreateEnum
CREATE TYPE "PerformanceReviewType" AS ENUM ('MANAGER', 'PEER', 'SELF');

-- CreateEnum
CREATE TYPE "PerformanceReviewStatus" AS ENUM ('PENDING', 'SUBMITTED');

-- CreateTable
CREATE TABLE "PerformanceCompetency" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "forManager" BOOLEAN NOT NULL DEFAULT true,
    "forPeer" BOOLEAN NOT NULL DEFAULT false,
    "forSelf" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PerformanceCompetency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceReview" (
    "id" SERIAL NOT NULL,
    "periodId" INTEGER NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "reviewerId" INTEGER NOT NULL,
    "type" "PerformanceReviewType" NOT NULL,
    "status" "PerformanceReviewStatus" NOT NULL DEFAULT 'PENDING',
    "averageScore" DECIMAL(4,2),
    "strengths" TEXT,
    "improvements" TEXT,
    "comment" TEXT,
    "requestedById" INTEGER,
    "employeeTeam" TEXT,
    "reviewerTeam" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PerformanceReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceReviewAnswer" (
    "id" SERIAL NOT NULL,
    "reviewId" INTEGER NOT NULL,
    "competencyId" INTEGER NOT NULL,
    "competencyName" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "comment" TEXT,

    CONSTRAINT "PerformanceReviewAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "kpiWeight" INTEGER NOT NULL DEFAULT 40,
    "managerWeight" INTEGER NOT NULL DEFAULT 40,
    "peerWeight" INTEGER NOT NULL DEFAULT 20,
    "selfWeight" INTEGER NOT NULL DEFAULT 0,
    "targetScore" INTEGER NOT NULL DEFAULT 80,
    "selfReviewEnabled" BOOLEAN NOT NULL DEFAULT true,
    "peerMinCount" INTEGER NOT NULL DEFAULT 2,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PerformanceSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PerformanceCompetency_isActive_sortOrder_idx" ON "PerformanceCompetency"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "PerformanceReview_periodId_employeeId_idx" ON "PerformanceReview"("periodId", "employeeId");

-- CreateIndex
CREATE INDEX "PerformanceReview_reviewerId_status_idx" ON "PerformanceReview"("reviewerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PerformanceReview_periodId_employeeId_reviewerId_type_key" ON "PerformanceReview"("periodId", "employeeId", "reviewerId", "type");

-- CreateIndex
CREATE INDEX "PerformanceReviewAnswer_competencyId_idx" ON "PerformanceReviewAnswer"("competencyId");

-- CreateIndex
CREATE UNIQUE INDEX "PerformanceReviewAnswer_reviewId_competencyId_key" ON "PerformanceReviewAnswer"("reviewId", "competencyId");

-- AddForeignKey
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "KpiPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceReviewAnswer" ADD CONSTRAINT "PerformanceReviewAnswer_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "PerformanceReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceReviewAnswer" ADD CONSTRAINT "PerformanceReviewAnswer_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "PerformanceCompetency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Varsayılan ayarlar (ekrandan değiştirilebilir)
INSERT INTO "PerformanceSetting" ("id", "updatedAt") VALUES (1, CURRENT_TIMESTAMP);

-- Varsayılan yetkinlikler (ekrandan eklenir, değiştirilir, pasife alınır)
INSERT INTO "PerformanceCompetency" ("name", "description", "forManager", "forPeer", "forSelf", "sortOrder", "updatedAt") VALUES
  ('İş kalitesi ve doğruluk', 'İşini eksiksiz, doğru ve beklenen kalitede yapar.', true, false, true, 10, CURRENT_TIMESTAMP),
  ('Verimlilik ve zamanında teslim', 'İşlerini planlar, süreleri ve teslim tarihlerini tutturur.', true, false, true, 20, CURRENT_TIMESTAMP),
  ('Sorumluluk ve inisiyatif', 'İşin sahibi olur, söylenmeden harekete geçer, takip eder.', true, false, true, 30, CURRENT_TIMESTAMP),
  ('Problem çözme', 'Sorunları görür, çözüm önerir ve uygular.', true, false, true, 40, CURRENT_TIMESTAMP),
  ('İletişim ve bilgi paylaşımı', 'Açık ve zamanında bilgi verir; gerekenleri haberdar eder.', true, true, true, 50, CURRENT_TIMESTAMP),
  ('Departmanlar arası iş birliği', 'Diğer birimlerle uyumlu çalışır, ortak işlere destek olur.', true, true, true, 60, CURRENT_TIMESTAMP),
  ('Taleplere dönüş hızı', 'Kendisine iletilen taleplere makul sürede dönüş yapar.', false, true, false, 70, CURRENT_TIMESTAMP),
  ('Güvenilirlik', 'Verdiği sözü tutar, üstlendiği işi sonuçlandırır.', false, true, false, 80, CURRENT_TIMESTAMP),
  ('Profesyonel tutum ve saygı', 'Çalışma arkadaşlarına karşı saygılı ve yapıcıdır.', false, true, false, 90, CURRENT_TIMESTAMP),
  ('Mesleki gelişim', 'Yeni şeyler öğrenir, kendini ve işini geliştirir.', true, false, true, 100, CURRENT_TIMESTAMP);
