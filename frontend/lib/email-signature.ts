/**
 * Akkaş Group e-posta imzası.
 *
 * Kişinin bilgilerinden, şirket standardına uygun HTML imza üretir.
 * Tablo tabanlı ve satır içi stilli: Outlook, Gmail ve telefon uygulamalarında
 * aynı görünür.
 *
 * Görseller (logo, marka şeridi, slogan, ikonlar) mailin içine gömülmez,
 * mail açılınca `assetBaseUrl` adresinden yüklenir. Dosyalar frontend'de
 * `public/imza/` klasöründe durur.
 */

export type SignaturePerson = {
  /** "Tuba Bulan" yazılsa da soyadı otomatik büyük harfe çevrilir: "Tuba BULAN" */
  fullName: string;
  /** Kişi kartındaki Soyadı alanı. Verilirse iki kelimelik soyadının tamamı büyük yazılır */
  lastName?: string | null;
  /** Türkçe unvan, ör. "Proje Uzman Yardımcısı" */
  titleTr?: string | null;
  /** İngilizce unvan, ör. "Project Specialist, Assistant" */
  titleEn?: string | null;
  /** Cep telefonu, ör. "05522262387" veya "0 552 226 23 87" */
  mobile?: string | null;
  email: string;
};

export type SignatureOptions = {
  /** Görsellerin bulunduğu public adres, sonunda / olmadan.
   *  ör. "https://kokpit.akkasgroup.com/imza" */
  assetBaseUrl: string;
  /** İmzanın genişliği (piksel). Varsayılan 640. */
  width?: number;
  /** En alttaki uzun KVKK / gizlilik metni. Varsayılan: var.
   *  JPEG standardında bu metin resmin içinde değil, altında yazı olarak durur. */
  includeLegalText?: boolean;
};

// ---- Şirket sabitleri: değişirse yalnızca burayı düzeltin ----
const COMPANY = {
  officePhone: "0 216 450 60 07",
  website: "www.akkasgroup.com",
  websiteUrl: "https://www.akkasgroup.com/",
  address: "Uzunçayır Cad. Akkaş Plaza No:51 Kadıköy-İstanbul",
  // TODO: KVKK aydınlatma metninin gerçek adresi
  privacyNoticeUrl: "https://akkasgroup.com/",
  social: {
    instagram: "https://www.instagram.com/akkasgroup/",
    twitter: "https://twitter.com/akkasgroup",
    facebook: "https://www.facebook.com/akkasgroup/",
    youtube: "https://www.youtube.com/@akkasgroup",
  },
};

const COLORS = {
  name: "#1F8FA8",
  text: "#333333",
  muted: "#6B6B6B",
  line: "#4FC3DA",
};

const FONT = "Calibri, 'Segoe UI', Arial, Helvetica, sans-serif";

const LEGAL_TEXT =
  "Bu e-posta ve ekleri, e-postada gönderildiği belirtilen kişi/kişilere özel ve gizli olup; " +
  "6698 sayılı Kişisel Verilerin Korunması Kanunu ve 25 Mayıs 2018 tarihli Avrupa Birliği Genel " +
  "Veri Koruma Tüzüğü (“GDPR”) kapsamında kişisel veriler içerebilmektedir. Bu e-posta ve " +
  "eklerinin tarafınıza gönderim amacı ile bağlantılı, sınırlı ve ölçülü olarak kullanılması " +
  "kanuni bir zorunluluktur. E-postanın içermekte olduğu kişisel veriler, gönderim amacı dışında " +
  "işlenemez, çoğaltılamaz, arşivlenemez, ilgili kişinin ve şirketimizin onayı olmaksızın üçüncü " +
  "kişilere aktarılamaz. Kişisel verilerin gönderim amacı gerçekleştiğinde yasal süreler içerisinde " +
  "tarafınızdan imha edilmesi gerekmektedir. Sizlere aktarılan kişisel verilerin, hukuka aykırı " +
  "olarak işlenmesinin ve erişilmesinin önlenmesi, ve bunların güvenliğinin sağlanmasına ilişkin " +
  "sorumluluklarınızın bulunduğunu hatırlatırız. Bu e-postanın muhatabı olmamanıza rağmen size " +
  "ulaşmış olması halinde e-postayı derhal imha ederek bu durumu gecikmeksizin tarafımıza " +
  "bildirmenizi rica ederiz.";

