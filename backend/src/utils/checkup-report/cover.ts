import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Firma analiz raporunun kapağı.
 *
 * Kapak HTML olarak hazırlanır ve Gotenberg'in içindeki tarayıcıyla (Chromium)
 * A4 boyutunda, 300 DPI bir resme çevrilir. Resim Word'ün ilk sayfasına tam
 * sayfa yerleştirilir; böylece kapak Word'de de PDF'te de aynı görünür.
 *
 * Gotenberg'e ulaşılamazsa null döner; rapor o zaman eski (yazılı) kapakla
 * hazırlanır, iş durmaz.
 */

const ASSET_DIR = path.resolve(
  process.env.CHECKUP_REPORT_ASSET_DIR ?? "assets/checkup-report",
);

const GOTENBERG_URL = (process.env.GOTENBERG_URL ?? "http://localhost:3005").replace(/\/+$/, "");

/** A4, 300 DPI */
export const COVER_WIDTH_PX = 2480;
export const COVER_HEIGHT_PX = 3508;

/** Tasarım 794 × 1123 piksellik (A4, 96 DPI) sayfaya göre çizilir, sonra büyütülür */
const DESIGN_WIDTH = 794;
const ZOOM = COVER_WIDTH_PX / DESIGN_WIDTH;

const RENDER_TIMEOUT_MS = 60_000;

const FONT_FILES = [
  { file: "Inter-Regular.otf", weight: 400 },
  { file: "Inter-Medium.otf", weight: 500 },
  { file: "Inter-SemiBold.otf", weight: 600 },
  { file: "Inter-Bold.otf", weight: 700 },
] as const;

