CREATE UNIQUE INDEX "PdksWorkSession_one_active_per_user"
ON "PdksWorkSession" ("userId")
WHERE "status" = 'ACTIVE';