// ---- Yardımcılar ----

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * "tuba bulan" -> "Tuba BULAN", "ayşe nur yılmaz" -> "Ayşe Nur YILMAZ".
 * Soyadı ayrıca verilirse (kişi kartındaki Soyadı alanı) tamamı büyük yazılır:
 * ("Ayşe Yılmaz Kaya", "Yılmaz Kaya") -> "Ayşe YILMAZ KAYA"
 */
export function formatSignatureName(fullName: string, lastName?: string | null): string {
  const upper = (s: string) => s.toLocaleUpperCase("tr-TR");
  const title = (s: string) => upper(s.charAt(0)) + s.slice(1).toLocaleLowerCase("tr-TR");
  const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

  const all = words(fullName);
  if (all.length === 0) return "";
  const surname = words(lastName ?? "");
  // Soyadı verilmediyse ya da adın sonunda değilse eski kural: son kelime soyadı
  const endsWithSurname =
    surname.length > 0 &&
    surname.length < all.length &&
    upper(all.slice(-surname.length).join(" ")) === upper(surname.join(" "));
  const count = endsWithSurname ? surname.length : 1;
  return [...all.slice(0, -count).map(title), ...all.slice(-count).map(upper)].join(" ");
}

/** "05522262387" / "+90 552 226 2387" -> "0 552 226 23 87" */
export function formatTrPhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("90") && d.length === 12) d = d.slice(2);
  if (d.length === 10) d = "0" + d;
  if (d.length !== 11) return raw.trim();
  return `${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9, 11)}`;
}

function telHref(display: string): string {
  const d = display.replace(/\D/g, "");
  return "tel:+90" + d.replace(/^0/, "");
}

// ---- İmza ----

