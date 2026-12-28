import { Document, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

import { formatAmount, MONTH_NAMES, type GarnishmentNotice } from "@/lib/payroll";

import { freshFont, saveBlob, slug } from "./payroll-pdf";
import { formatSgkWorkplaceNo } from "./workplace-panel";

// ---------------------------------------------------------------
// İcra müdürlüğüne aylık kesinti bildirim yazısı: dosya başına bir sayfa.
// Resmî bir şablonu yoktur; işverenin antetli, tarihli, dosya numaralı ve
// imzalı yazısıdır (UYAP'tan ya da elden gönderilir). Siyah-beyaz, A4 dikey.
// ---------------------------------------------------------------

const C = { ink: "#111111", line: "#444444", shade: "#ececec", muted: "#555555" };

const s = StyleSheet.create({
  page: { paddingTop: 42, paddingBottom: 48, paddingHorizontal: 56, fontSize: 10.5, color: C.ink, lineHeight: 1.45 },
  letterhead: { borderBottomWidth: 1, borderColor: C.line, paddingBottom: 8, marginBottom: 14 },
  company: { fontSize: 12.5, fontWeight: 700 },
  small: { fontSize: 8.5, color: C.muted },
  dateRow: { flexDirection: "row", justifyContent: "flex-end", marginBottom: 18 },
  to: { textAlign: "center", fontWeight: 700, fontSize: 11.5, marginBottom: 2 },
  kvBlock: { marginTop: 16, marginBottom: 12 },
  kv: { flexDirection: "row", marginBottom: 2 },
  kvLabel: { width: 92, fontWeight: 700 },
  kvValue: { flex: 1 },
  body: { textAlign: "justify", marginBottom: 12 },
  table: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: C.line, marginBottom: 14 },
  row: { flexDirection: "row" },
  cell: { flex: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: C.line, paddingVertical: 4, paddingHorizontal: 5, fontSize: 9 },
  head: { backgroundColor: C.shade, fontWeight: 700 },
  right: { textAlign: "right" },
  sign: { marginTop: 26, alignSelf: "flex-end", width: 220, textAlign: "center" },
  signLine: { marginTop: 34, borderTopWidth: 1, borderColor: C.line, paddingTop: 3, fontSize: 9, color: C.muted },
  footer: { position: "absolute", bottom: 24, left: 56, right: 56, fontSize: 7.5, color: C.muted, textAlign: "center" },
});

const tl = (value: string | null | undefined) => (value == null ? "—" : `${formatAmount(value)} TL`);
const trDate = (iso: string | null | undefined) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("tr-TR") : "");
/** Türkçe büyük harf: "İstanbul 5. İcra Müdürlüğü" → "İSTANBUL 5. İCRA MÜDÜRLÜĞÜ" */
const upper = (text: string) => text.toLocaleUpperCase("tr-TR");

/** Kesinti kuralı: sabit tutar tam kesildiyse "aylık sabit tutar", değilse oran sınırı */
function ruleText(n: GarnishmentNotice) {
  if (n.monthlyAmount && Number(n.amount) >= Number(n.monthlyAmount)) return "aylık sabit tutar olarak";
  if (n.monthlyAmount) return `net ücretin ${n.ratio} sınırı gözetilerek`;
  return `net ücretin ${n.ratio} oranında`;
}

function addressee(n: GarnishmentNotice) {
  if (n.office) return `${upper(n.office)}'NE`;
  if (n.creditor) return `SAYIN ${upper(n.creditor)}`;
  return "İLGİLİ İCRA MÜDÜRLÜĞÜ'NE";
}

