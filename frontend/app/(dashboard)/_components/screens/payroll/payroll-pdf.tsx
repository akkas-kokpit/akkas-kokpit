import { Document, Font, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

import { formatAmount, MONTH_NAMES, PAYMENT_METHOD_LABELS, personName, type SlipDetail } from "@/lib/payroll";

import { lines, type Line } from "./slip-print";

// ---------------------------------------------------------------
// Bordro PDF'leri: ücret pusulaları (kişi başına bir sayfa) ve aylık
// bordro listesi (yatay, toplamlı). Font: Türkçe karakterler için
// Noto Sans (frontend/public/fonts).
// ---------------------------------------------------------------

/**
 * Her PDF kendi font adıyla çizilir: react-pdf aynı fontu iki belgede
 * paylaşınca ikinci belgede bazı harfleri yutuyor (ör. bordro listesinden
 * sonra indirilen pusulada "Burak" → "urak").
 */
let fontCounter = 0;
function freshFont() {
  const family = `PayrollNoto${++fontCounter}`;
  Font.register({
    family,
    fonts: [
      { src: "/fonts/NotoSans-Regular.ttf" },
      { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
    ],
  });
  return family;
}
// Kelimeleri bölmesin: varsayılan heceleme Türkçe adlarda harf yutabiliyor (ör. "Burak" → "urak")
Font.registerHyphenationCallback((word) => [word]);

const C = {
  navy: "#0b3f4c",
  navySoft: "#e6f2f5",
  zebra: "#f5f9fa",
  line: "#d3dee2",
  text: "#1a2b30",
  muted: "#5b6b70",
};

const s = StyleSheet.create({
  page: { paddingTop: 28, paddingBottom: 40, paddingHorizontal: 32, fontSize: 8.5, color: C.text },
  band: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", backgroundColor: C.navy, color: "#fff", paddingVertical: 10, paddingHorizontal: 12, borderRadius: 4 },
  bandTitle: { fontSize: 14, fontWeight: 700 },
  bandSub: { fontSize: 9, color: "#cfe8ee" },
  infoGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 10, borderWidth: 1, borderColor: C.line, borderRadius: 4 },
  infoCell: { width: "25%", paddingVertical: 5, paddingHorizontal: 8, borderRightWidth: 1, borderBottomWidth: 1, borderColor: C.line },
  infoLabel: { fontSize: 7, color: C.muted },
  infoValue: { fontSize: 9, fontWeight: 700, marginTop: 1 },
  cols: { flexDirection: "row", gap: 14, marginTop: 12 },
  col: { flex: 1 },
  h2: { fontSize: 8, fontWeight: 700, color: C.navy, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 4, marginTop: 10 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, borderBottomWidth: 0.5, borderColor: C.line },
  rowStrong: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, borderBottomWidth: 1.2, borderColor: C.navy, fontWeight: 700 },
  num: { textAlign: "right" },
  payBox: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 14, padding: 12, backgroundColor: C.navySoft, borderRadius: 4 },
  payLabel: { fontSize: 10, fontWeight: 700, color: C.navy },
  payValue: { fontSize: 16, fontWeight: 700, color: C.navy },
  small: { fontSize: 7, color: C.muted },
  signs: { flexDirection: "row", justifyContent: "space-between", marginTop: 40 },
  sign: { width: "40%", borderTopWidth: 1, borderColor: C.text, paddingTop: 4, textAlign: "center" },
  footer: { position: "absolute", bottom: 16, left: 32, right: 32, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: C.muted },
});

const tl = (value: string | number) => formatAmount(typeof value === "number" ? value.toFixed(2) : value);
const hours = (minutes: number) => (minutes ? `${(minutes / 60).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} sa` : "0");

