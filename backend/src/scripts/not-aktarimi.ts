/**
 * Cari Borçlar: eski görüşme notlarını Excel'den firmaların Notlar sekmesine aktarma (bir kerelik).
 *
 *   Önce rapor (HİÇBİR ŞEY DEĞİŞMEZ):
 *     npx tsx src/scripts/not-aktarimi.ts <dosya.xlsx>
 *     Sunucuda: docker exec akkas-kokpit-prod-backend node dist/scripts/not-aktarimi.js /tmp/notlar.xlsx
 *   Uygulama (tek işlem; hata olursa hiçbir şey yazılmaz):
 *     ... not-aktarimi.js /tmp/notlar.xlsx --uygula
 *   Kokpit'te henüz olmayan cari kodları da (ör. hepsi OSGB carisi):
 *     ... not-aktarimi.js /tmp/notlar.xlsx --grup=OSGB [--uygula]
 *     Not "k:osgb:<kod>" anahtarıyla kaydedilir; firma sonra Cari Borçlar / Cari Aktarımı ile OSGB
 *     koduyla gelince notlar kendiliğinden o firmada görünür.
 *
 * Excel sütunları (başlık adları, sıra önemsiz):
 *   İlgili Kullanıcı · Cari Kodu · Cari Ünvan · Tarih · Saat · Görüşme Şekli · Konu · Not
 *
 * - Firma Cari Kodu ile bulunur (grup şirketi koddan; Cari Borçlar'daki eşleşmenin aynısı).
 *   Kodu Kokpit'te olmayan satır aktarılmaz, raporda listelenir.
 * - İlgili Kullanıcı Kokpit kullanıcısıyla adından eşleşir; not o kişinin adıyla görünür.
 *   Eşleşmeyen kişi: not yazarı boş kalır, metnin başına "İlgili: <ad>" yazılır.
 * - Notun tarihi Excel'deki Tarih + Saat (İstanbul saati).
 * - Metin: "Görüşme Şekli · Konu" ilk satır, altında Not.
 * - Aynı firmaya aynı tarih ve metinle not zaten varsa tekrar eklenmez (iki kez çalıştırmak güvenli).
 */
import ExcelJS from "exceljs";

import { prisma } from "../config/env.js";
import { knownCodeUnits, unitOfCode } from "../services/cari-code-units.js";
import { codeRefOf } from "../services/receivable-import.service.js";
import { normalizeSearch } from "../utils/customer-search.js";

const APPLY = process.argv.includes("--uygula");
/** Kokpit'te olmayan kodlar bu grup şirketinin carisi sayılır (ör. --grup=OSGB) */
const UNKNOWN_UNIT = process.argv.find((a) => a.startsWith("--grup="))?.slice("--grup=".length).trim() || null;
const file = process.argv.slice(2).find((a) => !a.startsWith("--"));

const FIELDS = {
  user: ["ilgili kullanici", "kullanici", "ilgili"],
  code: ["cari kodu", "cari kart kodu", "cari kod"],
  title: ["cari unvan", "cari unvani", "unvan"],
  date: ["tarih"],
  time: ["saat"],
  channel: ["gorusme sekli", "gorusme"],
  subject: ["konu"],
  note: ["not", "notlar", "aciklama"],
} as const;
type Field = keyof typeof FIELDS;