function NoticePage({ n, year, month, today, font }: { n: GarnishmentNotice; year: number; month: number; today: string; font: string }) {
  const period = `${MONTH_NAMES[month - 1]} ${year}`;
  const nafaka = n.type === "NAFAKA";
  const kind = nafaka ? "nafaka" : "maaş haczi";
  const sent = n.paymentDate
    ? `${trDate(n.paymentDate)} tarihinde ${n.iban ? `dosya hesabına (IBAN: ${n.iban})` : "dosya hesabına"} gönderilmiştir`
    : `maaş ödeme günü ${n.iban ? `dosya hesabına (IBAN: ${n.iban})` : "dosya hesabına"} gönderilecektir`;
  const employer = n.employer;
  const ids = [
    employer.taxOffice || employer.taxNumber ? `Vergi Dairesi / No: ${[employer.taxOffice, employer.taxNumber].filter(Boolean).join(" / ")}` : null,
    employer.sgkWorkplaceNo ? `SGK İşyeri Sicil No: ${formatSgkWorkplaceNo(employer.sgkWorkplaceNo)}` : null,
  ].filter(Boolean);

  return (
    <Page size="A4" style={[s.page, { fontFamily: font }]}>
      <View style={s.letterhead}>
        <Text style={s.company}>{employer.tradeName ?? "Firma unvanı girilmemiş"}</Text>
        {employer.address && <Text style={s.small}>{employer.address}</Text>}
        {ids.length > 0 && <Text style={s.small}>{ids.join("   ·   ")}</Text>}
      </View>

      <View style={s.dateRow}>
        <Text>Tarih: {today}</Text>
      </View>

      <Text style={s.to}>T.C.</Text>
      <Text style={s.to}>{addressee(n)}</Text>

      <View style={s.kvBlock}>
        <View style={s.kv}>
          <Text style={s.kvLabel}>Dosya No</Text>
          <Text style={s.kvValue}>: {n.fileNo}</Text>
        </View>
        <View style={s.kv}>
          <Text style={s.kvLabel}>Borçlu</Text>
          <Text style={s.kvValue}>
            : {n.debtor}
            {n.tcNo ? ` (T.C. Kimlik No: ${n.tcNo})` : ""}
          </Text>
        </View>
        {!nafaka && n.creditor && (
          <View style={s.kv}>
            <Text style={s.kvLabel}>Alacaklı</Text>
            <Text style={s.kvValue}>: {n.creditor}</Text>
          </View>
        )}
        <View style={s.kv}>
          <Text style={s.kvLabel}>Konu</Text>
          <Text style={s.kvValue}>: {period} ayı {kind} kesintisi hk.</Text>
        </View>
      </View>

      <Text style={s.body}>
        {n.office ? "Müdürlüğünüzün yukarıda numarası yazılı dosyası ile" : "Yukarıda numarası yazılı dosya kapsamında"} şirketimiz çalışanı borçlu {n.debtor}
        {n.jobTitle ? ` (${n.jobTitle})` : ""} hakkında gönderilen {nafaka ? "nafaka" : "maaş haczi"} müzekkeresi gereğince,
        borçlunun {period} ayı ücretinden {ruleText(n)}{" "}
        {tl(n.amount)} kesinti yapılmış ve {sent}.
      </Text>

      <View style={s.table}>
        <View style={[s.row, s.head]}>
          <Text style={s.cell}>Dönem</Text>
          <Text style={[s.cell, s.right]}>Net ücret</Text>
          <Text style={[s.cell, s.right]}>Bu ay kesilen</Text>
          <Text style={[s.cell, s.right]}>Toplam ödenen</Text>
          <Text style={[s.cell, s.right]}>Kalan borç</Text>
        </View>
        <View style={s.row}>
          <Text style={s.cell}>{period}</Text>
          <Text style={[s.cell, s.right]}>{tl(n.netPay)}</Text>
          <Text style={[s.cell, s.right]}>{tl(n.amount)}</Text>
          <Text style={[s.cell, s.right]}>{tl(n.paidToDate)}</Text>
          <Text style={[s.cell, s.right]}>{tl(n.remaining)}</Text>
        </View>
      </View>

      <Text style={s.body}>
        Kesintilere, borç kapanıncaya ya da {n.office ? "Müdürlüğünüzce" : "icra müdürlüğünce"} aksi bildirilinceye kadar her ay devam
        edilecektir. Bilgilerinize arz ederiz.
      </Text>

      <View style={s.sign}>
        <Text>Saygılarımızla,</Text>
        <Text style={{ fontWeight: 700 }}>{employer.tradeName ?? ""}</Text>
        <Text style={s.signLine}>Yetkili imza / kaşe</Text>
      </View>

      <Text style={s.footer} fixed>
        Toplam ödenen: dosyada önceden ödenen tutar ile {period} dahil maaştan yapılan kesintilerin toplamıdır.
      </Text>
    </Page>
  );
}

type NoticeData = { year: number; month: number; notices: GarnishmentNotice[] };

/** Bildirim yazıları belgesi: dosya başına bir sayfa */
export function noticesDocument(data: NoticeData, font: string) {
  const today = new Date().toLocaleDateString("tr-TR");
  const title = `İcra kesinti bildirimi · ${MONTH_NAMES[data.month - 1]} ${data.year}`;
  return (
    <Document title={title}>
      {data.notices.map((n) => (
        <NoticePage key={n.id} n={n} year={data.year} month={data.month} today={today} font={font} />
      ))}
    </Document>
  );
}

/** Seçilen kesintiler için bildirim yazıları: tek PDF */
export async function downloadGarnishmentNoticesPdf(data: NoticeData) {
  if (data.notices.length === 0) return;
  const blob = await pdf(noticesDocument(data, freshFont())).toBlob();
  const period = `${data.year}-${String(data.month).padStart(2, "0")}`;
  const first = data.notices[0];
  saveBlob(
    blob,
    data.notices.length === 1
      ? `icra-kesinti-bildirimi-${period}-${slug(first.fileNo)}-${slug(first.debtor)}.pdf`
      : `icra-kesinti-bildirimleri-${period}-${data.notices.length}-dosya.pdf`,
  );
}