function Rows({ items }: { items: Line[] }) {
  return (
    <View>
      {items.map((line, index) => (
        <View key={`${line.label}-${index}`} style={line.strong ? s.rowStrong : s.row}>
          <Text>{line.label}</Text>
          <Text style={s.num}>
            {line.minus ? "−" : ""}
            {tl(line.value)}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.infoCell}>
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={s.infoValue}>{value || "—"}</Text>
    </View>
  );
}

function PayslipPage({ detail, printedAt, font }: { detail: SlipDetail; printedAt: string; font: string }) {
  const { slip, period, timesheet: t } = detail;
  const { earnings, deductions, netAdditions } = lines(detail);
  const p = slip.person;
  const totalDeductions = deductions.reduce((total, line) => total + Number(line.value), 0);
  return (
    <Page size="A4" style={[s.page, { fontFamily: font }]}>
      <View style={s.band}>
        <View>
          <Text style={s.bandTitle}>Ücret Pusulası</Text>
          <Text style={s.bandSub}>{p.company ?? ""}</Text>
        </View>
        <Text style={s.bandTitle}>
          {MONTH_NAMES[period.month - 1]} {period.year}
        </Text>
      </View>

      <View style={s.infoGrid}>
        <Info label="Adı Soyadı" value={personName(p)} />
        <Info label="Sicil No" value={p.sicilNo} />
        <Info label="Şube" value={p.branch ?? "MERKEZ"} />
        <Info label="Görevi" value={p.jobTitle ?? ""} />
        <Info label="Ödeme yöntemi" value={PAYMENT_METHOD_LABELS[slip.paymentMethod]} />
        <Info label="Aylık ücret" value={tl(slip.monthlyGross)} />
        <Info label="Prim günü (SGK)" value={String(slip.premiumDays)} />
        <Info label="Çalışılan gün" value={t ? String(t.workedDays) : ""} />
        <Info label="Yıllık izin / rapor" value={t ? `${t.annualLeaveDays} / ${t.sickDays} gün` : ""} />
        <Info label="Devamsızlık / ücretsiz izin" value={t ? `${t.absentDays} / ${t.unpaidLeaveDays} gün` : ""} />
        <Info label="Fazla mesai" value={t ? hours(t.overtimeMinutes + t.overtime2Minutes) : ""} />
        <Info label="Hafta sonu / resmi tatil" value={t ? `${hours(t.weekendWorkMinutes)} / ${t.holidayWorkDays} gün` : ""} />
      </View>

      <View style={s.cols}>
        <View style={s.col}>
          <Text style={s.h2}>Kazançlar</Text>
          <Rows items={earnings} />
        </View>
        <View style={s.col}>
          <Text style={s.h2}>Kesintiler</Text>
          <Rows items={[...deductions, { label: "Kesintiler toplamı", value: totalDeductions.toFixed(2), strong: true }]} />
        </View>
      </View>

      <View style={s.cols}>
        <View style={s.col}>
          <Text style={s.h2}>Matrahlar ve istisnalar</Text>
          <Rows
            items={[
              { label: "SGK matrahı", value: slip.sgkBase },
              { label: "Gelir vergisi matrahı", value: slip.incomeTaxBase },
              { label: "Kümülatif GV matrahı", value: slip.cumulativeTaxBaseAfter },
              { label: "Asgari ücret GV istisnası", value: slip.minimumWageIncomeTaxExemption },
              { label: "Asgari ücret DV istisnası", value: slip.minimumWageStampExemption },
            ]}
          />
        </View>
        <View style={s.col}>
          <Text style={s.h2}>Net</Text>
          <Rows
            items={[
              { label: "Net ücret", value: slip.netPay },
              ...netAdditions,
              ...(Number(slip.netDeductions) ? [{ label: "Netten kesintiler", value: slip.netDeductions, minus: true }] : []),
              { label: "Ödenecek", value: slip.payable, strong: true },
            ]}
          />
        </View>
      </View>

      <View style={s.payBox}>
        <Text style={s.payLabel}>Ele geçen (ödenecek) tutar</Text>
        <Text style={s.payValue}>{tl(slip.payable)} TL</Text>
      </View>

      <Text style={[s.small, { marginTop: 8 }]}>
        İşveren payları: SGK {tl(slip.employerSgk)} · İşsizlik {tl(slip.employerUnemployment)} · Hazine indirimi {tl(slip.treasuryDiscount)} · İşveren maliyeti {tl(slip.employerCost)}
      </Text>

      <View style={s.signs}>
        <Text style={s.sign}>İşveren / Yetkili</Text>
        <Text style={s.sign}>Çalışan: {personName(p)}</Text>
      </View>

      <View style={s.footer} fixed>
        <Text>Akkaş Kokpit · Ücret pusulası</Text>
        <Text>{printedAt}</Text>
      </View>
    </Page>
  );
}

const REGISTER_COLUMNS: { label: string; width: number; value: (d: SlipDetail) => string; total?: (ds: SlipDetail[]) => string }[] = [
  { label: "Sicil", width: 46, value: (d) => d.slip.person.sicilNo },
  { label: "Adı Soyadı", width: 92, value: (d) => personName(d.slip.person) },
  { label: "Gün", width: 24, value: (d) => String(d.slip.premiumDays) },
  ...(
    [
      ["Brüt", "grossEarnings"],
      ["SGK Matrahı", "sgkBase"],
      ["SGK İşçi", "employeeSgk"],
      ["İşsizlik İşçi", "employeeUnemployment"],
      ["GV Matrahı", "incomeTaxBase"],
      ["Gelir V.", "incomeTaxPayable"],
      ["Damga V.", "stampTaxPayable"],
      ["Net", "netPay"],
      ["Kesinti", "netDeductions"],
      ["Ödenecek", "payable"],
      ["SGK İşv.", "employerSgk"],
      ["İşsizlik İşv.", "employerUnemployment"],
      ["Hazine İnd.", "treasuryDiscount"],
      ["Maliyet", "employerCost"],
    ] as const
  ).map(([label, key]) => ({
    label,
    width: 45,
    value: (d: SlipDetail) => tl(d.slip[key]),
    total: (ds: SlipDetail[]) => tl(ds.reduce((total, d) => total + Number(d.slip[key]), 0)),
  })),
];

const r = StyleSheet.create({
  page: { paddingTop: 24, paddingBottom: 34, paddingHorizontal: 20, fontSize: 6.8, color: C.text },
  head: { flexDirection: "row", backgroundColor: C.navy, color: "#fff", fontWeight: 700 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: C.line },
  zebra: { backgroundColor: C.zebra },
  total: { flexDirection: "row", backgroundColor: C.navySoft, fontWeight: 700, borderTopWidth: 1, borderColor: C.navy },
  cell: { paddingVertical: 3.5, paddingHorizontal: 3 },
});

function RegisterDocument({ details, title, printedAt, font }: { details: SlipDetail[]; title: string; printedAt: string; font: string }) {
  const cell = (width: number, index: number) => [r.cell, { width, textAlign: (index < 2 ? "left" : "right") as "left" | "right" }];
  return (
    <Document title={title}>
      <Page size="A4" orientation="landscape" style={[r.page, { fontFamily: font }]}>
        <View style={[s.band, { marginBottom: 8 }]} fixed>
          <Text style={s.bandTitle}>{title}</Text>
          <Text style={s.bandSub}>{details.length} kişi</Text>
        </View>
        <View style={r.head} fixed>
          {REGISTER_COLUMNS.map((col, index) => (
            <Text key={col.label} style={cell(col.width, index)}>
              {col.label}
            </Text>
          ))}
        </View>
        {details.map((d, rowIndex) => (
          <View key={d.slip.id} style={[r.row, rowIndex % 2 ? r.zebra : {}]} wrap={false}>
            {REGISTER_COLUMNS.map((col, index) => (
              <Text key={col.label} style={cell(col.width, index)}>
                {col.value(d)}
              </Text>
            ))}
          </View>
        ))}
        <View style={r.total} wrap={false}>
          {REGISTER_COLUMNS.map((col, index) => (
            <Text key={col.label} style={cell(col.width, index)}>
              {index === 0 ? "Toplam" : index === 2 ? String(details.reduce((t, d) => t + d.slip.premiumDays, 0)) : (col.total?.(details) ?? "")}
            </Text>
          ))}
        </View>
        <View style={s.footer} fixed>
          <Text>Akkaş Kokpit · {title}</Text>
          <Text render={({ pageNumber, totalPages }) => `${printedAt} · Sayfa ${pageNumber}/${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stamp = () => new Date().toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });
const periodSlug = (d: SlipDetail) => `${d.period.year}-${String(d.period.month).padStart(2, "0")}`;
const slug = (text: string) =>
  text
    .toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Ücret pusulaları: kişi başına bir sayfa, tek PDF */
export async function downloadPayslipsPdf(details: SlipDetail[]) {
  if (details.length === 0) return;
  const printedAt = stamp();
  const first = details[0];
  const font = freshFont();
  const doc = (
    <Document title={`Ücret pusulası · ${MONTH_NAMES[first.period.month - 1]} ${first.period.year}`}>
      {details.map((detail) => (
        <PayslipPage key={detail.slip.id} detail={detail} printedAt={printedAt} font={font} />
      ))}
    </Document>
  );
  const blob = await pdf(doc).toBlob();
  const name =
    details.length === 1
      ? `ucret-pusulasi-${periodSlug(first)}-${slug(personName(first.slip.person))}.pdf`
      : `ucret-pusulalari-${periodSlug(first)}-${details.length}-kisi.pdf`;
  saveBlob(blob, name);
}

/** Aylık bordro listesi (icmal): yatay, kişi başına bir satır ve toplam */
export async function downloadPayrollRegisterPdf(details: SlipDetail[]) {
  if (details.length === 0) return;
  const first = details[0];
  const sorted = [...details].sort((a, b) => a.slip.person.sicilNo.localeCompare(b.slip.person.sicilNo));
  const title = `Aylık Bordro Listesi · ${MONTH_NAMES[first.period.month - 1]} ${first.period.year}`;
  const blob = await pdf(<RegisterDocument details={sorted} title={title} printedAt={stamp()} font={freshFont()} />).toBlob();
  saveBlob(blob, `bordro-listesi-${periodSlug(first)}.pdf`);
}