const cellText = (cell: ExcelJS.Cell) => String(cell.text ?? "").replace(/\s+/g, " ").trim();
const multiline = (cell: ExcelJS.Cell) =>
  String(cell.text ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Tarih: Excel tarihi ya da "17.12.2026" / "2026-12-17" → "YYYY-MM-DD" */
function dayOf(cell: ExcelJS.Cell): string | null {
  const v = cell.value;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const t = cellText(cell);
  let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Saat: Excel saati (gün kesri / tarih) ya da "14:30" → "HH:MM" */
function timeOf(cell: ExcelJS.Cell | null): string {
  if (!cell) return "12:00";
  const v = cell.value;
  if (v instanceof Date) return v.toISOString().slice(11, 16);
  if (typeof v === "number" && v >= 0 && v < 1) {
    const min = Math.round(v * 24 * 60);
    return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  }
  const m = /(\d{1,2})[:.](\d{2})/.exec(cellText(cell));
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "12:00";
}

async function main() {
  if (!file) throw new Error("Kullanım: not-aktarimi <dosya.xlsx> [--uygula]");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);

  // Başlık satırı: Cari Kodu ve Not sütunu olan ilk satır
  let sheet: ExcelJS.Worksheet | null = null;
  let headerRow = 0;
  const cols = new Map<Field, number>();
  for (const ws of workbook.worksheets) {
    for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
      cols.clear();
      ws.getRow(r).eachCell((cell, col) => {
        const h = normalizeSearch(cellText(cell));
        for (const [field, names] of Object.entries(FIELDS) as [Field, readonly string[]][]) {
          if (!cols.has(field) && names.includes(h)) cols.set(field, col);
        }
      });
      if (cols.has("code") && cols.has("note")) {
        sheet = ws;
        headerRow = r;
        break;
      }
    }
    if (sheet) break;
  }
  if (!sheet) throw new Error('Başlık satırı bulunamadı: en az "Cari Kodu" ve "Not" sütunu olmalı.');
  console.log(`=== Not aktarımı ${APPLY ? "(UYGULANIYOR)" : "(yalnız rapor, hiçbir şey değişmedi)"} ===`);
  console.log(`Sayfa: ${sheet.name} · başlık satırı ${headerRow} · sütunlar: ${[...cols.keys()].join(", ")}`);

  // Kokpit kullanıcıları: ad soyad → kişi
  const users = await prisma.user.findMany({ select: { id: true, firstName: true, lastName: true } });
  const byName = new Map<string, { id: number; name: string }[]>();
  for (const u of users) {
    const name = `${u.firstName} ${u.lastName}`.trim();
    for (const key of [normalizeSearch(name), normalizeSearch(`${u.lastName} ${u.firstName}`)]) {
      byName.set(key, [...(byName.get(key) ?? []), { id: u.id, name }]);
    }
  }
  const userOf = (raw: string) => {
    const key = normalizeSearch(raw);
    if (!key) return null;
    const exact = byName.get(key);
    if (exact?.length === 1) return exact[0];
    // "Ayşe K." gibi kısaltma: tek kişiyle başlıyorsa
    const starts = [...new Map(users.map((u) => [u.id, u])).values()].filter((u) =>
      normalizeSearch(`${u.firstName} ${u.lastName}`).startsWith(key),
    );
    return starts.length === 1 ? { id: starts[0].id, name: `${starts[0].firstName} ${starts[0].lastName}`.trim() } : null;
  };

  const known = await knownCodeUnits(prisma);
  const text = (row: ExcelJS.Row, f: Field) => (cols.has(f) ? cellText(row.getCell(cols.get(f)!)) : "");

  type Planned = { firmRef: string; title: string; userId: number | null; text: string; createdAt: Date; excelRow: number };
  const planned: Planned[] = [];
  const noCode: string[] = [];
  const unknownCode: string[] = [];
  const unitsOfKnown = new Map<string, number>();
  let assumed = 0;
  const noDate: number[] = [];
  const emptyNote: number[] = [];
  const userMap = new Map<string, { user: string | null; count: number }>();

  sheet.eachRow((row, r) => {
    if (r <= headerRow) return;
    const code = text(row, "code");
    const note = cols.has("note") ? multiline(row.getCell(cols.get("note")!)) : "";
    const subject = text(row, "subject");
    const channel = text(row, "channel");
    const title = text(row, "title");
    if (!code && !note && !title) return; // boş satır
    if (!code) {
      noCode.push(`satır ${r}: ${title || "(ünvan yok)"}`);
      return;
    }
    if (!note && !subject) {
      emptyNote.push(r);
      return;
    }
    const knownUnit = unitOfCode(known, code);
    if (knownUnit) unitsOfKnown.set(knownUnit.unitKey, (unitsOfKnown.get(knownUnit.unitKey) ?? 0) + 1);
    const found = knownUnit ?? (UNKNOWN_UNIT ? { unitKey: normalizeSearch(UNKNOWN_UNIT), unit: UNKNOWN_UNIT } : null);
    if (!found) {
      unknownCode.push(`satır ${r}: ${code} ${title}`);
      return;
    }
    if (!knownUnit) assumed++;
    const day = cols.has("date") ? dayOf(row.getCell(cols.get("date")!)) : null;
    if (!day) {
      noDate.push(r);
      return;
    }
    const time = timeOf(cols.has("time") ? row.getCell(cols.get("time")!) : null);
    const userRaw = text(row, "user");
    const user = userOf(userRaw);
    const um = userMap.get(userRaw) ?? { user: user?.name ?? null, count: 0 };
    um.count++;
    userMap.set(userRaw, um);
    const head = [channel, subject].filter(Boolean).join(" · ");
    const body = [!user && userRaw ? `İlgili: ${userRaw}` : null, head || null, note || null].filter(Boolean).join("\n");
    planned.push({
      firmRef: codeRefOf(found.unit ?? found.unitKey, code),
      title,
      userId: user?.id ?? null,
      text: body.slice(0, 5000),
      createdAt: new Date(`${day}T${time}:00+03:00`),
      excelRow: r,
    });
  });

  // Firma kayıtları ve daha önce aktarılmış notlar
  const refs = [...new Set(planned.map((p) => p.firmRef))];
  const firms = await prisma.receivableFirm.findMany({ where: { firmRef: { in: refs } }, select: { id: true, firmRef: true } });
  const firmId = new Map(firms.map((f) => [f.firmRef, f.id]));
  const existing = firms.length
    ? await prisma.receivableNote.findMany({
        where: { firmId: { in: firms.map((f) => f.id) } },
        select: { firmId: true, text: true, createdAt: true },
      })
    : [];
  const seen = new Set(existing.map((n) => `${n.firmId}|${n.createdAt.toISOString()}|${n.text}`));
  const fresh = planned.filter((p) => {
    const id = firmId.get(p.firmRef);
    return !id || !seen.has(`${id}|${p.createdAt.toISOString()}|${p.text}`);
  });
  const dupInFile = new Set<string>();
  const toWrite = fresh.filter((p) => {
    const k = `${p.firmRef}|${p.createdAt.toISOString()}|${p.text}`;
    if (dupInFile.has(k)) return false;
    dupInFile.add(k);
    return true;
  });

  console.log(
    `Satır: ${planned.length + noCode.length + unknownCode.length + noDate.length + emptyNote.length} · aktarılacak not: ${toWrite.length} · ` +
      `firma: ${new Set(toWrite.map((p) => p.firmRef)).size} (Kokpit'te kaydı olmayan ${refs.filter((r) => !firmId.has(r)).length} firma için kayıt açılacak)`,
  );
  if (planned.length - toWrite.length) console.log(`Zaten aktarılmış / dosyada tekrar: ${planned.length - toWrite.length} (atlanır)`);
  console.log(
    `Kokpit'te kayıtlı kodların grup şirketi: ${[...unitsOfKnown].map(([u, n]) => `${u || "(yok)"} ${n}`).join(" · ") || "-"}`,
  );
  if (UNKNOWN_UNIT) {
    console.log(`Kokpit'te olmayan kod, "${UNKNOWN_UNIT}" carisi sayılan: ${assumed} not (firma gelince eşleşir)`);
    if ([...unitsOfKnown.keys()].some((u) => u !== normalizeSearch(UNKNOWN_UNIT))) {
      console.log(`DİKKAT: kayıtlı kodların bir kısmı başka grup şirketinde; dosyada yalnız ${UNKNOWN_UNIT} carileri olduğundan emin olun.`);
    }
  }
  console.log("İlgili Kullanıcı → Kokpit kullanıcısı:");
  for (const [raw, m] of [...userMap].sort((a, b) => b[1].count - a[1].count)) {
    console.log(`  ${raw || "(boş)"} → ${m.user ?? "BULUNAMADI (not yazarsız, metne 'İlgili:' yazılır)"} · ${m.count} not`);
  }
  const list = (label: string, items: (string | number)[]) => {
    if (!items.length) return;
    console.log(`${label}: ${items.length}`);
    for (const i of items.slice(0, 20)) console.log(`  ${typeof i === "number" ? `satır ${i}` : i}`);
    if (items.length > 20) console.log(`  … ve ${items.length - 20} tane daha`);
  };
  list("Cari kodu boş (aktarılmaz)", noCode);
  list("Cari kodu Kokpit'te yok (aktarılmaz)", unknownCode);
  list("Tarihi okunamadı (aktarılmaz)", noDate);
  list("Not ve konu boş (aktarılmaz)", emptyNote);
  if (toWrite[0]) {
    const p = toWrite[0];
    console.log(`Örnek (satır ${p.excelRow}): ${p.firmRef} · ${p.createdAt.toISOString()}\n  ${p.text.replace(/\n/g, "\n  ")}`);
  }

  if (!APPLY) {
    console.log("\nUygulamak için aynı komutun sonuna --uygula ekleyin (önce veritabanı yedeği alın).");
    return;
  }
  await prisma.$transaction(
    async (tx) => {
      // Kokpit'te kaydı olmayan firmalar için kayıt (ünvan son bakiye listesinden, yoksa Excel'den)
      for (const ref of refs.filter((r) => !firmId.has(r))) {
        const last = await tx.receivableBalance.findFirst({
          where: { firmKey: { startsWith: `${ref}|` } },
          orderBy: { importId: "desc" },
          select: { title: true },
        });
        const title = last?.title ?? planned.find((p) => p.firmRef === ref)?.title ?? ref;
        const created = await tx.receivableFirm.create({ data: { firmRef: ref, title: title.slice(0, 500) }, select: { id: true } });
        firmId.set(ref, created.id);
      }
      for (let i = 0; i < toWrite.length; i += 500) {
        await tx.receivableNote.createMany({
          data: toWrite.slice(i, i + 500).map((p) => ({
            firmId: firmId.get(p.firmRef)!,
            text: p.text,
            userId: p.userId,
            createdAt: p.createdAt,
          })),
        });
      }
    },
    { timeout: 120_000 },
  );
  console.log(`\nYazıldı: ${toWrite.length} not.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
