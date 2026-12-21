/**
 * İSG takviminde görünen kısa firma adı. Uzman kendi kısa adını yazmadıysa
 * resmi unvandan türetilir: şirket türü ve faaliyet ekleri atılır.
 *   "ASK FİNANSAL DAN. HİZM. A.Ş."                    → "ASK FİNANSAL"
 *   "2 D KİMYA SANAYİ VE TİCARET LİMİTED ŞİRKETİ"     → "2 D KİMYA"
 *   "3D KURUMSAL TEDARİK HİZMETLERİ MÜŞAVİRLİK LTD."  → "3D KURUMSAL TEDARİK"
 */

/** Bu kelimelerden ilki görülünce ad orada kesilir (noktasız, büyük harf) */
const CUT_WORDS = new Set([
  "SANAYİ", "SANAYİİ", "SAN", "TİCARET", "TİC", "LİMİTED", "LTD", "ŞİRKETİ", "ŞTİ",
  "ANONİM", "AŞ", "DAN", "DANIŞMANLIK", "HİZM", "HİZMETLERİ", "MÜŞAVİRLİK",
  "İTHALAT", "İHRACAT", "İTH", "İHR", "PAZARLAMA", "PAZ", "SAN.VE", "TİC.LTD",
]);

/** Ardında anlam taşımayan bağlaçlar sondan atılır */
const TRAILING = new Set(["VE", "-", "&", ","]);

/** Karşılaştırma için: büyük harf, noktasız. "San.Tic.Ltd.Şti." gibi bitişik yazımda ilk parça */
function word(token: string): string {
  const first = token.split(".").find(Boolean) ?? token;
  return first.toLocaleUpperCase("tr-TR").replace(/[,;:()]/g, "");
}

/** Kısa ad en fazla bu kadar kelime olur (uzun unvanlar takvimde sığsın) */
const MAX_WORDS = 4;

export function autoShortName(name: string): string {
  const tokens = name.trim().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return tokens.join(" ");

  let end = tokens.length;
  for (let index = 1; index < tokens.length; index += 1) {
    // " - " sonrası genelde kişi adı ya da şube: "2A KONSEPT - ALP AKTUĞ" → "2A KONSEPT"
    const dash = index >= 2 && /^[-–]$/.test(tokens[index]);
    if (dash || CUT_WORDS.has(word(tokens[index])) || /^A\.?Ş\.?$/i.test(tokens[index])) {
      end = index;
      break;
    }
  }
  let short = tokens.slice(0, Math.min(end, MAX_WORDS));
  while (short.length > 1 && TRAILING.has(word(short[short.length - 1]))) short = short.slice(0, -1);

  // Çok kısa kalırsa (tek harf, "2A" gibi) ilk iki kelime
  const text = short.join(" ");
  return text.replace(/\s/g, "").length < 4 ? tokens.slice(0, 2).join(" ") : text;
}

/** Takvimde, listede ve çıktılarda görünen ad */
export function displayFirmName(firm: { name: string; shortName?: string | null }): string {
  return firm.shortName?.trim() || autoShortName(firm.name);
}
