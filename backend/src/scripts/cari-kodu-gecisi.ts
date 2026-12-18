/**
 * Cari Borçlar: firmaları cari koduna göre tek kayda bağlama (bir kerelik geçiş).
 *
 *   Önce rapor (HİÇBİR ŞEY DEĞİŞMEZ):
 *     npx tsx src/scripts/cari-kodu-gecisi.ts
 *     Sunucuda: docker exec akkas-kokpit-prod-backend node dist/scripts/cari-kodu-gecisi.js
 *   Uygulama (tek işlem; hata olursa hiçbir şey değişmez):
 *     ... cari-kodu-gecisi.js --uygula
 *
 * Eskiden firma anahtarı Kokpit firma kaydı (c:), vergi no (n:) ya da ünvandan (t:) üretiliyordu.
 * Excel'de vergi no sonradan gelince ya da firma sonradan Kişiler'e eklenince aynı firma iki kayıt
 * oluyordu (örn. YAVUZLAR: t:… ve c:16305). Yeni anahtar: "k:<grup şirketi>:<cari kodu>".
 *
 * Yapılanlar:
 *  1. Bütün bakiye satırları (geçmiş yüklemeler dahil) cari kodlu anahtara geçer. Cari kodu olmayan
 *     eski satır, aynı firmanın kodlu satırlarından tek bir anahtara bağlanabiliyorsa o da geçer.
 *  2. Aynı yüklemede aynı firma iki satır olduysa (eski "listede yok" kopyası + yeni satır) eski
 *     kopya silinir; listede olan satır kalır.
 *  3. Kokpit'teki firma kayıtları (mesaj, cevap, geçmiş, not, iletişim kişisi, hatırlatma, ayarlar)
 *     yeni anahtara taşınır; aynı firmanın iki kaydı varsa tek kayıtta birleşir.
 *  4. Tahsilat (ödeme) hareketleri de yeni anahtara geçer.
 * Firma, bakiye, fatura, mesaj, not hiçbiri silinmez; yalnız aynı firmanın kopya satırları birleşir.
 */
import { prisma } from "../config/env.js";
import { firmRefOf } from "../services/receivable-collection.service.js";
import { codeKeyOf } from "../services/receivable-import.service.js";

const APPLY = process.argv.includes("--uygula");

type Bal = {
  id: number;
  importId: number;
  firmKey: string;
  title: string;
  unit: string | null;
  code: string | null;
  missing: boolean;
  seenAt: Date | null;
};

const unitKeyOf = (firmKey: string) => firmKey.split("|")[1] ?? "";
const newRefOf = (unitKey: string, code: string) => `k:${unitKey}:${codeKeyOf(code)}`;