export function buildEmailSignature(
  person: SignaturePerson,
  { assetBaseUrl, width = 640, includeLegalText = true }: SignatureOptions,
): string {
  const logoWidth = Math.round(width * 0.4);
  const img = (file: string) => `${assetBaseUrl.replace(/\/$/, "")}/${file}`;
  const name = esc(formatSignatureName(person.fullName, person.lastName));
  // T: satırı herkes için aynı: şirket santrali
  const office = COMPANY.officePhone;
  const mobile = person.mobile ? formatTrPhone(person.mobile) : "";
  const email = person.email.trim();

  const td = `font-family:${FONT};font-size:13px;color:${COLORS.text};line-height:20px;`;
  const label = `font-family:${FONT};font-size:13px;color:${COLORS.name};width:28px;min-width:28px;white-space:nowrap;padding:0 6px 0 0;vertical-align:top;line-height:20px;`;
  const link = `color:${COLORS.text};text-decoration:none;`;

  const row = (lbl: string, content: string) =>
    `<tr><td width="28" style="${label}">${lbl}</td><td style="${td}">${content}</td></tr>`;

  const contactRows = [
    row("T:", `<a href="${telHref(office)}" style="${link}">${esc(office)}</a>`),
    mobile ? row("M:", `<a href="${telHref(mobile)}" style="${link}">${esc(mobile)}</a>`) : "",
    row("@:", `<a href="mailto:${esc(email)}" style="${link}">${esc(email)}</a>`),
    row("W:", `<a href="${COMPANY.websiteUrl}" style="${link}">${COMPANY.website}</a>`),
    row(
      `<img src="${img("konum.png")}" width="12" height="18" alt="" style="display:block;border:0;">`,
      `<span style="white-space:nowrap;">${esc(COMPANY.address)}</span>`,
    ),
  ].join("");

  const titles = [person.titleTr, person.titleEn]
    .filter((t): t is string => !!t && t.trim() !== "")
    .map((t) => esc(t.trim()))
    .join("<br>");

  const icon = (file: string, href: string, alt: string) =>
    `<a href="${href}" style="text-decoration:none;"><img src="${img(file)}" width="22" height="22" alt="${alt}" style="display:inline-block;border:0;vertical-align:middle;"></a>`;

  const social = `
    <table cellpadding="0" cellspacing="0" border="0" role="presentation">
      <tr>
        <td style="padding:0 4px 6px 0;">${icon("instagram.png", COMPANY.social.instagram, "Instagram")}</td>
        <td style="padding:0 8px 6px 0;">${icon("twitter.png", COMPANY.social.twitter, "Twitter")}</td>
        <td style="font-family:${FONT};font-size:13px;font-weight:bold;color:${COLORS.text};white-space:nowrap;padding:0 0 6px 0;">Akkaş Group</td>
      </tr>
      <tr>
        <td style="padding:0 4px 0 0;">${icon("facebook.png", COMPANY.social.facebook, "Facebook")}</td>
        <td style="padding:0 8px 0 0;">${icon("youtube.png", COMPANY.social.youtube, "YouTube")}</td>
        <td style="font-family:${FONT};font-size:13px;font-weight:bold;color:${COLORS.text};white-space:nowrap;">akkasgroup</td>
      </tr>
    </table>`;

  // Yerleşim standarttaki gibi: solda ad/unvan, onun sağında sosyal medya;
  // iletişim satırları ikisinin altından uzanır; logo en sağda.
  return `
<table cellpadding="0" cellspacing="0" border="0" role="presentation" width="${width}" style="width:${width}px;max-width:100%;border-collapse:collapse;font-family:${FONT};background:#ffffff;">
  <tr>
    <td style="vertical-align:top;padding:0 8px 0 0;">
      <table cellpadding="0" cellspacing="0" border="0" role="presentation" width="100%" style="border-collapse:collapse;">
        <tr>
          <td style="vertical-align:top;">
            <div style="font-family:${FONT};font-size:20px;font-weight:bold;color:${COLORS.name};line-height:26px;white-space:nowrap;">${name}</div>
            ${titles ? `<div style="font-family:${FONT};font-size:12px;color:${COLORS.muted};line-height:17px;padding-top:2px;">${titles}</div>` : ""}
          </td>
          <td style="vertical-align:top;text-align:left;padding-left:12px;">${social}</td>
        </tr>
        <tr>
          <td colspan="2" style="padding-top:20px;">
            <table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;">${contactRows}</table>
          </td>
        </tr>
      </table>
    </td>
    <td width="${logoWidth}" style="vertical-align:middle;width:${logoWidth}px;">
      <a href="${COMPANY.websiteUrl}"><img src="${img("logo.png")}" width="${logoWidth}" alt="Akkaş Group - 27. yıl" style="display:block;border:0;width:${logoWidth}px;height:auto;"></a>
    </td>
  </tr>
  <tr><td colspan="2" style="padding:10px 0 8px 0;"><div style="height:3px;line-height:3px;font-size:0;background:${COLORS.line};">&nbsp;</div></td></tr>
  <tr>
    <td colspan="2">
      <a href="${COMPANY.websiteUrl}"><img src="${img("markalar.png")}" width="${width}" alt="Aker Patent, Akkaş OSGB, AYA, Erkan Akkaş Danışmanlık, Akkaş STS, Akkaş Akademi, Akkaş KVK, Akkaş Teknoloji, Akkaş Karbon" style="display:block;border:0;width:${width}px;max-width:100%;height:auto;"></a>
    </td>
  </tr>
  <tr>
    <td colspan="2" style="padding-top:6px;">
      <img src="${img("slogan.png")}" width="${width}" alt="27 yıldır A'dan Z'ye Danışmanlık..." style="display:block;border:0;width:${width}px;max-width:100%;height:auto;">
    </td>
  </tr>
  <tr>
    <td colspan="2" style="font-family:${FONT};font-size:11px;font-style:italic;color:${COLORS.text};line-height:15px;padding-top:10px;">
      “Kişisel verilerinizin hukuka uygun olarak işlenmesine ve korunmasına özen gösteriyoruz.<br>
      Detaylı aydınlatma metnine <a href="${COMPANY.privacyNoticeUrl}" style="color:${COLORS.name};">buradan</a> ulaşabilirsiniz.”
    </td>
  </tr>
  <tr>
    <td colspan="2" style="font-family:${FONT};font-size:12px;padding-top:8px;">
      <a href="${COMPANY.websiteUrl}" style="color:${COLORS.name};">http://akkasgroup.com/</a>
    </td>
  </tr>${includeLegalText ? `
  <tr>
    <td colspan="2" style="font-family:${FONT};font-size:9px;color:#8A8A8A;line-height:12px;padding-top:12px;text-align:justify;">
      ${esc(LEGAL_TEXT)}
    </td>
  </tr>` : ""}
</table>`.trim();
}

