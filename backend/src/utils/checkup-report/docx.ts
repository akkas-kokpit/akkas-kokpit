import { readFile } from "node:fs/promises";
import path from "node:path";

import JSZip from "jszip";

import type { CheckupDetail } from "../../types/checkup.js";
import { buildIntroParagraphs, buildResultRows } from "./results.js";

/**
 * Sabit rapor (Word şablonu). Rapor metni değişirse bu dosyayı Word'de
 * düzenleyip aynı adla kaydetmeniz yeterli; kodda değişiklik gerekmez.
 */
export const REPORT_TEMPLATE_PATH = path.resolve(
  process.env.CHECKUP_REPORT_TEMPLATE ?? "assets/checkup-report/sabit-rapor.docx",
);

/**
 * Raporun sonunda, kontrol eden kişinin marka durum raporunu ekleyeceği yer.
 * Onay sırasında bu yazı hâlâ duruyorsa onay verilmez.
 */
export const BRAND_PLACEHOLDER =
  "[Marka durum raporu buraya eklenecektir. Ekledikten sonra bu satırı siliniz.]";

// ---------------------------------------------------------------
// WordprocessingML yardımcıları
// ---------------------------------------------------------------

const FONT = "Times New Roman";
/** A4, 2,5 cm kenar boşluğu: yazı alanı genişliği (twip) */
const TEXT_WIDTH = 9072;
const TOPIC_WIDTH = 2400;

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Word'ün kabul etmediği kontrol karakterleri
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

type RunOptions = {
  bold?: boolean;
  size?: number; // punto
  color?: string;
  highlight?: string;
  font?: string;
};

