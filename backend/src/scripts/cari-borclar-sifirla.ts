/**
 * Cari Borçlar verilerini YEREL / TEST veritabanında sıfırlar (canlıda çalışmaz).
 *
 * Silinenler: bakiye yüklemeleri (ve bakiyeleri), tahsilat dosyaları, firma tahsilat
 * kayıtları (ayar, hatırlatma, geçmiş, WhatsApp mesajları), WhatsApp cevapları,
 * toplu gönderim işleri ve gönderim engelleri.
 * Kalanlar: kural ayarları (₺5.000 · 3 ay …), Kokpit firma kayıtları, kullanıcılar.
 *
 * Kullanım (backend klasöründe):
 *   npx tsx src/scripts/cari-borclar-sifirla.ts          → yalnız ne silineceğini sayar
 *   npx tsx src/scripts/cari-borclar-sifirla.ts --evet   → siler
 */
import { prisma } from "../config/env.js";

const db = process.env.DATABASE_URL ?? "";
const name = db.split("/").pop()?.split("?")[0] ?? "";
if (/prod/i.test(name) || /prod/i.test(db.split("@").pop() ?? "")) {
  throw new Error("Canlı (prod) veritabanında çalışmaz. Yalnız yerel / test için.");
}

const counts = {
  "bakiye yüklemesi": await prisma.receivableImport.count(),
  "tahsilat dosyası": await prisma.receivablePaymentImport.count(),
  "firma kaydı (ayar, hatırlatma, geçmiş, mesajlar)": await prisma.receivableFirm.count(),
  "WhatsApp cevabı": await prisma.receivableReply.count(),
  "toplu gönderim işi": await prisma.receivableSendJob.count(),
  "gönderim engeli": await prisma.receivableSendBlock.count(),
};
console.log(`Veritabanı: ${name}`);
for (const [k, v] of Object.entries(counts)) console.log(`  ${v} ${k}`);

if (!process.argv.includes("--evet")) {
  console.log('\nHiçbir şey silinmedi. Silmek için komutun sonuna " --evet" ekleyin.');
} else {
  await prisma.$transaction([
    prisma.receivableSendJob.deleteMany({}),
    prisma.receivableSendBlock.deleteMany({}),
    prisma.receivableReply.deleteMany({}),
    prisma.receivableFirm.deleteMany({}), // mesaj, hatırlatma, geçmiş: cascade
    prisma.receivablePaymentImport.deleteMany({}), // hareketler: cascade
    prisma.receivableImport.deleteMany({}), // bakiyeler: cascade
  ]);
  console.log("\nCari Borçlar verileri silindi. Kural ayarları duruyor.");
}
await prisma.$disconnect();
