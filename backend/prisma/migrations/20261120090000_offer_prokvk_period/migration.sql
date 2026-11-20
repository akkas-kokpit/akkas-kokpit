-- ProKVK teklif şablonu güncellendi: fiyat aylık ya da yıllık verilebilir (formda seçilir)
UPDATE "OfferTemplate" SET "tags" = ARRAY['teklif_no','musteri_unvani','teklif_tarihi','odeme_donemi','fiyat']
WHERE "storedName" = 'asset:kvkk-prokvk-teklif.docx';
