import { Document, Font, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

import { formatAmount, MONTH_NAMES, PAYMENT_METHOD_LABELS, personName, type SlipDetail } from "@/lib/payroll";

import { lines, type Line } from "./slip-print";
import { formatSgkWorkplaceNo } from "./workplace-panel";

// ---------------------------------------------------------------
// Bordro PDF'leri: ücret hesap pusulaları (kişi başına bir sayfa) ve aylık
// ücret bordrosu (yatay, imzalı, toplamlı), klasik bordro düzeninde. Font: Türkçe karakterler için
// Noto Sans (frontend/public/fonts).
// ---------------------------------------------------------------

/**
 * Her PDF kendi font adıyla çizilir: react-pdf aynı fontu iki belgede
 * paylaşınca ikinci belgede bazı harfleri yutuyor (ör. bordro listesinden
 * sonra indirilen pusulada "Burak" → "urak").
 */
let fontCounter = 0;
export function freshFont() {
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

// Klasik bordro görünümü: siyah-beyaz, çerçeveli tablolar (fotokopide de okunur)
const C = {
  ink: "#111111",
  line: "#444444",
  soft: "#bbbbbb",
  shade: "#ececec",
  muted: "#555555",
};

const s = StyleSheet.create({
  page: { paddingTop: 26, paddingBottom: 38, paddingHorizontal: 30, fontSize: 8.2, color: C.ink },
  top: { flexDirection: "row", borderWidth: 1, borderColor: C.line },
  employer: { flex: 1, padding: 7, borderRightWidth: 1, borderColor: C.line },
  employerName: { fontSize: 10, fontWeight: 700, marginBottom: 3 },
  kv: { flexDirection: "row", marginTop: 1.5 },
  kvLabel: { width: 112, color: C.muted },
  kvValue: { flex: 1 },
  titleBox: { width: 190, padding: 7, justifyContent: "center" },
  title: { fontSize: 13, fontWeight: 700, textAlign: "center", letterSpacing: 0.5 },
  titleSub: { textAlign: "center", marginTop: 3 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 8, borderTopWidth: 1, borderLeftWidth: 1, borderColor: C.line },
  gridCell: { width: "25%", flexDirection: "row", borderRightWidth: 1, borderBottomWidth: 1, borderColor: C.line },
  gridLabel: { width: "48%", paddingVertical: 3.5, paddingHorizontal: 4, backgroundColor: C.shade, fontSize: 7.2 },
  gridValue: { width: "52%", paddingVertical: 3.5, paddingHorizontal: 4, fontWeight: 700 },
  cols: { flexDirection: "row", gap: 8, marginTop: 8 },
  col: { flex: 1, borderWidth: 1, borderColor: C.line },
  colHead: { backgroundColor: C.shade, paddingVertical: 3.5, paddingHorizontal: 5, fontWeight: 700, borderBottomWidth: 1, borderColor: C.line, textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.6, paddingHorizontal: 5, borderBottomWidth: 0.5, borderColor: C.soft },
  rowStrong: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3.5, paddingHorizontal: 5, borderTopWidth: 1, borderColor: C.line, backgroundColor: C.shade, fontWeight: 700 },
  num: { textAlign: "right" },
  payBox: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8, paddingVertical: 7, paddingHorizontal: 8, borderWidth: 1.5, borderColor: C.ink },
  payLabel: { fontSize: 10, fontWeight: 700 },
  payValue: { fontSize: 13, fontWeight: 700 },
  small: { fontSize: 7, color: C.muted },
  signs: { flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  signBox: { width: "48%", borderWidth: 1, borderColor: C.line, padding: 6, height: 78 },
  signTitle: { fontWeight: 700, textAlign: "center" },
  signNote: { fontSize: 7, textAlign: "center", marginTop: 2, color: C.muted },
  footer: { position: "absolute", bottom: 14, left: 30, right: 30, flexDirection: "row", justifyContent: "space-between", fontSize: 6.8, color: C.muted },
});

const tl = (value: string | number) => formatAmount(typeof value === "number" ? value.toFixed(2) : value);
const hours = (minutes: number) => (minutes ? `${(minutes / 60).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} sa` : "0");
/** YYYY-AA-GG → GG.AA.YYYY */
const trDay = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const pad = (n: number) => String(n).padStart(2, "0");
const periodRange = (year: number, month: number) =>
  `01.${pad(month)}.${year} – ${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}.${pad(month)}.${year}`;
const sgkNoText = (value: string | null | undefined) => (value ? formatSgkWorkplaceNo(value) : "");
const dash = (value: string | null | undefined) => (value && value.trim() ? value : "—");

type Employer = NonNullable<SlipDetail["employer"]>;
const employerName = (e: Employer | undefined) => e?.tradeName ?? e?.companyName ?? "İşveren bilgileri girilmedi (Bordrolama › İşyeri bilgileri)";

/** Bordro başlığı: solda işveren bilgileri, sağda belge adı ve dönem */
function EmployerHeader({ employer, title, period, paymentDate, extra }: {
  employer: Employer | undefined;
  title: string;
  period: { year: number; month: number };
  paymentDate: string | null | undefined;
  extra?: string;
}) {
  return (
    <View style={s.top}>
      <View style={s.employer}>
        <Text style={s.employerName}>{employerName(employer)}</Text>
        <View style={s.kv}><Text style={s.kvLabel}>Adres</Text><Text style={s.kvValue}>{dash(employer?.address)}</Text></View>
        {employer?.branchName && (
          <View style={s.kv}><Text style={s.kvLabel}>Şube (SGK işyeri)</Text><Text style={s.kvValue}>{employer.branchName}</Text></View>
        )}
        <View style={s.kv}><Text style={s.kvLabel}>SGK işyeri sicil no</Text><Text style={s.kvValue}>{dash(sgkNoText(employer?.sgkWorkplaceNo))}</Text></View>
        <View style={s.kv}>
          <Text style={s.kvLabel}>Vergi dairesi / no</Text>
          <Text style={s.kvValue}>{employer?.taxOffice || employer?.taxNumber ? `${employer?.taxOffice ?? "—"} / ${employer?.taxNumber ?? "—"}` : "—"}</Text>
        </View>
      </View>
      <View style={s.titleBox}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.titleSub}>Dönem: {MONTH_NAMES[period.month - 1]} {period.year}</Text>
        <Text style={s.titleSub}>{periodRange(period.year, period.month)}</Text>
        <Text style={s.titleSub}>Ödeme tarihi: {trDay(paymentDate) || "—"}</Text>
        {extra && <Text style={s.titleSub}>{extra}</Text>}
      </View>
    </View>
  );
}

