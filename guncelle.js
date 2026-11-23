
// guncelle.js — Kişi kartı imzası: Soyadı alanının tamamı büyük harf (2. dosya)
// Çalıştırma: proje kök klasöründe (akkas-kokpit)  →  node guncelle.js
const fs = require("fs");
const path = require("path");

const root = process.cwd();
const rel = (p) => path.relative(root, p).replace(/\\/g, "/");
const PLAN = [
 {
  "parts": [
   "frontend",
   "app",
   "(dashboard)",
   "_components",
   "screens",
   "people",
   "email-signature-section.tsx"
  ],
  "edits": [
   [
    "        () => ({ fullName: name, titleTr, titleEn, mobile: person.phone, email: person.email }),\n        [name, titleTr, titleEn, person.phone, person.email],",
    "        () => ({\n            fullName: name,\n            // Soyadı alanının tamamı imzada büyük yazılır (\"Bulan Tuncer\" -> \"BULAN TUNCER\")\n            lastName: person.lastName,\n            titleTr,\n            titleEn,\n            mobile: person.phone,\n            email: person.email,\n        }),\n        [name, person.lastName, titleTr, titleEn, person.phone, person.email],"
   ]
  ]
 }
];

const target = path.join(root, "frontend", "app", "(dashboard)", "_components", "screens", "people", "email-signature-section.tsx");
if (fs.existsSync(target) && fs.readFileSync(target, "utf8").includes("lastName: person.lastName")) {
  console.log("atlandı: bu güncelleme zaten uygulanmış.");
  console.log("TAMAM");
  process.exit(0);
}

const results = [];
let failed = false;

for (const { parts, edits, create } of PLAN) {
  const file = path.join(root, ...parts);
  if (create !== undefined) {
    if (fs.existsSync(file)) {
      console.error("ZATEN VAR:", rel(file));
      failed = true;
      continue;
    }
    results.push({ file, text: create, isNew: true });
    continue;
  }
  if (!fs.existsSync(file)) {
    console.error("BULUNAMADI:", rel(file));
    failed = true;
    continue;
  }
  const raw = fs.readFileSync(file, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  let text = raw.replace(/\r\n/g, "\n");

  for (const [oldText, newText] of edits) {
    const count = text.split(oldText).length - 1;
    if (count !== 1) {
      console.error(`HATA: ${rel(file)} içinde beklenen yer bulunamadı (${count} eşleşme):`);
      console.error("   " + oldText.split("\n")[0].trim());
      failed = true;
      break;
    }
    text = text.replace(oldText, () => newText);
  }
  results.push({ file, text: text.replace(/\n/g, eol) });
}

if (failed) {
  console.error("Hiçbir dosya değiştirilmedi. Çıktıyı Claude'a gönder.");
  process.exit(1);
}

/** Kaç satır eklendi / çıkarıldı (kaba sayım, özet için) */
function lineStats(before, after) {
  const count = (lines) => lines.reduce((map, line) => map.set(line, (map.get(line) || 0) + 1), new Map());
  const a = count(before.split("\n"));
  const b = count(after.split("\n"));
  let added = 0;
  let removed = 0;
  for (const [line, n] of b) added += Math.max(0, n - (a.get(line) || 0));
  for (const [line, n] of a) removed += Math.max(0, n - (b.get(line) || 0));
  return { added, removed };
}

console.log("");
console.log("Değişen dosyalar:");
for (const { file, text, isNew } of results) {
  const before = isNew ? "" : fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  if (isNew) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
  const { added, removed } = lineStats(before, text.replace(/\r\n/g, "\n"));
  console.log(`  ${isNew ? "YENİ  " : "DEĞİŞTİ"} ${rel(file)}  (+${added} / -${removed} satır)`);
}

// Git'in gördüğü değişiklikler (VS Code > Source Control > Changes ile aynı liste)
try {
  const { execSync } = require("child_process");
  const status = execSync("git status --short", { cwd: root, encoding: "utf8" }).trimEnd();
  console.log("");
  console.log("git status (commit edilmemiş tüm değişiklikler):");
  console.log(status ? status.split("\n").map((line) => "  " + line).join("\n") : "  (değişiklik yok)");
  console.log("");
  console.log("Bir dosyada neyin değiştiğini görmek için:  git diff -- \"dosya yolu\"");
} catch {
  // git yoksa özet yeterli
}
console.log("TAMAM");