/* ------------------------------------------------------------------ */
/* Tarayıcı yardımcıları (kopyala / indir)                             */
/* ------------------------------------------------------------------ */

/**
 * Görsellerin, mail okuyucuların açabileceği adresi.
 * .env'de NEXT_PUBLIC_SIGNATURE_ASSET_URL verilmezse Kokpit'in kendi
 * adresindeki /imza klasörü kullanılır (public/imza).
 */
export function signatureAssetBaseUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_SIGNATURE_ASSET_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (typeof window === "undefined") return "/imza";
  return `${window.location.origin}/imza`;
}

/** İmzayı tek başına açılabilen bir HTML sayfasına sarar (önizleme ve indirme için). */
export function signatureDocument(html: string): string {
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"></head><body style="margin:16px;background:#ffffff;">${html}</body></html>`;
}

/**
 * Biçimli kopyalama. navigator.clipboard yalnızca https'te çalışır;
 * Kokpit şu an http ile açıldığı için önce eski yöntemi kullanırız:
 * imzayı görünmez bir alana koyup seçer ve kopyalarız. Outlook'a
 * yapıştırınca biçim korunur.
 */
export async function copySignatureHtml(html: string): Promise<void> {
  const holder = document.createElement("div");
  holder.setAttribute("contenteditable", "true");
  holder.style.position = "fixed";
  holder.style.left = "-10000px";
  holder.style.top = "0";
  holder.style.background = "#ffffff";
  holder.innerHTML = html;
  document.body.appendChild(holder);

  const plain = holder.innerText;
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(holder);
  selection?.removeAllRanges();
  selection?.addRange(range);

  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    selection?.removeAllRanges();
    holder.remove();
  }
  if (ok) return;

  if (navigator.clipboard && "ClipboardItem" in window) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      }),
    ]);
    return;
  }
  throw new Error("Tarayıcı kopyalamaya izin vermedi.");
}

