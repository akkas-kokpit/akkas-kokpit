/**
 * SGK Vizite web servisi (ViziteGonder) istemcisi.
 *
 * Kaynak: SGK "Vizite Web Servis Kılavuzu" (2021/023 duyurusu eki).
 * - Adres: https://uyg.sgk.gov.tr/Ws_Vizite/services/ViziteGonder (SOAP)
 * - wsLogin(kullanıcı kodu, işyeri kodu, web servis şifresi) → 30 dakikalık wsToken
 * - Diğer metotlar: kullanıcı kodu + işyeri kodu + wsToken + metoda özel alanlar
 * - Web servisle bağlananlardan SMS doğrulaması istenmez.
 *
 * SOAP biçimi SGK'nın WSDL'ine göre (ViziteGonder.wsdl, 22.12.2026'da okundu):
 * document/literal, targetNamespace http://service.com, elementFormDefault "unqualified"
 * (yöntem öğesi ad alanlı, parametreler ad alanısız), SOAPAction = yöntem adı,
 * parametre sırası WSDL'deki sequence sırası. Liste yanıtları ...BeanArray içinde
 * büyük harfle başlayan ...Bean öğeleri (RaporAramaTarihleBean, RaporBean, IsverenIletisimBilgiBean).
 * Bu dosya veritabanına dokunmaz; şifre yalnız wsLogin çağrısında kullanılır.
 */

export const VIZITE_URL = process.env.SGK_VIZITE_URL ?? "https://uyg.sgk.gov.tr/Ws_Vizite/services/ViziteGonder";

/** SOAP zarfı: WSDL'deki targetNamespace ve parametre adları */
const SOAP = {
  namespace: "http://service.com",
  params: {
    kullaniciAdi: "kullaniciAdi",
    isyeriKodu: "isyeriKodu",
    wsSifre: "isyeriSifresi",
    wsToken: "wsToken",
    tarih: "tarih",
    tarih1: "tarih1",
    tarih2: "tarih2",
    tcKimlikNo: "tckNo",
    vaka: "vaka",
    medulaRaporId: "medulaRaporId",
    nitelikDurumu: "nitelikDurumu",
    ePosta: "eposta",
    cepTelefonu: "cepTel",
  },
} as const;

/** WSDL'deki parametre sırası (sequence): ortak alanlardan sonra */
const ORDER: Record<string, Param[]> = {
  wsLogin: ["kullaniciAdi", "isyeriKodu", "wsSifre"],
  raporAramaTarihile: ["kullaniciAdi", "isyeriKodu", "wsToken", "tarih"],
  raporAramaKimlikNo: ["kullaniciAdi", "isyeriKodu", "wsToken", "tcKimlikNo"],
  raporOnay: ["kullaniciAdi", "isyeriKodu", "wsToken", "tcKimlikNo", "vaka", "medulaRaporId", "nitelikDurumu", "tarih"],
  raporOkunduKapat: ["kullaniciAdi", "isyeriKodu", "wsToken", "medulaRaporId"],
  isverenIletisimBilgileriGoruntu: ["kullaniciAdi", "isyeriKodu", "wsToken"],
  isverenIletisimBilgileri: ["kullaniciAdi", "isyeriKodu", "wsToken", "cepTelefonu", "ePosta"],
};

type Param = keyof typeof SOAP.params;

/** Vizite vaka kodları (kılavuz): 1 iş kazası, 2 meslek hastalığı, 3 hastalık, 4 analık */
export const VAKA_KODU = { IS_KAZASI: 1, MESLEK_HASTALIGI: 2, HASTALIK: 3, ANALIK: 4 } as const;
export type ViziteCase = keyof typeof VAKA_KODU;
export function caseFromVaka(code: string | number | null | undefined): ViziteCase {
  const n = Number(code);
  return (Object.keys(VAKA_KODU) as ViziteCase[]).find((key) => VAKA_KODU[key] === n) ?? "HASTALIK";
}

