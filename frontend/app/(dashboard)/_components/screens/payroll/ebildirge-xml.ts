import type { SgkBelgeTipi, SgkGroup, SgkWorkplaceHeader } from "@/lib/payroll";

/**
 * DİA E-Bildirge Hazırlama'nın "Dosyaya Kaydet" XML biçimi (örnek: DİA demo, Ocak 2026):
 *
 * <AYLIKBILDIRGELER>
 *   <ISYERI ISYERISICIL KONTROLNO ISYERIARACINO ISYERIUNVAN ISYERIADRES />
 *   <BORDRO DONEMAY DONEMYIL BELGEMAHIYET />          A = asıl, E = ek
 *   <BILDIRGELER BELGETURU KANUN>                     her belge türü + kanun için bir blok
 *     <SIGORTALILAR>
 *       <SIGORTALI SIRA TCKNO AD SOYAD PEK GUN EKSIKGUNNEDENI EKSIKGUNSAYISI />
 *
 * UTF-8, BOM yok, 2 boşluk girinti, LF, sonda satır sonu yok.
 * DİA boş değerli alanı yazmıyor (meslek kodu eksikken alan hiç yok). Giriş/çıkış günü,
 * çıkış nedeni, meslek kodu, ilk soyadı ve ikramiyenin alan adları örnekte görülmedi:
 * bunlardan biri dolu olan kişi varsa XML üretilmez (yanlış alan adıyla SGK reddeder).
 */

const MAHIYET: Partial<Record<SgkBelgeTipi, string>> = { ASIL: "A", EK: "E" };

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function attrs(values: [string, string | number | null | undefined][]) {
  return values
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([key, value]) => `${key}="${esc(String(value))}"`)
    .join(" ");
}

const isPositive = (amount: string) => Number(amount) > 0;

/** XML'e yazılamayan durumlar; boşsa dosya üretilebilir (önizleme satırlarıyla, kayıttan önce) */
export function ebildirgeXmlBlockers(belgeTipi: SgkBelgeTipi, workplace: { adres: string } | null, groups: SgkGroup[]) {
  const blockers: string[] = [];
  if (!MAHIYET[belgeTipi]) blockers.push("İptal belgesinin XML karşılığı DİA örneğinde yok; iptali e-Bildirge'de elle yapın.");
  if (workplace && workplace.adres.length > 50) blockers.push("İşyeri adresi 50 karakterden uzun.");
  const lines = groups.flatMap((group) => group.lines);
  const name = (line: SgkGroup["lines"][number]) => `${line.firstName} ${line.lastName}`;
  const list = (label: string, test: (line: SgkGroup["lines"][number]) => boolean) => {
    const names = [...new Set(lines.filter(test).map(name))];
    if (names.length) blockers.push(`${label}: ${names.join(", ")}`);
  };
  list("Ay içinde işe girişi var", (line) => line.entryDay !== null);
  list("Ay içinde çıkışı var", (line) => line.exitDay !== null);
  list("Meslek kodu dolu", (line) => Boolean(line.profession));
  list("İlk soyadı dolu", (line) => Boolean(line.firstSurname));
  list("İkramiyesi var", (line) => isPositive(line.bonus));
  return blockers;
}

export function buildEbildirgeXml(year: number, month: number, belgeTipi: SgkBelgeTipi, workplace: SgkWorkplaceHeader, groups: SgkGroup[]) {
  const out = ["<AYLIKBILDIRGELER>"];
  out.push(
    `  <ISYERI ${[
      ["ISYERISICIL", workplace.sicilNo],
      ["KONTROLNO", workplace.kontrolNo],
      ["ISYERIARACINO", workplace.araciNo],
      ["ISYERIUNVAN", workplace.unvan],
      ["ISYERIADRES", workplace.adres],
    ]
      // İşyeri alanları DİA'da boşken de yazılıyor
      .map(([key, value]) => `${key}="${esc(value)}"`)
      .join(" ")} />`,
  );
  out.push(`  <BORDRO ${attrs([["DONEMAY", String(month).padStart(2, "0")], ["DONEMYIL", year], ["BELGEMAHIYET", MAHIYET[belgeTipi]]])} />`);
  for (const group of groups) {
    out.push(`  <BILDIRGELER ${attrs([["BELGETURU", group.belgeTuru], ["KANUN", group.kanunNo]])}>`);
    out.push("    <SIGORTALILAR>");
    group.lines.forEach((line, index) => {
      const missing = line.missingDays > 0;
      out.push(
        `      <SIGORTALI ${attrs([
          ["SIRA", index + 1],
          ["TCKNO", line.tcNo],
          ["AD", line.firstName],
          ["SOYAD", line.lastName],
          ["PEK", Number(line.pek).toFixed(2)],
          ["GUN", line.days],
          ["EKSIKGUNNEDENI", missing ? line.missingReason : null],
          ["EKSIKGUNSAYISI", missing ? line.missingDays : null],
        ])} />`,
      );
    });
    out.push("    </SIGORTALILAR>");
    out.push("  </BILDIRGELER>");
  }
  out.push("</AYLIKBILDIRGELER>");
  return out.join("\n");
}