/** İmzayı "imza-tuba-bulan.htm" gibi bir dosya olarak indirir. */
export function downloadSignatureHtml(html: string, personName: string): void {
  const safe = personName
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u")
    .replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const blob = new Blob([signatureDocument(html)], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `imza-${safe || "kisi"}.htm`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** JPEG standardı: 700 piksel genişlik, KVKK uzun metni resmin dışında. */
export const SIGNATURE_JPEG_WIDTH = 700;
const JPEG_PADDING = 16;

/** JPEG için imza: kenar boşluğuyla birlikte tam 700 piksel, uzun metin yok. */
export function buildSignatureForJpeg(
  person: SignaturePerson,
  assetBaseUrl: string,
): string {
  return buildEmailSignature(person, {
    assetBaseUrl,
    width: SIGNATURE_JPEG_WIDTH - JPEG_PADDING * 2,
    includeLegalText: false,
  });
}

/**
 * İmzayı JPEG resmine çevirir ve "data:image/jpeg;base64,..." adresini döner
 * (<img src> olarak gösterilebilir, indirilebilir).
 * `html`, buildSignatureForJpeg ile üretilmiş olmalı.
 * Görseller Kokpit'le aynı adresten geldiği için resme sorunsuz çizilir.
 */
export async function renderSignatureJpeg(html: string): Promise<string> {
  const { toJpeg } = await import("html-to-image");

  // Resim çizilirken imzanın geçici kopyası ekranın çok dışında durur;
  // sayfa düzeni ne olursa olsun kullanıcıya hiç görünmez.
  const offscreen = document.createElement("div");
  offscreen.setAttribute("aria-hidden", "true");
  offscreen.style.position = "fixed";
  offscreen.style.left = "-100000px";
  offscreen.style.top = "0";
  offscreen.style.width = `${SIGNATURE_JPEG_WIDTH}px`;
  offscreen.style.pointerEvents = "none";

  // Resme çevrilen kutu: konum bilgisi yok, resim kendi içinde çizilir
  const holder = document.createElement("div");
  holder.style.width = `${SIGNATURE_JPEG_WIDTH}px`;
  holder.style.padding = `${JPEG_PADDING}px`;
  holder.style.boxSizing = "border-box";
  holder.style.background = "#ffffff";
  holder.innerHTML = html;
  offscreen.appendChild(holder);
  document.body.appendChild(offscreen);

  try {
    // Bütün görseller yüklenmeden resim çekilmesin
    await Promise.all(
      Array.from(holder.querySelectorAll("img")).map((im) =>
        im.complete && im.naturalWidth > 0
          ? Promise.resolve()
          : new Promise<void>((resolve, reject) => {
              im.onload = () => resolve();
              im.onerror = () => reject(new Error(`Görsel yüklenemedi: ${im.src}`));
            }),
      ),
    );

    return await toJpeg(holder, {
      quality: 1, // en yüksek kalite: küçük yazılarda JPEG lekesi azalır
      pixelRatio: 1,
      backgroundColor: "#ffffff",
      width: SIGNATURE_JPEG_WIDTH,
      height: holder.offsetHeight,
    });
  } finally {
    offscreen.remove();
  }
}

/** "Tuba Bulan" -> "TUBA-BULAN.jpg" */
export function signatureJpegFileName(personName: string): string {
  const safe = personName
    .trim()
    .toLocaleUpperCase("tr-TR")
    .replace(/İ/g, "I").replace(/Ğ/g, "G").replace(/Ü/g, "U")
    .replace(/Ş/g, "S").replace(/Ö/g, "O").replace(/Ç/g, "C")
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${safe || "IMZA"}.jpg`;
}

/** Hazır bir resim adresini (data: ya da normal) dosya olarak indirir. */
export function downloadDataUrl(dataUrl: string, fileName: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** İmzayı "TUBA-BULAN.jpg" gibi bir JPEG olarak indirir. */
export async function downloadSignatureJpeg(html: string, personName: string): Promise<void> {
  downloadDataUrl(await renderSignatureJpeg(html), signatureJpegFileName(personName));
}

/** JPEG'in altına yazı olarak eklenen KVKK / gizlilik metni. */
export const SIGNATURE_LEGAL_TEXT = LEGAL_TEXT;

/** Düz metin kopyalama (http'de de çalışır). */
export async function copyPlainText(text: string): Promise<void> {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-10000px";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    area.remove();
  }
  if (ok) return;
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  throw new Error("Tarayıcı kopyalamaya izin vermedi.");
}
