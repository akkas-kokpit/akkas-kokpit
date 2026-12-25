import type { SgkBelgeTipi, SgkGroup, SgkWorkplaceHeader } from "@/lib/payroll";

/**
 * e-Bildirge V2 "XML Dosyası ile Yükleme" biçimi. Kaynak: SGK'nın AYLIKBILDIRGELER.xsd (sürüm 2.1,
 * ebildirge.sgk.gov.tr/WPEB/jsp/duyuru/meslekkod_files/AYLIKBILDIRGELER.xsd); dizilim DİA'nın
 * "Dosyaya Kaydet" çıktısıyla aynı:
 *
 * <AYLIKBILDIRGELER>
 *   <ISYERI ISYERISICIL(21) KONTROLNO ISYERIARACINO ISYERIUNVAN(≤50) ISYERIADRES(≤50) />
 *   <BORDRO DONEMAY DONEMYIL BELGEMAHIYET />                 A = asıl, E = ek
 *   <BILDIRGELER BELGETURU KANUN(5)>                         her belge türü + kanun için bir blok
 *     <SIGORTALILAR>
 *       <SIGORTALI SIRA TCKNO AD(≤18) SOYAD(≤18) [ILKSOYAD(≤18)] PEK [PRIM_IKRAMIYE] GUN
 *                  [GIRISGUN] [CIKISGUN] [EKSIKGUNNEDENI EKSIKGUNSAYISI] [ISTENCIKISNEDENI] [MESLEKKOD(≤9)] />
 *
 * - PEK = ücret + ikramiye (toplam prime esas kazanç); ikramiye ayrıca PRIM_IKRAMIYE'de yazar
 *   (SGK ücreti PEK − PRIM_IKRAMIYE olarak bulur).
 * - GIRISGUN / CIKISGUN: ggaa (5 Mart → 0503).
 * - UTF-8, BOM yok, 2 boşluk girinti, LF, sonda satır sonu yok. Boş değerli alan yazılmaz.
 * - Şemada sınırı olan alanlar (uzunluk) dosya üretilmeden önce ebildirgeXmlBlockers'ta denetlenir;
 *   SGK aşan değeri kesmez, belgeyi reddeder.
 * - İptal belgesinin XML karşılığı doğrulanmadı: iptal e-Bildirge'de elle yapılır.
 */

const MAHIYET: Partial<Record<SgkBelgeTipi, string>> = { ASIL: "A", EK: "E" };

/** Şemadaki uzunluk sınırları */
export const XML_LIMITS = { name: 18, unvan: 50, adres: 50, meslek: 9, sicil: 21 } as const;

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

/** Gün + ay → ggaa (5, 3 → "0503") */
const ggaa = (day: number | null, month: number) =>
  day === null ? null : `${String(day).padStart(2, "0")}${String(month).padStart(2, "0")}`;

/** XML'e yazılamayan durumlar; boşsa dosya üretilebilir (önizleme satırlarıyla, kayıttan önce) */
export function ebildirgeXmlBlockers(
  belgeTipi: SgkBelgeTipi,
  workplace: { adres: string; unvan?: string; sicilNo?: string } | null,
  groups: SgkGroup[],
) {
  const blockers: string[] = [];
  if (!MAHIYET[belgeTipi]) blockers.push("İptal belgesinin XML karşılığı doğrulanmadı; iptali e-Bildirge'de elle yapın.");
  if (workplace) {
    if (workplace.adres.length > XML_LIMITS.adres) blockers.push(`İşyeri adresi ${XML_LIMITS.adres} karakterden uzun (E-Bildirge › İşyerleri'nde kısaltın).`);
    if (workplace.unvan !== undefined && workplace.unvan.length > XML_LIMITS.unvan) {
      blockers.push(`İşyeri unvanı ${XML_LIMITS.unvan} karakterden uzun (E-Bildirge › İşyerleri'nde kısaltın).`);
    }
    if (workplace.sicilNo !== undefined && workplace.sicilNo.replace(/\s/g, "").length !== XML_LIMITS.sicil) {
      blockers.push(`İşyeri sicil no ${XML_LIMITS.sicil} hane değil.`);
    }
  }
  const lines = groups.flatMap((group) => group.lines);
  const name = (line: SgkGroup["lines"][number]) => `${line.firstName} ${line.lastName}`;
  const list = (label: string, test: (line: SgkGroup["lines"][number]) => boolean) => {
    const names = [...new Set(lines.filter(test).map(name))];
    if (names.length) blockers.push(`${label}: ${names.join(", ")}`);
  };
  const long = (value: string | null | undefined, limit: number) => (value ?? "").length > limit;
  list(`Adı ${XML_LIMITS.name} karakterden uzun`, (line) => long(line.firstName, XML_LIMITS.name));
  list(`Soyadı ${XML_LIMITS.name} karakterden uzun`, (line) => long(line.lastName, XML_LIMITS.name));
  list(`İlk soyadı ${XML_LIMITS.name} karakterden uzun`, (line) => long(line.firstSurname, XML_LIMITS.name));
  list(`Meslek kodu ${XML_LIMITS.meslek} karakterden uzun`, (line) => long(line.profession, XML_LIMITS.meslek));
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
      const bonus = isPositive(line.bonus) ? Number(line.bonus) : 0;
      out.push(
        `      <SIGORTALI ${attrs([
          ["SIRA", index + 1],
          ["TCKNO", line.tcNo],
          ["AD", line.firstName],
          ["SOYAD", line.lastName],
          ["ILKSOYAD", line.firstSurname],
          // Toplam PEK = ücret + ikramiye
          ["PEK", (Number(line.pek) + bonus).toFixed(2)],
          ["PRIM_IKRAMIYE", bonus > 0 ? bonus.toFixed(2) : null],
          ["GUN", line.days],
          ["GIRISGUN", ggaa(line.entryDay, month)],
          ["CIKISGUN", ggaa(line.exitDay, month)],
          ["EKSIKGUNNEDENI", missing ? line.missingReason : null],
          ["EKSIKGUNSAYISI", missing ? line.missingDays : null],
          ["ISTENCIKISNEDENI", line.exitDay !== null ? line.exitReason : null],
          ["MESLEKKOD", line.profession],
        ])} />`,
      );
    });
    out.push("    </SIGORTALILAR>");
    out.push("  </BILDIRGELER>");
  }
  out.push("</AYLIKBILDIRGELER>");
  return out.join("\n");
}