function run(text: string, options: RunOptions = {}): string {
  const size = (options.size ?? 12) * 2;
  const font = options.font ?? FONT;
  const props = [
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>`,
    options.bold ? "<w:b/><w:bCs/>" : "",
    options.color ? `<w:color w:val="${options.color}"/>` : "",
    `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`,
    options.highlight ? `<w:highlight w:val="${options.highlight}"/>` : "",
  ].join("");

  return `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

type ParagraphOptions = {
  align?: "left" | "center" | "both";
  before?: number; // twip
  after?: number;
  line?: number; // 240 = tek satır, 360 = 1,5 satır
  firstLine?: number;
  indentLeft?: number;
  hanging?: number;
  tab?: number;
  keepNext?: boolean;
  pageBreakBefore?: boolean;
};

function paragraph(runs: string, options: ParagraphOptions = {}): string {
  const props = [
    options.keepNext ? "<w:keepNext/>" : "",
    options.pageBreakBefore ? "<w:pageBreakBefore/>" : "",
    options.tab ? `<w:tabs><w:tab w:val="left" w:pos="${options.tab}"/></w:tabs>` : "",
    `<w:spacing w:before="${options.before ?? 120}" w:after="${options.after ?? 120}" w:line="${options.line ?? 360}" w:lineRule="auto"/>`,
    options.firstLine || options.indentLeft || options.hanging
      ? `<w:ind w:left="${options.indentLeft ?? 0}"${options.hanging ? ` w:hanging="${options.hanging}"` : ""}${options.firstLine ? ` w:firstLine="${options.firstLine}"` : ""}/>`
      : "",
    `<w:jc w:val="${options.align ?? "both"}"/>`,
  ].join("");

  return `<w:p><w:pPr>${props}</w:pPr>${runs}</w:p>`;
}

function pageBreak(): string {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
}

const CELL_BORDERS =
  '<w:tcBorders><w:top w:val="single" w:sz="4" w:color="000000"/><w:left w:val="single" w:sz="4" w:color="000000"/><w:bottom w:val="single" w:sz="4" w:color="000000"/><w:right w:val="single" w:sz="4" w:color="000000"/></w:tcBorders>';

function cell(content: string, width: number, options: { shade?: boolean } = {}): string {
  return [
    "<w:tc><w:tcPr>",
    `<w:tcW w:w="${width}" w:type="dxa"/>`,
    CELL_BORDERS,
    options.shade ? '<w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/>' : "",
    '<w:vAlign w:val="center"/>',
    "</w:tcPr>",
    content,
    "</w:tc>",
  ].join("");
}

// ---------------------------------------------------------------
// Bölümler
// ---------------------------------------------------------------

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function coverXml(checkup: CheckupDetail, date: Date): string {
  return [
    paragraph(run("FİRMA ANALİZ RAPORU", { bold: true, size: 26, color: "164D5B" }), {
      align: "center",
      before: 4200,
      after: 600,
      line: 240,
    }),
    paragraph(run(checkup.companyName.trim(), { bold: true, size: 18 }), {
      align: "center",
      before: 0,
      after: 2400,
      line: 300,
    }),
    paragraph(run(formatDate(date), { size: 12 }), {
      align: "center",
      before: 0,
      after: 0,
    }),
    paragraph(run("Akkaş Group", { bold: true, size: 12, color: "168A9B" }), {
      align: "center",
      before: 0,
      after: 0,
    }),
    pageBreak(),
  ].join("");
}

function resultsXml(checkup: CheckupDetail): string {
  const rows = buildResultRows(checkup);
  const parts: string[] = [];

  parts.push(
    paragraph(run("SONUÇLAR", { bold: true }), {
      align: "left",
      pageBreakBefore: true,
      keepNext: true,
    }),
  );

  for (const text of buildIntroParagraphs(checkup.companyName)) {
    parts.push(paragraph(run(text), { firstLine: 709 }));
  }

  parts.push(
    paragraph(run("Tespit edilen eksiklikler ve öneriler aşağıdaki gibidir:", { bold: true }), {
      align: "left",
      before: 240,
      keepNext: true,
    }),
  );

  const header =
    '<w:tr><w:trPr><w:tblHeader/></w:trPr>' +
    cell(paragraph(run("KONU", { bold: true, size: 11 }), { align: "center", line: 240 }), TOPIC_WIDTH, { shade: true }) +
    cell(
      paragraph(run("DURUMU VE ÖNERİLER", { bold: true, size: 11 }), { align: "center", line: 240 }),
      TEXT_WIDTH - TOPIC_WIDTH,
      { shade: true },
    ) +
    "</w:tr>";

  const body = rows
    .map((row) => {
      const topic = paragraph(run(row.topic, { bold: true, size: 11 }), {
        align: "center",
        line: 240,
      });
      const items = row.items
        .map((item) =>
          paragraph(
            run("➢", { size: 11, font: "Segoe UI Symbol" }) +
              '<w:r><w:tab/></w:r>' +
              run(item, { size: 11 }),
            { indentLeft: 340, hanging: 340, tab: 340, before: 60, after: 60, line: 276 },
          ),
        )
        .join("");
      return `<w:tr>${cell(topic, TOPIC_WIDTH)}${cell(items, TEXT_WIDTH - TOPIC_WIDTH)}</w:tr>`;
    })
    .join("");

  parts.push(
    "<w:tbl><w:tblPr>" +
      `<w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/>` +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar>' +
      "</w:tblPr>" +
      `<w:tblGrid><w:gridCol w:w="${TOPIC_WIDTH}"/><w:gridCol w:w="${TEXT_WIDTH - TOPIC_WIDTH}"/></w:tblGrid>` +
      header +
      body +
      "</w:tbl>",
  );

  // Marka durum raporu kontrol eden kişi tarafından eklenir
  parts.push(
    paragraph(run("MARKA DURUM RAPORU", { bold: true }), {
      align: "left",
      pageBreakBefore: true,
      keepNext: true,
    }),
    paragraph(run(BRAND_PLACEHOLDER, { highlight: "yellow" }), { align: "left" }),
  );

  return parts.join("");
}

// ---------------------------------------------------------------
// Rapor
// ---------------------------------------------------------------

/**
 * Kapak + sabit rapor + sonuçlar: tek bir Word dosyası.
 * Kapak şablonun en başına, sonuçlar en sonuna (sayfa ayarlarından önce) eklenir.
 */
export async function buildCheckupReportDocx(
  checkup: CheckupDetail,
  date = new Date(),
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await readFile(REPORT_TEMPLATE_PATH));
  const documentFile = zip.file("word/document.xml");

  if (!documentFile) {
    throw new Error("Rapor şablonu geçerli bir Word dosyası değil.");
  }

  let xml = await documentFile.async("string");

  const bodyStart = xml.indexOf("<w:body>");
  const sectionStart = xml.lastIndexOf("<w:sectPr");
  if (bodyStart < 0 || sectionStart < bodyStart) {
    throw new Error("Rapor şablonunun yapısı okunamadı.");
  }

  const afterBody = bodyStart + "<w:body>".length;
  xml =
    xml.slice(0, afterBody) +
    coverXml(checkup, date) +
    xml.slice(afterBody, sectionStart) +
    resultsXml(checkup) +
    xml.slice(sectionStart);

  zip.file("word/document.xml", xml);

  return zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

/** Word dosyasının düz metni (yüklenen dosyanın kontrolü için) */
export async function readDocxText(buffer: Buffer): Promise<string | null> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file("word/document.xml")?.async("string");
    if (!xml) return null;

    return xml
      .replace(/<w:tab\/>/g, " ")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&");
  } catch {
    return null;
  }
}
