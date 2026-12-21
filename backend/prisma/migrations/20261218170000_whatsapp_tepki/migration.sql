-- WhatsApp emoji tepkileri (👍 vb.) cevap sayılmaz: daha önce "Reacted with 👍 to message wamid…"
-- yazısıyla cevap olarak kaydedilenler tepkiye çevrilir ve işlenmiş sayılır.
UPDATE "ReceivableReply"
SET "mediaType" = 'reaction',
    "text" = substring("text" from '^Reacted with (.+?) to message'),
    "handledAt" = COALESCE("handledAt", "receivedAt")
WHERE "mediaType" IS NULL
  AND "buttonText" IS NULL
  AND "text" ~ '^Reacted with .+ to message';

-- Firma geçmişindeki aynı satırlar
UPDATE "ReceivableFirmLog"
SET "text" = 'WhatsApp: mesaja ' || substring("text" from '"Reacted with (.+?) to message') || ' ile tepki verdi'
WHERE "text" ~ '^WhatsApp cevabı: yazdı: "Reacted with .+ to message';
