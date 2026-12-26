-- Ekip rolü üyeye rol rol kapatılabilsin. Bir önceki adımdaki "hiçbir ekip
-- rolünü almasın" (receivesTeamRoles=false) işaretleri, o ekibin bütün
-- rolleri için ayrı kayda çevrilir; sonra sütun kaldırılır. Kimsenin
-- yetkisi değişmez.
CREATE TABLE "TeamMemberRoleBlock" (
    "teamId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "roleId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TeamMemberRoleBlock_pkey" PRIMARY KEY ("teamId","userId","roleId")
);

CREATE INDEX "TeamMemberRoleBlock_teamId_roleId_idx" ON "TeamMemberRoleBlock"("teamId", "roleId");

ALTER TABLE "TeamMemberRoleBlock" ADD CONSTRAINT "TeamMemberRoleBlock_teamId_userId_fkey" FOREIGN KEY ("teamId", "userId") REFERENCES "TeamMember"("teamId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TeamMemberRoleBlock" ADD CONSTRAINT "TeamMemberRoleBlock_teamId_roleId_fkey" FOREIGN KEY ("teamId", "roleId") REFERENCES "TeamRole"("teamId", "roleId") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "TeamMemberRoleBlock" ("teamId", "userId", "roleId")
SELECT tm."teamId", tm."userId", tr."roleId"
FROM "TeamMember" tm
JOIN "TeamRole" tr ON tr."teamId" = tm."teamId"
WHERE tm."receivesTeamRoles" = false;

ALTER TABLE "TeamMember" DROP COLUMN "receivesTeamRoles";
