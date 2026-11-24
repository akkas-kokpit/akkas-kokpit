/**
 * Tek seferlik: "AKKAŞ BİLGİSAYAR MODEL 05.11.2026" Excel listesini zimmet sistemine aktarır.
 *
 * Kullanım (backend klasöründe):
 *   npx tsx scripts/zimmet-excel-aktar.ts scripts/zimmet-aktarim.json            → deneme, hiçbir şey yazmaz
 *   npx tsx scripts/zimmet-excel-aktar.ts scripts/zimmet-aktarim.json --uygula   → gerçekten aktarır
 *
 * - Kişiler isimden eşleştirilir (büyük/küçük harf ve Türkçe karakter farkı gözetilmez).
 * - Eşleşmeyen kişi varsa --uygula çalışmaz; JSON'da "person" alanını sistemdeki adla düzeltin
 *   ya da --eslesmeyen-depoya ile o cihazları depoya alın.
 * - Aynı liste iki kez aktarılamaz (hareket notundaki işaretten anlaşılır).
 * - "phones" listesindeki numaralar kişinin şirket cep telefonu alanına yazılır.
 * - Tüm aktarım tek işlemdir: bir hata olursa hiçbir kayıt yazılmaz.
 */
import { readFileSync } from "node:fs";

import { prisma } from "../src/config/env.js";

type Item = {
    row: number;
    person: string;
    status: "Zimmette" | "Depoda" | "Arızalı";
    category: string;
    brand: string;
    model: string;
    serial: string;
    specs: string;
    date: string; // "YYYY-MM-DD" ya da boş
    note: string;
};

type Phone = { row: number; person: string; phone: string; note?: string };

const MARKER = "Excel aktarımı (05.11.2026 listesi)";
const UNKNOWN_DATE = "Teslim tarihi bilinmiyor"; // asset.service.ts → UNKNOWN_ASSIGN_DATE_NOTE ile aynı

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const APPLY = args.includes("--uygula");
const UNMATCHED_TO_STOCK = args.includes("--eslesmeyen-depoya");

if (!file) {
    console.error("JSON dosyası verilmedi. Örnek: npx tsx scripts/zimmet-excel-aktar.ts scripts/zimmet-aktarim.json");
    process.exit(1);
}

/** Karşılaştırma için: küçük harf, Türkçe karakterler sadeleşir, unvanlar atılır */
function fold(s: string): string {
    return s
        .toLocaleLowerCase("tr")
        .replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g")
        .replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\b(av|dr|doktor|stj|hanim|bey)\b\.?/g, " ")
        .replace(/[^a-z ]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function distance(a: string, b: string): number {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
    for (let j = 1; j <= b.length; j++) d[0]![j] = j;
    for (let i = 1; i <= a.length; i++)
        for (let j = 1; j <= b.length; j++)
            d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length]![b.length]!;
}

function today(): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}
const toDate = (v: string) => new Date(`${v}T00:00:00.000Z`);

