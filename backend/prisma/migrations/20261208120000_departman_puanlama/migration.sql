-- Departman puanlama: çalışan diğer departmanları (ekipleri) puanlar

-- AlterTable
ALTER TABLE "PerformanceCompetency" ADD COLUMN "forDepartment" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "DepartmentRating" (
    "id" SERIAL NOT NULL,
    "periodId" INTEGER NOT NULL,
    "raterId" INTEGER NOT NULL,
    "teamId" INTEGER,
    "teamName" TEXT NOT NULL,
    "raterTeam" TEXT,
    "status" "PerformanceReviewStatus" NOT NULL DEFAULT 'PENDING',
    "averageScore" DECIMAL(4,2),
    "comment" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentRating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepartmentRatingAnswer" (
    "id" SERIAL NOT NULL,
    "ratingId" INTEGER NOT NULL,
    "competencyId" INTEGER NOT NULL,
    "competencyName" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "comment" TEXT,

    CONSTRAINT "DepartmentRatingAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DepartmentRating_periodId_teamId_idx" ON "DepartmentRating"("periodId", "teamId");

-- CreateIndex
CREATE UNIQUE INDEX "DepartmentRating_periodId_raterId_teamId_key" ON "DepartmentRating"("periodId", "raterId", "teamId");

-- CreateIndex
CREATE INDEX "DepartmentRatingAnswer_competencyId_idx" ON "DepartmentRatingAnswer"("competencyId");

-- CreateIndex
CREATE UNIQUE INDEX "DepartmentRatingAnswer_ratingId_competencyId_key" ON "DepartmentRatingAnswer"("ratingId", "competencyId");

-- AddForeignKey
ALTER TABLE "DepartmentRating" ADD CONSTRAINT "DepartmentRating_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "KpiPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentRating" ADD CONSTRAINT "DepartmentRating_raterId_fkey" FOREIGN KEY ("raterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentRating" ADD CONSTRAINT "DepartmentRating_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentRatingAnswer" ADD CONSTRAINT "DepartmentRatingAnswer_ratingId_fkey" FOREIGN KEY ("ratingId") REFERENCES "DepartmentRating"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentRatingAnswer" ADD CONSTRAINT "DepartmentRatingAnswer_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "PerformanceCompetency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Departman formunda sorulacak varsayılan maddeler
UPDATE "PerformanceCompetency" SET "forDepartment" = true
WHERE "name" IN (
  'İletişim ve bilgi paylaşımı',
  'Departmanlar arası iş birliği',
  'Taleplere dönüş hızı',
  'Güvenilirlik',
  'Profesyonel tutum ve saygı'
);

INSERT INTO "PerformanceCompetency" ("name", "description", "forManager", "forPeer", "forSelf", "forDepartment", "sortOrder", "updatedAt") VALUES
  ('Hizmet ve iş kalitesi', 'Bu departmandan aldığım iş / hizmet doğru ve eksiksiz.', false, false, false, true, 110, CURRENT_TIMESTAMP),
  ('Ulaşılabilirlik', 'İhtiyaç olduğunda departmandan birine kolayca ulaşabiliyorum.', false, false, false, true, 120, CURRENT_TIMESTAMP);
