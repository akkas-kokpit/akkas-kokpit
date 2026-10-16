-- AlterTable
ALTER TABLE "Checkup" ADD COLUMN     "blueCollarCount" INTEGER,
ADD COLUMN     "competitiveAdvantages" TEXT,
ADD COLUMN     "departments" TEXT,
ADD COLUMN     "globalCompanyRelations" BOOLEAN,
ADD COLUMN     "globalCompanyRelationsNote" TEXT,
ADD COLUMN     "otherGovernmentSupports" TEXT,
ADD COLUMN     "partners" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "productionTechnologies" TEXT,
ADD COLUMN     "products" TEXT,
ADD COLUMN     "qualityControlTests" TEXT,
ADD COLUMN     "softwareUsed" TEXT,
ADD COLUMN     "targetMarkets" TEXT,
ADD COLUMN     "whiteCollarCount" INTEGER;
