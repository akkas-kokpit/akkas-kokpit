-- Eğitim Araçları: sayfa alt başlıkları, videoları ve kılavuzları

-- CreateTable
CREATE TABLE "TrainingTopic" (
    "id" SERIAL NOT NULL,
    "pageHref" TEXT NOT NULL,
    "pagePermission" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "showInPage" BOOLEAN NOT NULL DEFAULT true,
    "videoStoredName" TEXT,
    "videoFileName" TEXT,
    "videoSize" INTEGER,
    "videoDuration" INTEGER,
    "guideStoredName" TEXT,
    "guideFileName" TEXT,
    "guideSize" INTEGER,
    "createdById" INTEGER,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainingTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingView" (
    "userId" INTEGER NOT NULL,
    "topicId" INTEGER NOT NULL,
    "watchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingView_pkey" PRIMARY KEY ("userId","topicId")
);

-- CreateIndex
CREATE INDEX "TrainingTopic_pageHref_sortOrder_idx" ON "TrainingTopic"("pageHref", "sortOrder");

-- CreateIndex
CREATE INDEX "TrainingView_topicId_idx" ON "TrainingView"("topicId");

-- AddForeignKey
ALTER TABLE "TrainingView" ADD CONSTRAINT "TrainingView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingView" ADD CONSTRAINT "TrainingView_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "TrainingTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Admin rolüne iki yeni izin: Eğitimler ve Eğitim İçerikleri.
-- (Diğer herkeste "Eğitimler" temel izin olarak zaten açık.)
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", p.permission
FROM "Role", (VALUES ('trainings:view'), ('trainings:manage')) AS p(permission)
WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