export class ViziteError extends Error {
  constructor(
    message: string,
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

const xmlEscape = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const xmlUnescape = (value: string) =>
  value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");

export function envelope(method: string, params: Partial<Record<Param, string | number>>) {
  const order = ORDER[method];
  if (!order) throw new ViziteError(`Bilinmeyen Vizite yöntemi: ${method}`);
  // Parametreler ad alanısız (elementFormDefault="unqualified") ve WSDL sırasıyla
  const body = order
    .filter((key) => params[key] !== undefined && params[key] !== null)
    .map((key) => `<${SOAP.params[key]}>${xmlEscape(String(params[key]))}</${SOAP.params[key]}>`)
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ns="${SOAP.namespace}">` +
    `<soapenv:Header/><soapenv:Body><ns:${method}>${body}</ns:${method}></soapenv:Body></soapenv:Envelope>`
  );
}

const LEAF = /<(?:[\w.-]+:)?([\w.-]+)(?:\s[^>]*)?>([^<]*)<\/(?:[\w.-]+:)?\1>/g;
/** Liste öğeleri: büyük harfle başlayan ...Bean (kapsayıcı ...BeanArray / küçük harfli ...Bean değil) */
const BEAN = /<(?:[\w.-]+:)?([A-Z]\w*Bean)(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?\1>/g;

function leaves(xml: string) {
  const record: Record<string, string> = {};
  // Alan adları büyük harfe çevrilir (sonucKod → SONUCKOD, eposta → EPOSTA); boş (nil) alanlar gelmez
  for (const match of xml.matchAll(LEAF)) record[match[1].toUpperCase()] = xmlUnescape(match[2].trim());
  return record;
}

/**
 * Yanıtı ayrıştırır: ilk kayıt üst alanlar (sonucKod, sonucAciklama, wsToken),
 * sonrakiler liste öğeleri (her ...Bean bir kayıt).
 */
export function parseRecords(xml: string): Record<string, string>[] {
  const fault = /<(?:\w+:)?faultstring[^>]*>([\s\S]*?)<\/(?:\w+:)?faultstring>/i.exec(xml);
  if (fault) throw new ViziteError(`SGK hata döndürdü: ${xmlUnescape(fault[1].trim())}`);
  const items = [...xml.matchAll(BEAN)].map((match) => leaves(match[2]));
  return [leaves(xml.replace(BEAN, "")), ...items];
}

/** Kılavuz: sonucKod 0 başarılı; 106 geçersiz ya da süresi dolmuş token */
export function checkResult(records: Record<string, string>[]) {
  const head = records[0] ?? {};
  const code = head.SONUCKOD ?? null;
  const text = head.SONUCACIKLAMA ?? "";
  if (code !== null && code !== "0") {
    throw new ViziteError(code === "106" ? "SGK oturumunun süresi doldu. Yeniden bağlanın." : `SGK: ${text || "işlem yapılamadı"} (kod ${code})`, code);
  }
  return { code, text };
}

export async function call(method: string, params: Partial<Record<Param, string | number>>, timeoutMs = 30_000) {
  let response: Response;
  try {
    response = await fetch(VIZITE_URL, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: method },
      body: envelope(method, params),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new ViziteError(`SGK Vizite servisine ulaşılamadı: ${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await response.text();
  if (!response.ok && !/faultstring/i.test(text)) {
    throw new ViziteError(`SGK Vizite servisi yanıt vermedi (HTTP ${response.status}).`);
  }
  return parseRecords(text);
}

/** "2026-12-22" → "22.12.2026" (servisin tarih biçimi) */
export const sgkDate = (iso: string) => iso.split("-").reverse().join(".");
/** "22.12.2026" ya da "2026-12-22T..." → "2026-12-22"; tanınmazsa null */
export function isoFromSgk(value: string | undefined | null): string | null {
  if (!value) return null;
  const dotted = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(value);
  if (dotted) return `${dotted[3]}-${dotted[2]}-${dotted[1]}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
}
