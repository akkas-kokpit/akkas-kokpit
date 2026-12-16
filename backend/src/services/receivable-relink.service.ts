/**
 * Cari Borçlar: firma anahtarı değişince (eski c:/n:/t: → cari kodlu k:) firmanın her şeyini
 * yeni anahtara taşır. Excel yüklemesi (kodsuz eski kayıt ↔ kodlu yeni satır) kullanır.
 *
 *  - Kokpit firma kaydı (mesaj, cevap, geçmiş, not, iletişim kişisi, hatırlatma, ayarlar):
 *    yeni anahtarda kayıt yoksa anahtarı değişir; varsa ikisi tek kayıtta birleşir.
 *  - Geçmiş bakiye satırları (takvim ve değişimler kopmasın) ve tahsilat hareketleri.
 * Hiçbir şey silinmez; yalnız aynı firmanın iki kaydı birleşir.
 */
import type { Db } from "./customer-registry.js";

export async function relinkFirmRefs(db: Db, links: Map<string, string>) {
  for (const [from, to] of links) {
    if (from === to) continue;
    await db.$executeRaw`
      UPDATE "ReceivableBalance"
         SET "firmKey" = ${to} || substr("firmKey", ${from.length + 1})
       WHERE "firmKey" LIKE ${`${from}|%`}`;
    await db.receivableMovement.updateMany({ where: { firmRef: from }, data: { firmRef: to } });

    const [old, cur] = await Promise.all([
      db.receivableFirm.findUnique({ where: { firmRef: from } }),
      db.receivableFirm.findUnique({ where: { firmRef: to } }),
    ]);
    if (!old) continue;
    if (!cur) {
      await db.receivableFirm.update({ where: { id: old.id }, data: { firmRef: to } });
      await db.receivableFirmLog.create({ data: { firmId: old.id, text: "Firma cari koduyla eşleşti (kayıt aynen taşındı)" } });
      continue;
    }

    // İki kayıt: eski kayıttaki her şey yenisine geçer, boş ayarlar eskisinden tamamlanır
    const into = cur.id;
    await db.receivableMessage.updateMany({ where: { firmId: old.id }, data: { firmId: into } });
    await db.receivableReply.updateMany({ where: { firmId: old.id }, data: { firmId: into } });
    await db.receivableFirmLog.updateMany({ where: { firmId: old.id }, data: { firmId: into } });
    await db.receivableNote.updateMany({ where: { firmId: old.id }, data: { firmId: into } });
    await db.receivableReminder.updateMany({ where: { firmId: old.id }, data: { firmId: into } });
    const mine = await db.receivableContact.findMany({ where: { firmId: into }, select: { mobile: true, isPrimary: true } });
    const have = new Set(mine.map((c) => c.mobile));
    let primarySet = mine.some((c) => c.isPrimary);
    for (const c of await db.receivableContact.findMany({ where: { firmId: old.id }, orderBy: { id: "asc" } })) {
      if (have.has(c.mobile)) {
        await db.receivableContact.delete({ where: { id: c.id } });
        continue;
      }
      have.add(c.mobile);
      const keepPrimary = c.isPrimary && !primarySet;
      if (keepPrimary) primarySet = true;
      await db.receivableContact.update({ where: { id: c.id }, data: { firmId: into, isPrimary: keepPrimary } });
    }
    await db.receivableFirm.delete({ where: { id: old.id } });
    await db.receivableFirm.update({
      where: { id: into },
      data: {
        mobileOverride: cur.mobileOverride ?? old.mobileOverride,
        assigneeId: cur.assigneeId ?? old.assigneeId,
        collectorOverride: cur.collectorOverride ?? old.collectorOverride,
        monthlyAmount: cur.monthlyAmount ?? old.monthlyAmount,
        modeNote: cur.modeNote ?? old.modeNote,
        mode: cur.mode !== "NORMAL" ? cur.mode : old.mode,
        snoozeUntil: cur.snoozeUntil ?? old.snoozeUntil,
        snoozeReason: cur.snoozeReason ?? old.snoozeReason,
      },
    });
    await db.receivableFirmLog.create({ data: { firmId: into, text: "Firma cari koduyla eşleşti (iki kayıt birleşti)" } });
  }
}