async function main() {
    const data = JSON.parse(readFileSync(file!, "utf8")) as { items: Item[]; phones?: Phone[] };
    const items = data.items;
    const phones = data.phones ?? [];

    const already = await prisma.assetEvent.count({ where: { note: { contains: MARKER } } });
    if (already > 0) {
        console.error(`Bu liste daha önce aktarılmış (${already} hareket bulundu). İşlem durduruldu.`);
        process.exit(1);
    }

    const users = await prisma.user.findMany({
        select: { id: true, firstName: true, lastName: true, isActive: true, phone: true },
    });
    const people = users.map((u) => ({ ...u, full: `${u.firstName} ${u.lastName}`.trim(), key: fold(`${u.firstName} ${u.lastName}`) }));

    type Match = { userId: number; name: string; how: "tam" | "kısmi" | "yakın"; inactive: boolean };
    function match(name: string): Match | "yok" | "birden fazla" {
        const key = fold(name);
        const pick = (list: typeof people, how: Match["how"]) =>
            list.length === 1 ? { userId: list[0]!.id, name: list[0]!.full, how, inactive: !list[0]!.isActive } : list.length > 1 ? "birden fazla" as const : null;

        const exact = pick(people.filter((p) => p.key === key), "tam");
        if (exact) return exact;
        const tokens = key.split(" ");
        const partial = pick(
            people.filter((p) => {
                const pt = p.key.split(" ");
                return tokens.every((t) => pt.includes(t)) || pt.every((t) => tokens.includes(t));
            }),
            "kısmi",
        );
        if (partial) return partial;
        const near = pick(people.filter((p) => distance(p.key, key) <= 2), "yakın");
        return near ?? "yok";
    }

    // Eşleştirme raporu
    const resolved = new Map<string, Match | "yok" | "birden fazla">();
    for (const it of items) if (it.status === "Zimmette" && !resolved.has(it.person)) resolved.set(it.person, match(it.person));
    for (const p of phones) if (!resolved.has(p.person)) resolved.set(p.person, match(p.person));

    const unmatched = [...resolved].filter(([, m]) => typeof m === "string");
    const fuzzy = [...resolved].filter(([, m]) => typeof m !== "string" && m.how !== "tam");
    const inactive = [...resolved].filter(([, m]) => typeof m !== "string" && m.inactive);

    console.log(`\nToplam ${items.length} cihaz: ${items.filter((i) => i.status === "Zimmette").length} zimmette, ` +
        `${items.filter((i) => i.status === "Depoda").length} depoda, ${items.filter((i) => i.status === "Arızalı").length} arızalı.`);
    console.log(`Kişi eşleşmesi: ${resolved.size - unmatched.length}/${resolved.size} kişi bulundu.`);

    if (fuzzy.length) {
        console.log("\nTAM AYNI OLMAYAN EŞLEŞMELER (kontrol edin):");
        for (const [n, m] of fuzzy) if (typeof m !== "string") console.log(`  Excel: ${n.padEnd(28)} → Sistem: ${m.name} (${m.how})`);
    }
    if (inactive.length) {
        console.log("\nPASİF PERSONELE ZİMMETLENECEKLER:");
        for (const [n, m] of inactive) if (typeof m !== "string") console.log(`  ${n} → ${m.name}`);
    }
    if (unmatched.length) {
        console.log(`\nSİSTEMDE BULUNAMAYANLAR${UNMATCHED_TO_STOCK ? " (depoya alınacak)" : ""}:`);
        for (const [n, m] of unmatched) console.log(`  ${n}  (${m})`);
    }

    // Kişide zaten kayıtlı cihaz varsa uyar (çift kayıt olmasın)
    const holders = await prisma.asset.groupBy({ by: ["userId"], where: { status: "ASSIGNED", userId: { not: null } }, _count: true });
    const existing = new Map(holders.map((h) => [h.userId, h._count]));
    const dup = [...resolved].filter(([, m]) => typeof m !== "string" && existing.get(m.userId));
    if (dup.length) {
        console.log("\nSİSTEMDE ZATEN ZİMMETİ OLANLAR (çift kayıt olmadığından emin olun):");
        for (const [n, m] of dup) if (typeof m !== "string") console.log(`  ${m.name}: ${existing.get(m.userId)} cihaz`);
    }

    if (phones.length) {
        console.log("\nŞİRKET CEP TELEFONU YAZILACAKLAR:");
        for (const p of phones) {
            const m = resolved.get(p.person);
            if (!m || typeof m === "string") { console.log(`  ${p.person}: kişi bulunamadı, yazılmayacak`); continue; }
            const current = people.find((u) => u.id === m.userId)?.phone;
            console.log(`  ${m.name}: ${current ? `${current} → ` : ""}${p.phone}${current && current !== p.phone ? "  (MEVCUT NUMARANIN YERİNE YAZILACAK)" : ""}`);
        }
    }

    if (!APPLY) {
        console.log("\nDENEME: hiçbir şey yazılmadı. Sorun yoksa sonuna --uygula ekleyip tekrar çalıştırın.\n");
        return;
    }
    if (unmatched.length && !UNMATCHED_TO_STOCK) {
        console.error("\nBulunamayan kişiler var. JSON'daki adları düzeltin ya da --eslesmeyen-depoya ekleyin. Hiçbir şey yazılmadı.");
        process.exit(1);
    }

    // Kategoriler (yoksa açılır)
    const categoryIds = new Map<string, number>();
    for (const name of new Set(items.map((i) => i.category))) {
        const found = await prisma.assetCategory.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
        categoryIds.set(name, found ? found.id : (await prisma.assetCategory.create({ data: { name } })).id);
    }

    const now = today();
    let created = 0;
    await prisma.$transaction(async (tx) => {
        for (const it of items) {
            const m = it.status === "Zimmette" ? resolved.get(it.person) : undefined;
            const holder = m && typeof m !== "string" ? m : null;
            const status = it.status === "Arızalı" ? "FAULTY" : holder ? "ASSIGNED" : "IN_STOCK";

            const notes = it.row > 0 ? [MARKER, `Excel satırı ${it.row}`] : [MARKER];
            if (it.note) notes.push(it.note);
            if (it.status === "Zimmette" && !holder) notes.push(`Excel'de "${it.person}" adına kayıtlıydı; sistemde bulunamadığı için depoya alındı`);

            const serial = it.serial.trim() || null;
            if (serial && (await tx.asset.findFirst({ where: { serialNumber: { equals: serial, mode: "insensitive" } } }))) {
                console.warn(`  Satır ${it.row}: ${serial} seri numaralı cihaz zaten var, atlandı.`);
                continue;
            }

            const asset = await tx.asset.create({
                data: {
                    categoryId: categoryIds.get(it.category)!,
                    brand: it.brand,
                    modelName: it.model,
                    serialNumber: serial,
                    specifications: it.specs.trim() || null,
                    status,
                    userId: holder?.userId ?? null,
                    assignedAt: holder && it.date ? toDate(it.date) : null,
                    faultNote: status === "FAULTY" ? it.note || null : null,
                },
                select: { id: true },
            });

            const eventDate = toDate(holder && it.date ? it.date : now);
            await tx.assetEvent.create({
                data: {
                    assetId: asset.id,
                    type: "CREATED",
                    date: eventDate,
                    statusAfter: status === "FAULTY" ? "FAULTY" : "IN_STOCK",
                    note: notes.join(" · "),
                },
            });
            if (holder) {
                await tx.assetEvent.create({
                    data: {
                        assetId: asset.id,
                        type: "ASSIGNED",
                        date: eventDate,
                        statusAfter: "ASSIGNED",
                        userId: holder.userId,
                        note: it.date ? MARKER : `${MARKER} · ${UNKNOWN_DATE}`,
                    },
                });
            }
            created++;
        }

        for (const p of phones) {
            const m = resolved.get(p.person);
            if (!m || typeof m === "string") continue;
            await tx.user.update({ where: { id: m.userId }, data: { phone: p.phone } });
        }
    }, { timeout: 120_000 });

    console.log(`\nTamamlandı: ${created} cihaz aktarıldı${phones.length ? `, ${phones.length} telefon numarası yazıldı` : ""}.\n`);
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());