async function main() {
  const running = await prisma.receivableSendJob.count({ where: { status: "RUNNING" } });
  if (running) {
    console.error("Devam eden toplu WhatsApp gönderimi var. Bitmesini bekleyin, sonra tekrar çalıştırın.");
    process.exit(1);
  }

  const rows: Bal[] = await prisma.receivableBalance.findMany({
    select: { id: true, importId: true, firmKey: true, title: true, unit: true, code: true, missing: true, seenAt: true },
    orderBy: { id: "asc" },
  });

  // 1) Eski anahtar (firmRef|grup şirketi) -> yeni anahtar(lar)
  const map = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.code?.trim() || r.firmKey.startsWith("k:")) continue;
    const unitKey = unitKeyOf(r.firmKey);
    const key = `${firmRefOf(r.firmKey)}|${unitKey}`;
    const set = map.get(key) ?? new Set<string>();
    set.add(newRefOf(unitKey, r.code));
    map.set(key, set);
  }
  const ambiguous = [...map].filter(([, set]) => set.size > 1);
  // Grup şirketi belirtilmemiş eski yüklemeler (unitKey ""): aynı firmanın grup şirketli tek bir
  // anahtarı varsa ona bağlanır (yoksa "k::kod" diye ayrı firma olurdu)
  const unitRefs = new Map<string, Set<string>>(); // eski firmRef -> grup şirketli yeni firmRef'ler
  for (const r of rows) {
    if (!r.code?.trim() || r.firmKey.startsWith("k:")) continue;
    const unitKey = unitKeyOf(r.firmKey);
    if (!unitKey) continue;
    const set = unitRefs.get(firmRefOf(r.firmKey)) ?? new Set<string>();
    set.add(newRefOf(unitKey, r.code));
    unitRefs.set(firmRefOf(r.firmKey), set);
  }
  const unitlessRef = (oldRef: string) => {
    const set = unitRefs.get(oldRef);
    return set?.size === 1 ? [...set][0] : null;
  };

  // Her satırın yeni anahtarı
  const target = new Map<number, string>(); // balance id -> yeni firmKey
  let noCode = 0;
  for (const r of rows) {
    if (r.firmKey.startsWith("k:")) continue;
    const unitKey = unitKeyOf(r.firmKey);
    let ref: string | null = null;
    if (!unitKey && unitlessRef(firmRefOf(r.firmKey))) ref = unitlessRef(firmRefOf(r.firmKey));
    else if (r.code?.trim()) ref = newRefOf(unitKey, r.code);
    else {
      const set = map.get(`${firmRefOf(r.firmKey)}|${unitKey}`);
      if (set?.size === 1) ref = [...set][0];
    }
    if (!ref) {
      noCode++;
      continue;
    }
    target.set(r.id, `${ref}|${unitKey}`);
  }

  // 2) Aynı yüklemede aynı yeni anahtara düşen satırlar: biri kalır
  const byImportKey = new Map<string, Bal[]>();
  for (const r of rows) {
    const key = target.get(r.id) ?? r.firmKey;
    const k = `${r.importId}#${key}`;
    byImportKey.set(k, [...(byImportKey.get(k) ?? []), r]);
  }
  const dropIds: number[] = [];
  const dupExamples: string[] = [];
  for (const [, list] of byImportKey) {
    if (list.length < 2) continue;
    // Listede olan > en yeni görülen > en son eklenen
    const keep = [...list].sort(
      (a, b) =>
        Number(a.missing) - Number(b.missing) ||
        (b.seenAt?.getTime() ?? 0) - (a.seenAt?.getTime() ?? 0) ||
        b.id - a.id,
    )[0];
    for (const r of list) if (r.id !== keep.id) dropIds.push(r.id);
    if (dupExamples.length < 15) dupExamples.push(`  yükleme #${keep.importId}: ${keep.title}`);
  }

  // Eski firmRef -> yeni firmRef (grup şirketinden bağımsız; birden çok ise en çok satırı olan)
  const refVotes = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const t = target.get(r.id);
    if (!t) continue;
    const oldRef = firmRefOf(r.firmKey);
    const votes = refVotes.get(oldRef) ?? new Map<string, number>();
    const newRef = firmRefOf(t);
    votes.set(newRef, (votes.get(newRef) ?? 0) + 1 + (r.missing ? 0 : 1000) * Number(r.importId));
    refVotes.set(oldRef, votes);
  }
  const refMap = new Map<string, string>();
  const splitRefs: string[] = [];
  for (const [oldRef, votes] of refVotes) {
    const sorted = [...votes].sort((a, b) => b[1] - a[1]);
    refMap.set(oldRef, sorted[0][0]);
    if (sorted.length > 1) splitRefs.push(`${oldRef} -> ${sorted.map(([r]) => r).join(", ")}`);
  }

  // 3) Kokpit firma kayıtları
  const firms = await prisma.receivableFirm.findMany({
    select: {
      id: true,
      firmRef: true,
      title: true,
      mobileOverride: true,
      _count: { select: { messages: true, replies: true, contacts: true, notes: true, logs: true, reminders: true } },
    },
  });
  const groups = new Map<string, typeof firms>();
  for (const f of firms) {
    const to = f.firmRef.startsWith("k:") ? f.firmRef : refMap.get(f.firmRef);
    if (!to) continue;
    groups.set(to, [...(groups.get(to) ?? []), f]);
  }
  const weight = (f: (typeof firms)[number]) =>
    f._count.messages * 1000 + f._count.replies * 500 + f._count.contacts * 100 + f._count.notes * 50 + f._count.logs;
  const merges = [...groups].filter(([, list]) => list.length > 1);
  const renames = [...groups].filter(([to, list]) => list.length === 1 && list[0].firmRef !== to);

  // 4) Tahsilat hareketleri
  const movements = await prisma.receivableMovement.groupBy({ by: ["firmRef"], _count: { _all: true } });
  const movementMoves = movements.filter((m) => !m.firmRef.startsWith("k:") && refMap.has(m.firmRef));

  console.log("=== Cari kodu geçişi", APPLY ? "(UYGULANIYOR)" : "(yalnız rapor, hiçbir şey değişmedi)", "===");
  console.log(`Bakiye satırı: ${rows.length} · yeni anahtara geçecek: ${target.size} · cari kodu bulunamayan (aynen kalır): ${noCode}`);
  console.log(`Aynı yüklemede çift satır (eski kopya silinecek): ${dropIds.length}`);
  if (dupExamples.length) console.log(dupExamples.join("\n"));
  console.log(`Kokpit firma kaydı: ${firms.length} · anahtarı değişecek: ${renames.length} · birleşecek firma: ${merges.length}`);
  for (const [to, list] of merges.slice(0, 30)) {
    console.log(
      `  ${list[0].title} (${to}): ` +
        list.map((f) => `#${f.id} ${f.firmRef} [${f._count.messages} mesaj, ${f._count.contacts} kişi, ${f._count.notes} not]`).join(" + "),
    );
  }
  console.log(`Tahsilat hareketi anahtarı değişecek firma: ${movementMoves.length}`);
  if (ambiguous.length || splitRefs.length) {
    console.log(`Dikkat: birden çok cari koduna düşen eski anahtar: ${ambiguous.length + splitRefs.length}`);
    for (const s of splitRefs.slice(0, 10)) console.log(`  ${s}`);
  }

  if (!APPLY) {
    console.log("\nUygulamak için aynı komutu sonuna --uygula ekleyerek çalıştırın (önce veritabanı yedeği alın).");
    return;
  }

  await prisma.$transaction(
    async (tx) => {
      if (dropIds.length) {
        for (let i = 0; i < dropIds.length; i += 1000) {
          await tx.receivableBalance.deleteMany({ where: { id: { in: dropIds.slice(i, i + 1000) } } });
        }
      }
      const dropped = new Set(dropIds);
      const byKey = new Map<string, number[]>();
      for (const [id, key] of target) {
        if (dropped.has(id)) continue;
        byKey.set(key, [...(byKey.get(key) ?? []), id]);
      }
      for (const [key, ids] of byKey) {
        await tx.receivableBalance.updateMany({ where: { id: { in: ids } }, data: { firmKey: key } });
      }

      for (const [to, list] of groups) {
        const [primary, ...others] = [...list].sort((a, b) => weight(b) - weight(a) || b.id - a.id);
        if (others.length) {
          const ids = others.map((f) => f.id);
          await tx.receivableMessage.updateMany({ where: { firmId: { in: ids } }, data: { firmId: primary.id } });
          await tx.receivableReply.updateMany({ where: { firmId: { in: ids } }, data: { firmId: primary.id } });
          await tx.receivableFirmLog.updateMany({ where: { firmId: { in: ids } }, data: { firmId: primary.id } });
          await tx.receivableNote.updateMany({ where: { firmId: { in: ids } }, data: { firmId: primary.id } });
          await tx.receivableReminder.updateMany({ where: { firmId: { in: ids } }, data: { firmId: primary.id } });
          // İletişim kişileri: aynı numara iki kez olmasın; öncelikli kişi ana kayıttaki kalır
          const mine = await tx.receivableContact.findMany({ where: { firmId: primary.id }, select: { mobile: true, isPrimary: true } });
          const have = new Set(mine.map((c) => c.mobile));
          const hasPrimary = mine.some((c) => c.isPrimary);
          const theirs = await tx.receivableContact.findMany({ where: { firmId: { in: ids } }, orderBy: { id: "asc" } });
          let primarySet = hasPrimary;
          for (const c of theirs) {
            if (have.has(c.mobile)) {
              await tx.receivableContact.delete({ where: { id: c.id } });
              continue;
            }
            have.add(c.mobile);
            const keepPrimary = c.isPrimary && !primarySet;
            if (keepPrimary) primarySet = true;
            await tx.receivableContact.update({ where: { id: c.id }, data: { firmId: primary.id, isPrimary: keepPrimary } });
          }
          // Ayarlar: ana kayıtta boş olanlar diğerinden tamamlanır
          const full = await tx.receivableFirm.findMany({ where: { id: { in: [primary.id, ...ids] } } });
          const main = full.find((f) => f.id === primary.id)!;
          const rest = full.filter((f) => f.id !== primary.id).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
          const pick = <K extends keyof typeof main>(k: K) => main[k] ?? rest.find((f) => f[k] != null)?.[k] ?? null;
          await tx.receivableFirm.deleteMany({ where: { id: { in: ids } } });
          await tx.receivableFirm.update({
            where: { id: primary.id },
            data: {
              firmRef: to,
              mobileOverride: pick("mobileOverride") as string | null,
              assigneeId: pick("assigneeId") as number | null,
              collectorOverride: pick("collectorOverride") as string | null,
              monthlyAmount: pick("monthlyAmount") as never,
              modeNote: pick("modeNote") as string | null,
              mode: main.mode !== "NORMAL" ? main.mode : (rest.find((f) => f.mode !== "NORMAL")?.mode ?? "NORMAL"),
              snoozeUntil: pick("snoozeUntil") as Date | null,
              snoozeReason: pick("snoozeReason") as string | null,
            },
          });
          await tx.receivableFirmLog.create({
            data: { firmId: primary.id, text: `Kayıtlar cari koduna göre birleştirildi (${others.length + 1} kayıt → 1)` },
          });
        } else if (primary.firmRef !== to) {
          await tx.receivableFirm.update({ where: { id: primary.id }, data: { firmRef: to } });
        }
      }

      for (const m of movementMoves) {
        await tx.receivableMovement.updateMany({ where: { firmRef: m.firmRef }, data: { firmRef: refMap.get(m.firmRef)! } });
      }
    },
    { maxWait: 30_000, timeout: 10 * 60_000 },
  );
  console.log("\nTamam: geçiş uygulandı.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
