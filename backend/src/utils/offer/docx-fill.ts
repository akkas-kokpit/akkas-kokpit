import JSZip from "jszip";

/**
 * Word (.docx) şablonundaki {etiket}leri değerleriyle değiştirir.
 *
 * Word, yazılan metni çoğu zaman birkaç parçaya (run) böler: "{teklif_no}"
 * belgede "{tek" + "lif_no}" gibi durabilir. Bu yüzden her paragrafın metni
 * birleştirilip öyle aranır; değer, etiketin başladığı parçaya yazılır ve
 * etiketin diğer parçalardaki kalan harfleri silinir. Böylece yazı tipi ve
 * biçim, etiketin ilk harfindeki gibi kalır. Metnin geri kalanına dokunulmaz.
 *
 * Gövde, üst bilgi ve alt bilgi (header/footer) dosyalarının hepsi işlenir.
 */

/** Şablonda kullanılabilecek etiket biçimi: {kucuk_harf_ve_alt_cizgi} */
export const TAG_PATTERN = /\{([a-z_]+)\}/g;

/**
 * Bir etiketin değeri bu işaretse, etiketin bulunduğu tablo satırı belgeden
 * tamamen çıkarılır (ör. kişi başı fiyatta "İLAVE KİŞİ BAŞI" satırı).
 */
export const REMOVE_ROW = "\u2063SATIRI_KALDIR\u2063";

/** İşaretin geçtiği tablo satırlarını (<w:tr>…</w:tr>) siler */
function removeMarkedRows(xml: string): string {
  let out = xml;
  for (let index = out.indexOf(REMOVE_ROW); index !== -1; index = out.indexOf(REMOVE_ROW)) {
    const start = Math.max(out.lastIndexOf("<w:tr>", index), out.lastIndexOf("<w:tr ", index));
    const close = out.indexOf("</w:tr>", index);
    if (start === -1 || close === -1) {
      // Tablo satırında değilse yalnızca işaret silinir
      out = out.slice(0, index) + out.slice(index + REMOVE_ROW.length);
      continue;
    }
    out = out.slice(0, start) + out.slice(close + "</w:tr>".length);
  }
  return out;
}

type TextNode = {
  /** XML içindeki <w:t ...> açılış etiketinin başladığı yer */
  start: number;
  /** </w:t> kapanışının bittiği yer */
  end: number;
  openTag: string;
  text: string;
  changed: boolean;
};

const ENTITY: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return ENTITY[code] ?? match;
  });
}

export function encodeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Belgedeki metin parçalarını paragraflara göre gruplar. Metin kutusu gibi
 * iç içe paragraflar da doğru gruplanır (her metin en içteki paragrafa aittir).
 */
function collectParagraphs(xml: string): TextNode[][] {
  const token =
    /<w:p(?=[\s>/])[^>]*?(\/?)>|<\/w:p>|<w:t(?=[\s>])([^>]*)>([\s\S]*?)<\/w:t>/g;
  const groups = new Map<number, TextNode[]>();
  const stack: number[] = [];
  let nextId = 0;
  let match: RegExpExecArray | null;

  while ((match = token.exec(xml))) {
    const raw = match[0];
    if (raw.startsWith("</w:p")) {
      stack.pop();
    } else if (raw.startsWith("<w:p")) {
      if (match[1] !== "/") stack.push(nextId++);
    } else {
      const paragraph = stack.at(-1) ?? -1;
      const list = groups.get(paragraph) ?? [];
      list.push({
        start: match.index,
        end: match.index + raw.length,
        openTag: `<w:t${match[2]}>`,
        text: decodeXml(match[3]),
        changed: false,
      });
      groups.set(paragraph, list);
    }
  }

  return [...groups.values()];
}

/**
 * Bir paragraftaki metin parçalarında [from, to) aralığını `value` ile değiştirir.
 * Değer aralığın başladığı parçaya yazılır; sonraki parçalardaki kısım silinir.
 */
function replaceRange(nodes: TextNode[], from: number, to: number, value: string): void {
  let offset = 0;
  let written = false;

  for (const node of nodes) {
    const nodeStart = offset;
    const nodeEnd = offset + node.text.length;
    offset = nodeEnd;

    if (nodeEnd <= from || nodeStart >= to) continue;

    const cutFrom = Math.max(from, nodeStart) - nodeStart;
    const cutTo = Math.min(to, nodeEnd) - nodeStart;
    const insert = written ? "" : value;
    written = true;

    node.text = node.text.slice(0, cutFrom) + insert + node.text.slice(cutTo);
    node.changed = true;
  }
}

/**
 * XML metnindeki eşleşmeleri değiştirir. `find` her paragrafın birleşik
 * metninde çalışır ve değiştirilecek aralıkları döner.
 */
export function replaceInXml(
  xml: string,
  find: (paragraphText: string) => Array<{ from: number; to: number; value: string }>,
): { xml: string; count: number } {
  const paragraphs = collectParagraphs(xml);
  let count = 0;

  for (const nodes of paragraphs) {
    const text = nodes.map((node) => node.text).join("");
    const hits = find(text);
    // Sondan başa: önceki konumlar kaymasın
    for (const hit of [...hits].sort((a, b) => b.from - a.from)) {
      replaceRange(nodes, hit.from, hit.to, hit.value);
      count++;
    }
  }

  const changed = paragraphs
    .flat()
    .filter((node) => node.changed)
    .sort((a, b) => a.start - b.start);

  if (changed.length === 0) return { xml, count };

  let out = "";
  let cursor = 0;
  for (const node of changed) {
    // Baştaki/sondaki boşluklar kaybolmasın
    const open = /xml:space=/.test(node.openTag)
      ? node.openTag
      : node.openTag.replace(/^<w:t/, '<w:t xml:space="preserve"');
    out += xml.slice(cursor, node.start) + open + encodeXml(node.text) + "</w:t>";
    cursor = node.end;
  }
  out += xml.slice(cursor);

  return { xml: out, count };
}

/** Metin içeren Word bölümleri: gövde, üst/alt bilgiler, dipnotlar */
function textParts(zip: JSZip): string[] {
  return Object.keys(zip.files).filter((name) =>
    /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name),
  );
}

/** Şablondaki etiketlerin listesi (tekrarsız) */
export async function findTags(buffer: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(buffer);
  const tags = new Set<string>();

  for (const name of textParts(zip)) {
    const xml = await zip.file(name)!.async("string");
    replaceInXml(xml, (text) => {
      for (const match of text.matchAll(TAG_PATTERN)) tags.add(match[1]);
      return [];
    });
  }

  return [...tags];
}

/**
 * Şablonu doldurur. Bilinmeyen etiketler olduğu gibi bırakılır ki şablondaki
 * yazım hatası belgede görünsün ve fark edilsin.
 */
export async function fillDocx(
  template: Buffer,
  values: Record<string, string>,
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(template);

  if (!zip.file("word/document.xml")) {
    throw new Error("Şablon geçerli bir Word (.docx) dosyası değil.");
  }

  for (const name of textParts(zip)) {
    const file = zip.file(name)!;
    const result = replaceInXml(await file.async("string"), (text) =>
      [...text.matchAll(TAG_PATTERN)]
        .filter((match) => match[1] in values)
        .map((match) => ({
          from: match.index!,
          to: match.index! + match[0].length,
          value: values[match[1]],
        })),
    );
    if (result.count > 0) zip.file(name, removeMarkedRows(result.xml));
  }

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
