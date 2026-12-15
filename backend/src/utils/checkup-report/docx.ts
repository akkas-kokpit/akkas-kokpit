import { readFile } from "node:fs/promises";
import path from "node:path";

import JSZip from "jszip";

import type { CheckupDetail } from "../../types/checkup.js";
import { renderCoverPng, type CoverInfo } from "./cover.js";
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
export const BRAND_HEADING = "MARKA DURUM RAPORU";

export const BRAND_PLACEHOLDER =
  "[Marka durum raporu buraya eklenecektir. Ekledikten sonra bu satırı siliniz.]";

/**
 * Raporun en altındaki hazırlayanlar (unvan ve ad soyad). Her raporda marka
 * bölümünden sonra kendiliğinden gelir. Kişi değişirse buradan güncellenir.
 */
export const REPORT_SIGNATURES: { title: string; name: string }[] = [
  { title: "Marka-Patent Uzmanı", name: "Ebru SULAK" },
  { title: "A Sınıfı İş Güvenliği Uzmanı", name: "Ömer ÇİÇEK" },
  { title: "Kalite Uzmanı", name: "Betül GÜNDÜZ" },
  { title: "Devlet Destekleri Uzmanı", name: "Betül GÜRSES" },
];

/** İmza tablosunu tanımak için (yüklenen Word'lerde elle eklenmiş olsa da) */
const SIGNATURE_MARKER = "Devlet Destekleri Uzmanı";

const plainText = (xml: string) => xml.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

/**
 * Bölümden imza tablosunu (ve elle eklenmiş benzerini) çıkarır. Elle
 * hazırlanmış raporlarda adlar tablonun altında ayrı bir satır olarak
 * yazılmış olabilir; birden çok hazırlayan adı geçen paragraf da çıkarılır.
 */
function withoutSignatures(xml: string): string {
  const names = REPORT_SIGNATURES.map((item) => item.name.toLocaleLowerCase("tr"));
  return xml
    .replace(/<w:tbl>(?:(?!<w:tbl>)[\s\S])*?<\/w:tbl>/g, (table) =>
      plainText(table).includes(SIGNATURE_MARKER) ? "" : table,
    )
    .replace(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g, (para) => {
      const text = plainText(para).toLocaleLowerCase("tr");
      return names.filter((name) => text.includes(name)).length >= 2 ? "" : para;
    });
}

// ---------------------------------------------------------------
// WordprocessingML yardımcıları
// ---------------------------------------------------------------

const FONT = "Calibri";
/** A4, 2,5 cm kenar boşluğu: yazı alanı genişliği (twip) */
const TEXT_WIDTH = 9072;
const TOPIC_WIDTH = 2700;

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
  /** Harf aralığı (twip), başlık etiketleri için */
  letterSpacing?: number;
  size?: number; // punto
  color?: string;
  highlight?: string;
  font?: string;
};