function Rows({ items }: { items: Line[] }) {
  return (
    <View>
      {items.map((line, index) => (
        <View key={`${line.label}-${index}`} style={line.strong ? s.rowStrong : s.row} wrap={false}>
          <Text style={{ flex: 1, paddingRight: 6 }}>{line.label}</Text>
          <Text style={s.num}>
            {line.minus ? "−" : ""}
            {tl(line.value)}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Box({ title, items }: { title: string; items: Line[] }) {
  return (
    <View style={s.col}>
      <Text style={s.colHead}>{title}</Text>
      <Rows items={items} />
    </View>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.gridCell}>
      <Text style={s.gridLabel}>{label}</Text>
      <Text style={s.gridValue}>{dash(value)}</Text>
    </View>
  );
}

function PayslipPage({ detail, printedAt, font }: { detail: SlipDetail; printedAt: string; font: string }) {
  const { slip, period, timesheet: t, identity } = detail;
  const { earnings, deductions, netAdditions } = lines(detail);
  const p = slip.person;
  const totalDeductions = deductions.reduce((total, line) => total + Number(line.value), 0);
  return (
    <Page size="A4" style={[s.page, { fontFamily: font }]}>
      <EmployerHeader employer={detail.employer} title="ÜCRET HESAP PUSULASI" period={period} paymentDate={period.paymentDate} />

      <View style={s.grid}>
        <Info label="Adı soyadı" value={personName(p)} />
        <Info label="T.C. kimlik no" value={identity?.tcNo ?? ""} />
        <Info label="SGK sicil no" value={identity?.sgkNo ?? ""} />
        <Info label="Personel sicil no" value={p.sicilNo} />
        <Info label="Görevi" value={identity?.jobTitle ?? p.jobTitle ?? ""} />
        <Info label="İşe giriş tarihi" value={trDay(p.startDate)} />
        <Info label="Bölüm / şube" value={p.branch ?? "MERKEZ"} />
        <Info label="Ücret şekli" value={PAYMENT_METHOD_LABELS[slip.paymentMethod]} />
        <Info label="Aylık ücret" value={tl(slip.monthlyGross)} />
        <Info label="SGK prim günü" value={String(slip.premiumDays)} />
        <Info label="Çalışılan gün" value={t ? String(t.workedDays) : ""} />
        <Info label="Yıllık izin / rapor" value={t ? `${t.annualLeaveDays} / ${t.sickDays} gün` : ""} />
        <Info label="Devamsız / ücretsiz izin" value={t ? `${t.absentDays} / ${t.unpaidLeaveDays} gün` : ""} />
        <Info label="Fazla mesai" value={t ? hours(t.overtimeMinutes + t.overtime2Minutes) : ""} />
        <Info label="Hafta tatili çalışma" value={t ? hours(t.weekendWorkMinutes) : ""} />
        <Info label="Resmi tatil çalışma" value={t ? `${t.holidayWorkDays} gün` : ""} />
      </View>

      <View style={s.cols}>
        <Box title="KAZANÇLAR" items={[...earnings.filter((line) => !line.strong), { label: "Brüt kazanç toplamı", value: slip.grossEarnings, strong: true }]} />
        <Box title="KESİNTİLER" items={[...deductions, { label: "Kesintiler toplamı", value: totalDeductions.toFixed(2), strong: true }]} />
      </View>

      <View style={s.cols}>
        <Box
          title="MATRAHLAR VE İSTİSNALAR"
          items={[
            { label: "SGK prime esas kazanç", value: slip.sgkBase },
            { label: "Gelir vergisi matrahı", value: slip.incomeTaxBase },
            { label: "Önceki kümülatif GV matrahı", value: slip.cumulativeTaxBaseBefore },
            { label: "Kümülatif GV matrahı", value: slip.cumulativeTaxBaseAfter },
            { label: "Asgari ücret GV istisnası", value: slip.minimumWageIncomeTaxExemption },
            { label: "Asgari ücret DV istisnası", value: slip.minimumWageStampExemption },
          ]}
        />
        <Box
          title="NET ÖDEME"
          items={[
            { label: "Net ücret", value: slip.netPay },
            ...netAdditions,
            ...(Number(slip.netDeductions) ? [{ label: "Netten kesintiler", value: slip.netDeductions, minus: true }] : []),
            { label: "Ödenecek tutar", value: slip.payable, strong: true },
          ]}
        />
      </View>

      <View style={s.payBox}>
        <Text style={s.payLabel}>ELE GEÇEN (ÖDENECEK) TUTAR</Text>
        <Text style={s.payValue}>{tl(slip.payable)} TL</Text>
      </View>

      <View style={[s.cols, { marginTop: 6 }]}>
        <Box
          title="İŞVEREN PAYLARI (BİLGİ)"
          items={[
            { label: slip.sgdp ? "SGDP işveren payı (%24,75)" : slip.trainee ? "SGK primi (3308: okul / MEB öder)" : "SGK işveren payı", value: slip.employerSgk },
            { label: "İşsizlik işveren payı", value: slip.employerUnemployment },
            { label: "Hazine yardımı (indirim)", value: slip.treasuryDiscount, minus: true },
            ...(Number(slip.incentiveDiscount ?? 0) > 0
              ? [{ label: `SGK teşviki (${slip.incentiveCode ?? ""})`, value: slip.incentiveDiscount ?? "0", minus: true }]
              : []),
            { label: "Toplam işveren maliyeti", value: slip.employerCost, strong: true },
          ]}
        />
        <View style={{ flex: 1 }} />
      </View>

      <View style={s.signs} wrap={false}>
        <View style={s.signBox}>
          <Text style={s.signTitle}>İŞVEREN / VEKİLİ</Text>
          <Text style={s.signNote}>Kaşe – imza</Text>
        </View>
        <View style={s.signBox}>
          <Text style={s.signTitle}>ÇALIŞAN</Text>
          <Text style={s.signNote}>
            Yukarıda dökümü yapılan {MONTH_NAMES[period.month - 1]} {period.year} ücretimi tam olarak aldım.
          </Text>
          <Text style={[s.signNote, { marginTop: 22 }]}>{personName(p)} · imza</Text>
        </View>
      </View>

      <View style={s.footer} fixed>
        <Text>Akkaş Kokpit · Ücret hesap pusulası · {personName(p)}</Text>
        <Text>Düzenlenme: {printedAt}</Text>
      </View>
    </Page>
  );
}

type Column = { label: string; width: number; align?: "left" | "right" | "center"; value: (d: SlipDetail, index: number) => string; total?: (ds: SlipDetail[]) => string };

const MONEY: Array<[string, keyof SlipDetail["slip"]]> = [
  ["Brüt\nkazanç", "grossEarnings"],
  ["SGK\nmatrahı", "sgkBase"],
  ["SGK\nişçi", "employeeSgk"],
  ["İşsizlik\nişçi", "employeeUnemployment"],
  ["GV\nmatrahı", "incomeTaxBase"],
  ["Gelir\nvergisi", "incomeTaxPayable"],
  ["Damga\nvergisi", "stampTaxPayable"],
  ["Net\nücret", "netPay"],
  ["Diğer\nkesinti", "netDeductions"],
  ["Ödenecek", "payable"],
  ["SGK\nişveren", "employerSgk"],
  ["İşsizlik\nişveren", "employerUnemployment"],
  ["Hazine\nindirimi", "treasuryDiscount"],
  ["İşveren\nmaliyeti", "employerCost"],
];

const REGISTER_COLUMNS: Column[] = [
  { label: "Sıra", width: 18, align: "center", value: (_d, i) => String(i + 1) },
  { label: "Sicil no\nT.C. kimlik no", width: 56, align: "left", value: (d) => `${d.slip.person.sicilNo}\n${d.identity?.tcNo ?? "—"}` },
  {
    label: "Adı soyadı\nGörevi · İşe giriş",
    width: 100,
    align: "left",
    value: (d) => `${personName(d.slip.person)}\n${dash(d.identity?.jobTitle ?? d.slip.person.jobTitle)} · ${trDay(d.slip.person.startDate) || "—"}`,
  },
  { label: "Gün", width: 20, align: "center", value: (d) => String(d.slip.premiumDays), total: (ds) => String(ds.reduce((t, d) => t + d.slip.premiumDays, 0)) },
  ...MONEY.map(([label, key]) => ({
    label,
    width: 39.5,
    value: (d: SlipDetail) => tl(String(d.slip[key])),
    total: (ds: SlipDetail[]) => tl(ds.reduce((total, d) => total + Number(d.slip[key]), 0)),
  })),
  { label: "İmza", width: 48, align: "center", value: () => "" },
];

const r = StyleSheet.create({
  page: { paddingTop: 22, paddingBottom: 32, paddingHorizontal: 20, fontSize: 6.3, color: C.ink },
  table: { marginTop: 6, borderTopWidth: 1, borderLeftWidth: 1, borderColor: C.line },
  head: { flexDirection: "row", backgroundColor: C.shade, fontWeight: 700 },
  row: { flexDirection: "row", minHeight: 26 },
  total: { flexDirection: "row", backgroundColor: C.shade, fontWeight: 700 },
  cell: { paddingVertical: 3, paddingHorizontal: 2, borderRightWidth: 1, borderBottomWidth: 1, borderColor: C.line },
  signs: { flexDirection: "row", justifyContent: "space-between", marginTop: 14 },
  sign: { width: "30%", borderTopWidth: 1, borderColor: C.ink, paddingTop: 3, textAlign: "center", fontSize: 7 },
});

function RegisterPage({ details, printedAt, font }: { details: SlipDetail[]; printedAt: string; font: string }) {
  const first = details[0];
  // Son sütun (imza) kalan genişliği doldurur: tablo sayfa kenarına tam oturur
  const last = REGISTER_COLUMNS[REGISTER_COLUMNS.length - 1];
  const cell = (col: Column, header = false) => [
    r.cell,
    col === last ? { flexGrow: 1, flexBasis: col.width } : { width: col.width },
    { textAlign: header ? ("center" as const) : (col.align ?? ("right" as const)) },
  ];
  return (
    <Page size="A4" orientation="landscape" style={[r.page, { fontFamily: font }]}>
      <View fixed>
        <EmployerHeader
          employer={first.employer}
          title="ÜCRET BORDROSU"
          period={first.period}
          paymentDate={first.period.paymentDate}
          extra={`${details.length} kişi`}
        />
      </View>
      <View style={r.table}>
        <View style={r.head} fixed>
          {REGISTER_COLUMNS.map((col) => (
            <Text key={col.label} style={cell(col, true)}>{col.label}</Text>
          ))}
        </View>
        {details.map((d, index) => (
          <View key={d.slip.id} style={r.row} wrap={false}>
            {REGISTER_COLUMNS.map((col) => (
              <Text key={col.label} style={cell(col)}>{col.value(d, index)}</Text>
            ))}
          </View>
        ))}
        <View style={r.total} wrap={false}>
          {REGISTER_COLUMNS.map((col, index) => (
            <Text key={col.label} style={cell(col)}>
              {index === 2 ? "GENEL TOPLAM" : (col.total?.(details) ?? "")}
            </Text>
          ))}
        </View>
      </View>
      <View style={r.signs} wrap={false}>
        <Text style={r.sign}>Düzenleyen</Text>
        <Text style={r.sign}>Kontrol eden</Text>
        <Text style={r.sign}>İşveren / vekili (kaşe – imza)</Text>
      </View>
      <View style={s.footer} fixed>
        <Text>Akkaş Kokpit · Ücret bordrosu · {employerName(first.employer)}</Text>
        <Text render={({ pageNumber, totalPages }) => `Düzenlenme: ${printedAt} · Sayfa ${pageNumber}/${totalPages}`} />
      </View>
    </Page>
  );
}

export function saveBlob(blob: Blob, fileName: string) {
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
export const slug = (text: string) =>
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

/**
 * Aylık ücret bordrosu: yatay, kişi başına bir satır, imza sütunu ve genel
 * toplam. Her SGK işyeri (şube) ayrı bordro sayfasında başlar.
 */
export async function downloadPayrollRegisterPdf(details: SlipDetail[]) {
  if (details.length === 0) return;
  const first = details[0];
  const groups = new Map<string, SlipDetail[]>();
  // SGK sicili şubeye göre verilir: her SGK işyeri (şube) ayrı bordro
  for (const detail of [...details].sort((a, b) => a.slip.person.sicilNo.localeCompare(b.slip.person.sicilNo))) {
    const key = detail.employer?.workplaceKey ?? "";
    groups.set(key, [...(groups.get(key) ?? []), detail]);
  }
  const groupLabel = (rows: SlipDetail[]) => rows[0].employer?.branchName ?? rows[0].employer?.companyName ?? "";
  const font = freshFont();
  const printedAt = stamp();
  const title = `Ücret bordrosu · ${MONTH_NAMES[first.period.month - 1]} ${first.period.year}`;
  const blob = await pdf(
    <Document title={title}>
      {[...groups.entries()]
        .sort(([, a], [, b]) => {
          // Şubeler adına göre; şubesi ve firması belli olmayanlar en sonda
          const [x, y] = [groupLabel(a), groupLabel(b)];
          return x === "" ? 1 : y === "" ? -1 : x.localeCompare(y, "tr");
        })
        .map(([key, rows]) => (
          <RegisterPage key={key || "-"} details={rows} printedAt={printedAt} font={font} />
        ))}
    </Document>,
  ).toBlob();
  saveBlob(blob, `ucret-bordrosu-${periodSlug(first)}.pdf`);
}