export type CoverInfo = {
  companyName: string;
  /** "Silivri / İstanbul" gibi; boşsa gösterilmez */
  location: string | null;
  reportDate: string;
  naceCode: string | null;
  /** Firma logosu (PNG ya da JPEG); yoksa kartta logo alanı gösterilmez */
  companyLogo?: { data: Buffer; mimeType: "image/png" | "image/jpeg" } | null;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Kapağın HTML'i. Dosya adları Gotenberg'e aynı istekte gönderilen dosyalardır. */
export function coverHtml(info: CoverInfo, companyLogoFile: string | null): string {
  const facts: [string, string][] = [
    ["Rapor tarihi", info.reportDate],
    ...(info.naceCode ? ([["NACE kodu", info.naceCode]] as [string, string][]) : []),
    ["Hazırlayan", "Akkaş Group"],
  ];

  const fontFaces = FONT_FILES.map(
    (font) =>
      `@font-face{font-family:"Inter";src:url("${font.file}") format("opentype");font-weight:${font.weight};font-style:normal}`,
  ).join("");

  // Uzun unvanlarda yazı küçülür, kart taşmaz
  const nameLength = info.companyName.length;
  const nameSize = nameLength > 60 ? 20 : nameLength > 40 ? 22 : nameLength > 24 ? 25 : 27;

  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<style>
${fontFaces}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${COVER_WIDTH_PX}px;height:${COVER_HEIGHT_PX}px;overflow:hidden;background:#F2F5F6}
.page{zoom:${ZOOM};width:${DESIGN_WIDTH}px;height:1123px;position:relative;overflow:hidden;font-family:"Inter",sans-serif;color:#1F2D33;background:#F2F5F6}
.hero{position:absolute;left:0;top:0;width:100%;height:559px;background:#174C5A;overflow:hidden}
.hero:after{content:"";position:absolute;top:0;left:585px;width:600px;height:100%;background:#1D616E;transform:skewX(-20.3deg);transform-origin:top left}
.logo{position:absolute;z-index:2;left:64px;top:60px;width:193px;height:84px;background:#FFFFFF;border-radius:10px;display:flex;align-items:center;justify-content:center}
.logo img{max-width:165px;max-height:64px}
.tag{position:absolute;z-index:2;right:66px;top:95px;font-size:11px;font-weight:600;letter-spacing:3.3px;color:#8CCFD8}
.title{position:absolute;z-index:2;left:64px;top:216px;font-size:58px;line-height:1.08;font-weight:700;color:#FFFFFF;letter-spacing:-.5px}
.accent{position:absolute;z-index:2;left:64px;top:365px;width:57px;height:4px;background:#3BB3C3;border-radius:2px}
.card{position:absolute;z-index:3;left:64px;top:469px;width:666px;min-height:234px;background:#FFFFFF;border-radius:12px;box-shadow:0 10px 30px rgba(23,76,90,.14),0 2px 6px rgba(23,76,90,.06);display:flex;align-items:center;gap:34px;padding:38px}
.firm-logo{flex:0 0 159px;height:159px;border:1px solid #DDE5E8;border-radius:10px;display:flex;align-items:center;justify-content:center;padding:14px;background:#FFFFFF}
.firm-logo img{max-width:100%;max-height:100%;object-fit:contain}
.firm{min-width:0;flex:1}
.label{font-size:11px;font-weight:700;letter-spacing:2.6px;color:#1F8C9B}
.name{margin-top:10px;font-size:${nameSize}px;line-height:1.22;font-weight:700;color:#174C5A;overflow-wrap:break-word}
.place{margin-top:12px;font-size:14px;color:#5E6E75}
.facts{position:absolute;left:64px;right:64px;bottom:65px;display:flex;gap:19px}
.fact{flex:1;background:#FFFFFF;border-left:3px solid #1F7F8E;border-radius:4px;padding:18px 0 16px 23px}
.fact .k{font-size:10px;letter-spacing:1.6px;color:#6B7C83}
.fact .v{margin-top:6px;font-size:15px;font-weight:700;color:#1F2D33}
</style>
</head>
<body>
<div class="page">
  <div class="hero"></div>
  <div class="logo"><img src="akkas-logo.png" alt=""></div>
  <div class="tag">TEŞVİK CHECK-UP</div>
  <div class="title">Firma Analiz<br>Raporu</div>
  <div class="accent"></div>
  <div class="card">
    ${companyLogoFile ? `<div class="firm-logo"><img src="${companyLogoFile}" alt=""></div>` : ""}
    <div class="firm">
      <div class="label">HAZIRLANAN FİRMA</div>
      <div class="name">${escapeHtml(info.companyName.toLocaleUpperCase("tr-TR"))}</div>
      ${info.location ? `<div class="place">${escapeHtml(info.location)}</div>` : ""}
    </div>
  </div>
  <div class="facts">
    ${facts
      .map(
        ([key, value]) =>
          `<div class="fact"><div class="k">${escapeHtml(key.toLocaleUpperCase("tr-TR"))}</div><div class="v">${escapeHtml(value)}</div></div>`,
      )
      .join("")}
  </div>
</div>
</body>
</html>`;
}

/** Kapağı PNG olarak üretir. Gotenberg'e ulaşılamazsa ya da hata olursa null döner. */
export async function renderCoverPng(info: CoverInfo): Promise<Buffer | null> {
  try {
    const form = new FormData();
    const companyLogoFile = info.companyLogo
      ? info.companyLogo.mimeType === "image/png"
        ? "firma-logo.png"
        : "firma-logo.jpg"
      : null;

    form.append("files", new Blob([coverHtml(info, companyLogoFile)], { type: "text/html" }), "index.html");
    form.append(
      "files",
      new Blob([new Uint8Array(await readFile(path.join(ASSET_DIR, "kapak-akkas-logo.png")))], {
        type: "image/png",
      }),
      "akkas-logo.png",
    );
    for (const font of FONT_FILES) {
      form.append(
        "files",
        new Blob([new Uint8Array(await readFile(path.join(ASSET_DIR, "fonts", font.file)))], {
          type: "font/otf",
        }),
        font.file,
      );
    }
    if (info.companyLogo && companyLogoFile) {
      form.append(
        "files",
        new Blob([new Uint8Array(info.companyLogo.data)], { type: info.companyLogo.mimeType }),
        companyLogoFile,
      );
    }
    form.append("width", String(COVER_WIDTH_PX));
    form.append("height", String(COVER_HEIGHT_PX));
    form.append("clip", "true");
    form.append("format", "png");

    const response = await fetch(`${GOTENBERG_URL}/forms/chromium/screenshot/html`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(RENDER_TIMEOUT_MS),
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      console.warn(`Rapor kapağı oluşturulamadı (Gotenberg ${response.status}): ${detail}`);
      return null;
    }

    const png = Buffer.from(await response.arrayBuffer());
    if (png.subarray(1, 4).toString("ascii") !== "PNG") {
      console.warn("Rapor kapağı oluşturulamadı: Gotenberg'den gelen dosya PNG değil.");
      return null;
    }
    return png;
  } catch (error) {
    console.warn(`Rapor kapağı oluşturulamadı: ${(error as Error).message}`);
    return null;
  }
}
