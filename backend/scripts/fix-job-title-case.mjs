/**
 * Kayıtlı unvanlarda her kelimenin baş harfini büyütür (tek seferlik).
 * "hemşire" -> "Hemşire", "satış ve pazarlama uzmanı" -> "Satış ve Pazarlama Uzmanı".
 * Kural, yeni unvan eklerken kullanılanla aynı: src/utils/title-case.ts
 *
 * Önce `npm run build` çalıştırılmış olmalı (derlenmiş dosyaları kullanır).
 *
 *   node scripts/fix-job-title-case.mjs           -> yalnızca ne değişeceğini gösterir
 *   node scripts/fix-job-title-case.mjs --uygula  -> değişiklikleri kaydeder
 */
import { prisma } from "../dist/config/env.js";
import { titleCaseEn, titleCaseTr } from "../dist/utils/title-case.js";

const apply = process.argv.includes("--uygula");

const titles = await prisma.jobTitle.findMany({ orderBy: { nameTr: "asc" } });
const taken = new Map(titles.map((t) => [t.nameTr, t.id]));

let changed = 0;
let skipped = 0;

for (const t of titles) {
    const nameTr = titleCaseTr(t.nameTr);
    const nameEn = t.nameEn ? titleCaseEn(t.nameEn) : null;
    if (nameTr === t.nameTr && nameEn === t.nameEn) continue;

    // Düzeltilmiş adla başka bir unvan zaten varsa (ör. "hemşire" ve "Hemşire") atla
    const other = taken.get(nameTr);
    if (other !== undefined && other !== t.id) {
        console.log(`ATLANDI  "${t.nameTr}" -> "${nameTr}" zaten var (id ${other}). Elle birleştirin.`);
        skipped++;
        continue;
    }

    console.log(`${apply ? "DÜZELTİLDİ" : "DÜZELECEK"}  "${t.nameTr}" -> "${nameTr}"` +
        (nameEn !== t.nameEn ? `   |   "${t.nameEn}" -> "${nameEn}"` : ""));
    if (apply) {
        await prisma.jobTitle.update({ where: { id: t.id }, data: { nameTr, nameEn } });
        taken.delete(t.nameTr);
        taken.set(nameTr, t.id);
    }
    changed++;
}

console.log(
    `\n${titles.length} unvan incelendi: ${changed} ${apply ? "düzeltildi" : "düzelecek"}, ${skipped} atlandı.` +
    (apply || changed === 0 ? "" : "\nKaydetmek için: node scripts/fix-job-title-case.mjs --uygula"),
);
await prisma.$disconnect();
