-- Ekip üyesine "ekip rollerini almasın" ayarı. Varsayılan true: bugünkü
-- herkes ekibinin rollerini almaya devam eder, hiçbir yetki değişmez.
ALTER TABLE "TeamMember" ADD COLUMN "receivesTeamRoles" BOOLEAN NOT NULL DEFAULT true;