function run(text: string, options: RunOptions = {}): string {
  const size = Math.round((options.size ?? 11) * 2);
  const font = options.font ?? FONT;
  const props = [
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>`,
    options.bold ? "<w:b/><w:bCs/>" : "",
    options.color ? `<w:color w:val="${options.color}"/>` : "",
    options.letterSpacing ? `<w:spacing w:val="${options.letterSpacing}"/>` : "",
    `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`,
    options.highlight ? `<w:highlight w:val="${options.highlight}"/>` : "",
  ].join("");

  return `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

type ParagraphOptions = {
  /** Şablondaki paragraf stili (ör. "Heading1"). Verilirse aralık ve hizalama stilden gelir. */
  style?: string;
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
  /** Alt kenarlık: renk ve kalınlık (sekizde bir punto) */
  borderBottom?: { color: string; size: number };
};

function paragraph(runs: string, options: ParagraphOptions = {}): string {
  if (options.style) {
    return `<w:p><w:pPr><w:pStyle w:val="${options.style}"/></w:pPr>${runs}</w:p>`;
  }
  const props = [
    options.keepNext ? "<w:keepNext/>" : "",
    options.pageBreakBefore ? "<w:pageBreakBefore/>" : "",
    options.borderBottom
      ? `<w:pBdr><w:bottom w:val="single" w:sz="${options.borderBottom.size}" w:space="8" w:color="${options.borderBottom.color}"/></w:pBdr>`
      : "",
    options.tab ? `<w:tabs><w:tab w:val="left" w:pos="${options.tab}"/></w:tabs>` : "",
    `<w:spacing w:before="${options.before ?? 0}" w:after="${options.after ?? 140}" w:line="${options.line ?? 288}" w:lineRule="auto"/>`,
    options.firstLine || options.indentLeft || options.hanging
      ? `<w:ind w:left="${options.indentLeft ?? 0}"${options.hanging ? ` w:hanging="${options.hanging}"` : ""}${options.firstLine ? ` w:firstLine="${options.firstLine}"` : ""}/>`
      : "",
    `<w:jc w:val="${options.align ?? "both"}"/>`,
  ].join("");

  return `<w:p><w:pPr>${props}</w:pPr>${runs}</w:p>`;
}

/** Biçimsiz metin: görünüm paragraf stilinden gelir (başlıklar için) */
function plainRun(text: string): string {
  return `<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function pageBreak(): string {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
}

/** Tablo çizgileri: ince ve açık gri (sabit rapordaki tablolarla aynı) */
const TABLE_LINE = "D5DEE1";
const CELL_BORDERS = `<w:tcBorders><w:top w:val="single" w:sz="4" w:color="${TABLE_LINE}"/><w:left w:val="single" w:sz="4" w:color="${TABLE_LINE}"/><w:bottom w:val="single" w:sz="4" w:color="${TABLE_LINE}"/><w:right w:val="single" w:sz="4" w:color="${TABLE_LINE}"/></w:tcBorders>`;

function cell(
  content: string,
  width: number,
  options: { fill?: string; vAlign?: "top" | "center" } = {},
): string {
  return [
    "<w:tc><w:tcPr>",
    `<w:tcW w:w="${width}" w:type="dxa"/>`,
    CELL_BORDERS,
    options.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${options.fill}"/>` : "",
    '<w:tcMar><w:top w:w="90" w:type="dxa"/><w:left w:w="140" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tcMar>',
    `<w:vAlign w:val="${options.vAlign ?? "center"}"/>`,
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

/** Kapaktaki logo (şablondaki Akkaş logosunun kırpılmış hali) */
export const COVER_LOGO_PATH = path.resolve(
  process.env.CHECKUP_REPORT_LOGO ?? "assets/checkup-report/kapak-logo.png",
);
const COVER_LOGO_REL_ID = "rIdCheckupCoverLogo";
const COVER_LOGO_MEDIA = "word/media/checkup-kapak-logo.png";

/** Kurumsal renkler (Akkaş Group) */
const BRAND_DARK = "164D5B";
const BRAND = "168A9B";
const GRAY = "6B7C83";
/** Gövde metni ve alt başlıklar (şablondaki "Normal" ve "Başlık 3/4" ile aynı) */
const BODY_TEXT = "2B3A40";
/** Sonuçlar tablosu: başlık satırı ve konu sütunu (sabit rapordaki tablolarla aynı renkler) */
const BRAND_TABLE = "1D616E";
const TOPIC_FILL = "F3F7F8";
const COVER_FONT = "Calibri";

function coverLogoXml(widthCm: number, aspect: number): string {
  const cx = Math.round(widthCm * 360000);
  const cy = Math.round(cx * aspect);
  return (
    '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="9001" name="Akkas logo"/>` +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:nvPicPr><pic:cNvPr id="9001" name="Akkas logo"/><pic:cNvPicPr/></pic:nvPicPr>' +
    `<pic:blipFill><a:blip r:embed="${COVER_LOGO_REL_ID}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
  );
}

/**
 * Kapak: solda kurumsal renkte dikey şerit, sağda logo, başlık, firma adı ve
 * rapor bilgileri. Tek satırlı, sabit yükseklikte bir tablo olarak kurulur;
 * böylece Word'de ve PDF'te aynı görünür.
 */
function coverXml(checkup: CheckupDetail, date: Date, logoAspect: number | null): string {
  const cover = (text: string, options: RunOptions = {}) =>
    run(text, { font: COVER_FONT, ...options });

  const infoRows: [string, string][] = [
    ["Rapor tarihi", formatDate(date)],
    ...(checkup.naceCode ? ([["NACE kodu", checkup.naceCode]] as [string, string][]) : []),
    ["Hazırlayan", "Akkaş Group"],
  ];

  const infoTable =
    "<w:tbl><w:tblPr>" +
    '<w:tblW w:w="6200" w:type="dxa"/><w:tblLayout w:type="fixed"/>' +
    '<w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>' +
    "</w:tblPr>" +
    '<w:tblGrid><w:gridCol w:w="2200"/><w:gridCol w:w="4000"/></w:tblGrid>' +
    infoRows
      .map(
        ([label, value]) =>
          "<w:tr>" +
          `<w:tc><w:tcPr><w:tcW w:w="2200" w:type="dxa"/><w:tcBorders><w:bottom w:val="single" w:sz="4" w:color="D5DEE1"/></w:tcBorders></w:tcPr>${paragraph(
            cover(label.toLocaleUpperCase("tr-TR"), { size: 8, color: GRAY, letterSpacing: 20 }),
            { align: "left", before: 100, after: 100, line: 240 },
          )}</w:tc>` +
          `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/><w:tcBorders><w:bottom w:val="single" w:sz="4" w:color="D5DEE1"/></w:tcBorders></w:tcPr>${paragraph(
            cover(value, { size: 11, color: "1F2D33" }),
            { align: "left", before: 100, after: 100, line: 240 },
          )}</w:tc>` +
          "</w:tr>",
      )
      .join("") +
    "</w:tbl>";

  const content = [
    logoAspect !== null
      ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${coverLogoXml(6.2, logoAspect)}</w:p>`
      : paragraph(cover("Akkaş Group", { bold: true, size: 16, color: BRAND }), {
          align: "left",
          before: 0,
          after: 0,
        }),
    paragraph(cover("TEŞVİK CHECK-UP", { bold: true, size: 10, color: BRAND, letterSpacing: 40 }), {
      align: "left",
      before: 3600,
      after: 120,
      line: 240,
    }),
    paragraph(cover("Firma Analiz Raporu", { bold: true, size: 32, color: BRAND_DARK }), {
      align: "left",
      before: 0,
      after: 360,
      line: 240,
      borderBottom: { color: BRAND, size: 18 },
    }),
    paragraph(cover(checkup.companyName.trim(), { bold: true, size: 18, color: "1F2D33" }), {
      align: "left",
      before: 240,
      after: 0,
      line: 300,
    }),
    paragraph("", { before: 2600, after: 0, line: 240 }),
    infoTable,
    paragraph(
      cover(
        "Bu rapor, firma tarafından sağlanan bilgiler esas alınarak hazırlanmıştır ve firmaya özeldir.",
        { size: 8, color: GRAY },
      ),
      { align: "left", before: 600, after: 0, line: 240 },
    ),
  ].join("");

  // Sol şerit + içerik: tek satırlık tablo
  const BAND = 280;
  const GAP = 600;
  return (
    "<w:tbl><w:tblPr>" +
    `<w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
    '<w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>' +
    "</w:tblPr>" +
    `<w:tblGrid><w:gridCol w:w="${BAND}"/><w:gridCol w:w="${TEXT_WIDTH - BAND}"/></w:tblGrid>` +
    '<w:tr><w:trPr><w:trHeight w:val="13400" w:hRule="exact"/></w:trPr>' +
    `<w:tc><w:tcPr><w:tcW w:w="${BAND}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${BRAND}"/></w:tcPr><w:p/></w:tc>` +
    `<w:tc><w:tcPr><w:tcW w:w="${TEXT_WIDTH - BAND}" w:type="dxa"/><w:tcMar><w:left w:w="${GAP}" w:type="dxa"/><w:top w:w="200" w:type="dxa"/></w:tcMar></w:tcPr>${content}</w:tc>` +
    "</w:tr></w:tbl>" +
    pageBreak()
  );
}

const COVER_IMAGE_REL_ID = "rIdCheckupCoverImage";
const COVER_IMAGE_MEDIA = "word/media/checkup-kapak.png";

/**
 * Resim kapak: tam sayfa (A4) ayrı bir bölüm.
 * Resim satır içine değil, sayfanın sol üst köşesine sabitlenmiş ve metnin
 * arkasında duran bir görsel olarak yerleştirilir. Bu yapı, dosya Word'de
 * açılıp kaydedildikten sonra da LibreOffice/Gotenberg PDF'inde bozulmaz.
 * Bu bölümün üst/alt bilgisi olmadığı için kapakta antet görünmez; rapor
 * ikinci sayfadan itibaren şablondaki antetle devam eder.
 */
function imageCoverXml(): string {
  const cx = 7560310; // 21 cm
  const cy = 10692130; // 29,7 cm
  return (
    '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>' +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="0" w:footer="0" w:gutter="0"/>' +
    '<w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr></w:pPr>' +
    '<w:r><w:drawing>' +
    '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="1" locked="1" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    '<wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
    '<wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>` +
    '<wp:docPr id="9002" name="Kapak"/><wp:cNvGraphicFramePr/>' +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:nvPicPr><pic:cNvPr id="9002" name="Kapak"/><pic:cNvPicPr/></pic:nvPicPr>' +
    `<pic:blipFill><a:blip r:embed="${COVER_IMAGE_REL_ID}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    "</pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>"
  );
}

/** PNG genişlik/yükseklik oranı (dosya başlığından) */
function pngAspect(png: Buffer): number | null {
  if (png.length < 24 || png.toString("ascii", 1, 4) !== "PNG") return null;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  return width > 0 && height > 0 ? height / width : null;
}

/**
 * Kapak sayfasında her sayfadaki üst bilgi (logo) görünmesin: Word'ün
 * "ilk sayfa farklı" ayarı açılır; ilk sayfaya ait üst bilgi tanımlı olmadığı
 * için kapakta boş kalır, diğer sayfalarda aynen devam eder.
 */
function withTitlePage(sectPr: string): string {
  if (sectPr.includes("<w:titlePg")) return sectPr;
  const anchor = sectPr.search(/<w:(textDirection|bidi|rtlGutter|docGrid|printerSettings)\b|<\/w:sectPr>/);
  return anchor < 0 ? sectPr : sectPr.slice(0, anchor) + "<w:titlePg/>" + sectPr.slice(anchor);
}

function resultsXml(checkup: CheckupDetail, brandXml: string | null): string {
  const rows = buildResultRows(checkup);
  const parts: string[] = [];

  // Başlıklar şablondaki "Başlık 1" stilinde: yeni sayfada başlar, içindekilerde görünür
  parts.push(paragraph(plainRun("SONUÇLAR"), { style: "Heading1" }));

  for (const text of buildIntroParagraphs(checkup.companyName)) {
    parts.push(paragraph(run(text)));
  }

  parts.push(
    paragraph(run("Tespit edilen eksiklikler ve öneriler aşağıdaki gibidir:", { bold: true, color: BODY_TEXT }), {
      align: "left",
      before: 160,
      after: 160,
      keepNext: true,
    }),
  );

  const headerCell = (text: string, width: number) =>
    cell(
      paragraph(run(text, { bold: true, size: 10, color: "FFFFFF", letterSpacing: 10 }), {
        align: "left",
        before: 0,
        after: 0,
        line: 240,
      }),
      width,
      { fill: BRAND_TABLE },
    );

  const header =
    '<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>' +
    headerCell("KONU", TOPIC_WIDTH) +
    headerCell("DURUMU VE ÖNERİLER", TEXT_WIDTH - TOPIC_WIDTH) +
    "</w:tr>";

  const body = rows
    .map((row) => {
      const topic = paragraph(run(row.topic, { bold: true, size: 10.5, color: BODY_TEXT }), {
        align: "left",
        before: 0,
        after: 0,
        line: 252,
      });
      const items = row.items
        .map((item, index) =>
          paragraph(
            run("•", { size: 10.5, color: BODY_TEXT }) + "<w:r><w:tab/></w:r>" + run(item, { size: 10.5 }),
            {
              align: "left",
              indentLeft: 260,
              hanging: 260,
              tab: 260,
              before: index === 0 ? 0 : 80,
              after: 0,
              line: 264,
            },
          ),
        )
        .join("");
      return `<w:tr>${cell(topic, TOPIC_WIDTH, { fill: TOPIC_FILL, vAlign: "top" })}${cell(items, TEXT_WIDTH - TOPIC_WIDTH, { vAlign: "top" })}</w:tr>`;
    })
    .join("");

  parts.push(
    "<w:tbl><w:tblPr>" +
      `<w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/>` +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar><w:left w:w="140" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tblCellMar>' +
      "</w:tblPr>" +
      `<w:tblGrid><w:gridCol w:w="${TOPIC_WIDTH}"/><w:gridCol w:w="${TEXT_WIDTH - TOPIC_WIDTH}"/></w:tblGrid>` +
      header +
      body +
      "</w:tbl>",
  );

  // Marka durum raporu: markacı tarafından eklenir. Daha önce yüklenmiş bir
  // sürüm varsa oradaki bölüm aynen taşınır.
  parts.push(
    paragraph(plainRun(BRAND_HEADING), { style: "Heading1" }),
    brandXml ?? paragraph(run(BRAND_PLACEHOLDER, { highlight: "yellow" }), { align: "left" }),
  );

  // Hazırlayanlar: her raporun en altında
  parts.push(signatureXml());

  return parts.join("");
}

/**
 * Raporun en altındaki hazırlayanlar tablosu: üstte unvanlar, altta adlar
 * (çizgisiz, siyah). Sütunlar unvan uzunluğuna göre paylaştırılır; böylece
 * uzun unvanlar ("A Sınıfı İş Güvenliği Uzmanı") iki satıra bölünmez.
 */
function signatureXml(): string {
  const lengths = REPORT_SIGNATURES.map((item) => Math.max(item.title.length, item.name.length));
  const total = lengths.reduce((sum, value) => sum + value, 0);
  const widths = lengths.map((value) => Math.floor((TEXT_WIDTH * value) / total));
  const tableWidth = widths.reduce((sum, value) => sum + value, 0);
  const cellProps = (width: number) =>
    `<w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>` +
    '<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>' +
    '<w:tcMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tcMar>' +
    '<w:noWrap/><w:vAlign w:val="center"/></w:tcPr>';
  const row = (texts: string[], bold: boolean) =>
    "<w:tr>" +
    texts
      .map(
        (text, index) =>
          `<w:tc>${cellProps(widths[index])}` +
          paragraph(run(text, { bold, size: 9.5, color: "000000" }), { align: "center", after: 60 }) +
          "</w:tc>",
      )
      .join("") +
    "</w:tr>";

  return (
    paragraph("", { before: 480, after: 0 }) +
    "<w:tbl><w:tblPr>" +
    `<w:tblW w:w="${tableWidth}" w:type="dxa"/>` +
    '<w:jc w:val="center"/><w:tblLayout w:type="fixed"/>' +
    "</w:tblPr>" +
    `<w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>` +
    row(
      REPORT_SIGNATURES.map((item) => item.title),
      true,
    ) +
    row(
      REPORT_SIGNATURES.map((item) => item.name),
      false,
    ) +
    "</w:tbl>"
  );
}

// ---------------------------------------------------------------
// Marka bölümünü önceki sürümden taşıma
// ---------------------------------------------------------------

/** Önceki sürümden alınan marka bölümü (resimleriyle birlikte) */
export type BrandSection = {
  xml: string;
  relationships: { id: string; type: string; target: string; external: boolean }[];
  media: { path: string; data: Uint8Array }[];
};

const IMAGE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const LINK_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";

/**
 * Yüklenen Word'den "MARKA DURUM RAPORU" başlığından sonraki bölümü çıkarır.
 * Başlık bulunamazsa, bölüm hâlâ boşsa (sarı satır duruyorsa) ya da bölümde
 * taşınamayan bir öğe (grafik, gömülü nesne) varsa null döner; o zaman yeni
 * raporda boş marka bölümü gelir.
 */
export async function extractBrandSection(docx: Buffer): Promise<BrandSection | null> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(docx);
  } catch {
    return null;
  }

  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) return null;

  const headingAt = xml.lastIndexOf(`>${BRAND_HEADING}<`);
  const sectionAt = xml.lastIndexOf("<w:sectPr");
  if (headingAt < 0 || sectionAt < headingAt) return null;

  const headingEnd = xml.indexOf("</w:p>", headingAt);
  if (headingEnd < 0 || headingEnd > sectionAt) return null;

  let body = xml.slice(headingEnd + "</w:p>".length, sectionAt);
  // Gövdenin sonundaki sayfa ayarı bir paragrafın içindeyse (<w:p><w:pPr><w:sectPr…)
  // o paragrafın açılışı da bölüme girmiş olur; onu çıkar.
  const danglingParagraph = body.lastIndexOf("<w:p>");
  const danglingParagraphAttr = body.lastIndexOf("<w:p ");
  const lastOpen = Math.max(danglingParagraph, danglingParagraphAttr);
  if (lastOpen >= 0 && body.indexOf("</w:p>", lastOpen) < 0) {
    body = body.slice(0, lastOpen);
  }

  // İmza tablosu her raporda ayrıca eklendiği için taşınmaz (çift olmasın)
  body = withoutSignatures(body);
  // Sondaki boş satırlar (ve sayfa sonları) atılır: imza tablosu marka
  // bölümünün hemen altına gelsin, araya boş sayfa girmesin
  for (;;) {
    const last = body.match(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>\s*$/);
    if (!last || plainText(last[0]).trim() || /<w:(drawing|pict|object)\b/.test(last[0])) break;
    body = body.slice(0, last.index);
  }

  const plain = body.replace(/<[^>]+>/g, "");
  if (!plain.trim() && !body.includes("<w:drawing")) return null;
  if (plain.includes(BRAND_PLACEHOLDER.slice(1, 40))) return null;

  // Bölümdeki ilişkiler (resim, bağlantı)
  const ids = [...new Set([...body.matchAll(/r:(?:embed|id|link)="([^"]+)"/g)].map((m) => m[1]))];
  const relsXml = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";

  const relationships: BrandSection["relationships"] = [];
  const media: BrandSection["media"] = [];

  for (const [index, id] of ids.entries()) {
    const rel = [...relsXml.matchAll(/<Relationship\b[^>]*>/g)]
      .map((m) => m[0])
      .find((tag) => tag.includes(`Id="${id}"`));
    if (!rel) return null;

    const type = rel.match(/Type="([^"]+)"/)?.[1] ?? "";
    const target = rel.match(/Target="([^"]+)"/)?.[1] ?? "";
    const external = /TargetMode="External"/.test(rel);
    const newId = `rIdMarka${index + 1}`;

    if (type === LINK_REL && external) {
      relationships.push({ id: newId, type, target, external: true });
    } else if (type === IMAGE_REL && !external) {
      const sourcePath = path.posix.normalize(path.posix.join("word", target));
      const data = await zip.file(sourcePath)?.async("uint8array");
      if (!data) return null;
      const extension = path.posix.extname(target) || ".png";
      const newTarget = `media/marka-${index + 1}${extension}`;
      media.push({ path: `word/${newTarget}`, data });
      relationships.push({ id: newId, type, target: newTarget, external: false });
    } else {
      return null; // grafik, gömülü nesne vb. güvenle taşınamaz
    }

    body = body.split(`"${id}"`).join(`"${newId}"`);
  }

  return { xml: body, relationships, media };
}

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  emf: "image/x-emf",
  wmf: "image/x-wmf",
  tif: "image/tiff",
  tiff: "image/tiff",
  svg: "image/svg+xml",
};

async function addRelationships(
  zip: JSZip,
  relationships: BrandSection["relationships"],
): Promise<void> {
  if (relationships.length === 0) return;
  const relsPath = "word/_rels/document.xml.rels";
  const rels = await zip.file(relsPath)?.async("string");
  if (!rels) return;
  const tags = relationships
    .map(
      (rel) =>
        `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${escapeXml(rel.target)}"${rel.external ? ' TargetMode="External"' : ""}/>`,
    )
    .join("");
  zip.file(relsPath, rels.replace("</Relationships>", `${tags}</Relationships>`));
}

async function ensureContentTypes(zip: JSZip, extensions: string[]): Promise<void> {
  const typesPath = "[Content_Types].xml";
  let types = await zip.file(typesPath)?.async("string");
  if (!types) return;
  for (const extension of new Set(extensions.map((ext) => ext.toLowerCase()))) {
    const contentType = CONTENT_TYPES[extension];
    if (contentType && !new RegExp(`Extension="${extension}"`, "i").test(types)) {
      types = types.replace(
        "</Types>",
        `<Default Extension="${extension}" ContentType="${contentType}"/></Types>`,
      );
    }
  }
  zip.file(typesPath, types);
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
  brand: BrandSection | null = null,
  /** Kapaktaki firma logosu (yüklenmediyse null) */
  companyLogo: CoverInfo["companyLogo"] = null,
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

  const relationships: BrandSection["relationships"] = [...(brand?.relationships ?? [])];
  const extensions: string[] = [];

  // Kapak: önce tasarımlı resim kapak denenir (Gotenberg). Olmazsa eski yazılı kapak.
  const coverPng = await renderCoverPng({
    companyName: checkup.companyName,
    location: [checkup.district, checkup.city].filter(Boolean).join(" / ") || null,
    reportDate: formatDate(date),
    naceCode: checkup.naceCode ?? null,
    companyLogo,
  });

  let logoAspect: number | null = null;
  if (coverPng) {
    zip.file(COVER_IMAGE_MEDIA, coverPng);
    relationships.push({
      id: COVER_IMAGE_REL_ID,
      type: IMAGE_REL,
      target: "media/checkup-kapak.png",
      external: false,
    });
    extensions.push("png");
  } else {
    try {
      const logo = await readFile(COVER_LOGO_PATH);
      logoAspect = pngAspect(logo);
      if (logoAspect !== null) {
        zip.file(COVER_LOGO_MEDIA, logo);
        relationships.push({
          id: COVER_LOGO_REL_ID,
          type: IMAGE_REL,
          target: "media/checkup-kapak-logo.png",
          external: false,
        });
        extensions.push("png");
      }
    } catch {
      logoAspect = null; // logo yoksa kapak yazıyla devam eder
    }
  }
  for (const file of brand?.media ?? []) {
    zip.file(file.path, file.data);
    extensions.push(path.posix.extname(file.path).slice(1));
  }
  await addRelationships(zip, relationships);
  await ensureContentTypes(zip, extensions);

  const afterBody = bodyStart + "<w:body>".length;
  xml =
    xml.slice(0, afterBody) +
    (coverPng ? imageCoverXml() : coverXml(checkup, date, logoAspect)) +
    xml.slice(afterBody, sectionStart) +
    resultsXml(checkup, brand?.xml ?? null) +
    // Resim kapak ayrı bölüm olduğu için "ilk sayfa farklı" ayarı gerekmez
    // (gerekseydi raporun ilk iç sayfasında antet kaybolurdu).
    (coverPng ? xml.slice(sectionStart) : withTitlePage(xml.slice(sectionStart)));

  zip.file("word/document.xml", xml);

  // Üst ve alt bilgideki firma adı (şablonda "[FIRMA_ADI]" olarak duruyor)
  for (const name of Object.keys(zip.files).filter((file) => /^word\/(header|footer)\d*\.xml$/.test(file))) {
    const header = await zip.file(name)!.async("string");
    if (header.includes("[FIRMA_ADI]")) {
      zip.file(name, header.split("[FIRMA_ADI]").join(escapeXml(checkup.companyName)));
    }
  }

  return zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

/** Word dosyasının düz metni (yüklenen dosyanın kontrolü için) */
/**
 * Marka durum başlığından sonra hiçbir şey yoksa (sarı satır silinmiş ama yerine
 * bir şey eklenmemişse) true. Başlık bulunamazsa false: dosya yeniden düzenlenmiş olabilir.
 */
export async function isBrandSectionEmpty(docx: Buffer): Promise<boolean> {
  try {
    const zip = await JSZip.loadAsync(docx);
    const xml = await zip.file("word/document.xml")?.async("string");
    if (!xml) return false;

    const headingAt = xml.lastIndexOf(`>${BRAND_HEADING}<`);
    if (headingAt < 0) return false;

    const headingEnd = xml.indexOf("</w:p>", headingAt);
    // Hazırlayanlar tablosu marka bölümünden sayılmaz
    const body = withoutSignatures(xml.slice(headingEnd < 0 ? headingAt : headingEnd));
    if (/<w:(drawing|pict|object)\b/.test(body)) return false;

    const text = body
      .replace(/<w:sectPr[\s\S]*?<\/w:sectPr>/g, "")
      .replace(/<[^>]+>/g, "")
      .trim();
    return text === "";
  } catch {
    return false;
  }
}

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
