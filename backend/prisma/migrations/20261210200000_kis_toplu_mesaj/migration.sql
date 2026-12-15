-- KİS toplu mesaj: mesajın toplu gönderildiği işaretlenir.
ALTER TABLE "ChatMessage" ADD COLUMN "broadcast" BOOLEAN NOT NULL DEFAULT false;

-- "KİS'te toplu mesaj gönder" başlangıçta yalnız Admin rolünde açık;
-- başka rollere Yetkilendirme'den verilir.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT "id", 'chat:broadcast' FROM "Role" WHERE "isSystem" = true
ON CONFLICT DO NOTHING;
