import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  pdf,
} from "@react-pdf/renderer";
import type { ReactNode } from "react";

import {
  HAZARD_LABELS,
  QUALITY_CERTIFICATES,
  annualRevenueLabel,
  type CheckupData,
} from "@/lib/checkups";
import { formatAddress } from "@/lib/turkey-locations";

import {
  DOCUMENT_QUESTIONS,
  EMPLOYMENT_QUESTIONS,
  GLOBAL_QUESTION,
  IP_QUESTIONS,
  KOSGEB_QUESTIONS,
  PROFILE_TEXT_FIELDS,
  TRADE_QUESTIONS,
  TRAINING_QUESTION,
  type Question,
} from "./checkup-questions";
import { formatPhone } from "@/lib/phone";

// ---------------------------------------------------------------
// Font: Türkçe karakterler (ı, ş, ğ, İ) için Noto Sans gerekli.
// Dosyalar: frontend/public/fonts/NotoSans-Regular.ttf ve NotoSans-Bold.ttf
// ---------------------------------------------------------------

Font.register({
  family: "NotoSans",
  fonts: [
    { src: "/fonts/NotoSans-Regular.ttf" },
    { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
  ],
});

// Normal kelimeleri bölme; ama boşluksuz çok uzun yazıları (ör. linkler,
// "asssss…") harf harf bölünebilir yap ki kutunun dışına taşmasın
Font.registerHyphenationCallback((word) =>
  word.length > 18 ? Array.from(word) : [word],
);

// ---------------------------------------------------------------
// Stiller — devlet dairesi formu: her alan siyah çerçeveli kutuda
// ---------------------------------------------------------------

const LINE = 0.75;
const ACCENT = "#000000"; // renk yok: resmi evrak, siyah
const INK = "#000000"; // ana yazı
const MUTED = "#000000"; // etiketler (silik görünmesin diye siyah)
const RULE = "#5f5f5f"; // koyu gri çizgiler (kağıtta net çıksın)
const LABEL_BG = "#ececec"; // etiket hücresi
const SUB_BG = "#d9d9d9"; // alt başlık satırı

const styles = StyleSheet.create({
  page: {
    paddingTop: 40,
    paddingBottom: 54,
    paddingHorizontal: 44,
    fontFamily: "NotoSans",
    fontSize: 9.5,
    color: INK,
  },

  // Üst kısım: belge adı, altında siyah çizgi (firma adı tabloda yazar)
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingBottom: 10,
    borderBottomWidth: 1.5,
    borderBottomColor: ACCENT,
  },
  title: { fontSize: 18, fontWeight: 700, color: ACCENT, letterSpacing: 0.6 },
  subtitle: { fontSize: 9.5, color: MUTED, marginTop: 2 },

  // Her satır kendi çerçevesiyle çizilir; üst üste binen çizgiler tek görünsün
  // diye satırlar -LINE kadar yukarı kaydırılır. Sayfa değişince yeni sayfadaki
  // ilk satırın da üst çizgisi olur.
  row: {
    flexDirection: "row",
    borderWidth: LINE,
    borderColor: RULE,
    marginTop: -LINE,
  },
  cell: {
    paddingVertical: 4,
    paddingHorizontal: 7,
    borderRightWidth: LINE,
    borderRightColor: RULE,
  },
  lastCell: { borderRightWidth: 0 },

  // Bölüm başlığı: koyu gri şerit, beyaz kalın yazı
  sectionRow: { backgroundColor: "#3a3a3a", borderColor: "#3a3a3a" },
  sectionText: {
    fontWeight: 700,
    fontSize: 10,
    color: "#ffffff",
    letterSpacing: 0.5,
  },
  subRow: { backgroundColor: SUB_BG },
  bold: { fontWeight: 700 },
  labelCell: { backgroundColor: LABEL_BG, color: MUTED },

  choice: { flexDirection: "row" },
  choiceItem: { flexDirection: "row", alignItems: "center", marginRight: 18 },
  box: {
    width: 9,
    height: 9,
    borderWidth: 0.75,
    borderColor: INK,
    marginRight: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  boxMark: { fontSize: 7.5, fontWeight: 700, lineHeight: 1, color: ACCENT },
  checkLine: { flexDirection: "row", alignItems: "center" },

  gap: { height: 12 },

  footerLine: {
    position: "absolute",
    bottom: 40,
    left: 44,
    right: 44,
    borderTopWidth: 0.5,
    borderTopColor: RULE,
  },
  footerLeft: {
    position: "absolute",
    bottom: 26,
    left: 44,
    fontSize: 8,
    color: MUTED,
  },
  footerRight: {
    position: "absolute",
    bottom: 26,
    left: 44,
    right: 44,
    textAlign: "right",
    fontSize: 8,
    color: MUTED,
  },
});

/** Bu dosyadaki stil nesnelerinden biri */
type Style = (typeof styles)[keyof typeof styles];

// Sütun genişlikleri
const W = {
  // Tüm satırlar aynı iki sütunu kullanır: solda gri soru, sağda beyaz cevap
  fieldLabel: "35%",
  fieldValue: "65%",
} as const;

/** Bu uzunluğun üstündeki yazılar sayfa arasında bölünebilir (yoksa kırpılırdı) */
const LONG_TEXT = 600;

// ---------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------

const EMPTY = "-";

function text(value: unknown): string {
  if (value === null || value === undefined) return EMPTY;
  const str = String(value).trim();
  return str === "" ? EMPTY : str;
}

function formatDate(value: string | null): string {
  if (!value) return EMPTY;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("tr-TR");
}

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <View style={styles.box}>
      {checked ? <Text style={styles.boxMark}>X</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------
// Satır parçaları
// ---------------------------------------------------------------

type Cell = { width: string; children: ReactNode; style?: Style };

/**
 * Çerçeveli satır. `keep` true ise satır sayfa arasında bölünmez;
 * çok uzun yazı içeren satırlar bölünebilir, aksi halde yazı kırpılırdı.
 */
function Row({
  cells,
  style,
  keep = true,
}: {
  cells: Cell[];
  style?: Style;
  keep?: boolean;
}) {
  return (
    <View style={[styles.row, style ?? {}]} wrap={!keep}>
      {cells.map((cell, index) => (
        <View
          key={index}
          style={[
            styles.cell,
            // Son hücre kalan alanı doldurur: yüzdeler toplamı çerçeveyi
            // taşırıp sağ kenar çizgisini örtmesin
            index === cells.length - 1 ? { flex: 1 } : { width: cell.width },
            index === cells.length - 1 ? styles.lastCell : {},
            cell.style ?? {},
          ]}
        >
          {cell.children}
        </View>
      ))}
    </View>
  );
}

function SectionRow({ title }: { title: string }) {
  return (
    <Row
      style={styles.sectionRow}
      cells={[
        {
          width: "100%",
          children: (
            <Text style={styles.sectionText}>
              {title.toLocaleUpperCase("tr-TR")}
            </Text>
          ),
        },
      ]}
    />
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <Row
      keep={value.length < 600}
      cells={[
        {
          width: W.fieldLabel,
          style: styles.labelCell,
          children: <Text>{label}</Text>,
        },
        { width: W.fieldValue, children: <Text>{value}</Text> },
      ]}
    />
  );
}

function Choice({ value, hasLabels }: { value: unknown; hasLabels?: boolean }) {
  return (
    <View style={styles.choice}>
      <View style={styles.choiceItem}>
        <CheckBox checked={value === true} />
        <Text style={value === true ? styles.bold : {}}>
          {hasLabels ? "Var" : "Evet"}
        </Text>
      </View>
      <View style={styles.choiceItem}>
        <CheckBox checked={value === false} />
        <Text style={value === false ? styles.bold : {}}>
          {hasLabels ? "Yok" : "Hayır"}
        </Text>
      </View>
    </View>
  );
}

/** Yazı gerçekten dolu mu? (boşluk ve görünmez karakterler sayılmaz) */
function hasText(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.replace(/[\s\u200B-\u200D\uFEFF]/g, "").length > 0
  );
}

/** Ekrandaki not / adet / bitiş tarihi alanları (sadece doldurulmuşsa) */
function questionDetails(question: Question, values: CheckupData) {
  const answer = values[question.key];
  const details: { label: string; value: string }[] = [];

  if (question.note) {
    const note = values[question.note.key];
    if (hasText(note)) {
      // Açıklama satırında sol hücre boş kalır, sadece yazılan metin görünür
      details.push({ label: "", value: String(note).trim() });
    }
  }
  if (question.count && answer === true) {
    const count = values[question.count.key];
    if (count !== null && count !== undefined) {
      details.push({ label: question.count.label, value: String(count) });
    }
  }
  if (question.dates && answer === true) {
    for (const date of question.dates) {
      const value = values[date.key];
      if (value) details.push({ label: date.label, value: formatDate(value) });
    }
  }
  return details;
}

type Item =
  | { kind: "question"; question: Question }
  | { kind: "text"; label: string; value: string };

const asQuestions = (questions: Question[]): Item[] =>
  questions.map((question) => ({ kind: "question", question }));

/**
 * Bir soru (veya yazılı alan) ve altındaki açıklama satırları.
 * `head` verilirse (bölüm başlığı) ilk satırla birlikte tutulur ki
 * başlık sayfa sonunda yalnız kalmasın.
 */
function ItemRow({
  item,
  values,
  head,
}: {
  item: Item;
  values: CheckupData;
  head?: ReactNode;
}) {
  if (item.kind === "text") {
    const isLong = item.value.length > LONG_TEXT;
    const row = (
      <Row
        keep={!isLong}
        cells={[
          {
            width: W.fieldLabel,
            style: styles.labelCell,
            children: <Text>{item.label}</Text>,
          },
          { width: W.fieldValue, children: <Text>{item.value}</Text> },
        ]}
      />
    );
    if (!head) return row;
    return isLong ? (
      <View>
        <View wrap={false}>{head}</View>
        {row}
      </View>
    ) : (
      <View wrap={false}>
        {head}
        {row}
      </View>
    );
  }

  const { question } = item;
  const details = questionDetails(question, values);
  const isLong = details.some((detail) => detail.value.length > LONG_TEXT);

  const questionRow = (
    <Row
      cells={[
        {
          width: W.fieldLabel,
          style: styles.labelCell,
          children: <Text>{question.label}</Text>,
        },
        {
          width: W.fieldValue,
          children: (
            <Choice
              value={values[question.key]}
              hasLabels={question.hasLabels}
            />
          ),
        },
      ]}
    />
  );

  // Açıklama / adet / bitiş tarihi: SADECE yazıldıysa, sorunun altında kendi
  // satırında. Açıklamada sol hücre boş; adet ve bitiş tarihinde adı yazar.
  // Uzun açıklama sayfa sonunda bölünebilir, yazı kesilmez.
  const detailRows = details.map((detail, index) => (
    <Row
      key={index}
      keep={detail.value.length <= LONG_TEXT}
      cells={[
        {
          width: W.fieldLabel,
          style: styles.labelCell,
          children: <Text>{detail.label}</Text>,
        },
        { width: W.fieldValue, children: <Text>{detail.value}</Text> },
      ]}
    />
  ));

  // Kısa açıklama: soruyla tek parça (sayfa arasında kopmaz).
  // Uzun açıklama: soru ayrı tutulur, açıklama sonraki sayfaya akabilir.
  return isLong ? (
    <View>
      <View wrap={false}>
        {head}
        {questionRow}
      </View>
      {detailRows}
    </View>
  ) : (
    <View wrap={false}>
      {head}
      {questionRow}
      {detailRows}
    </View>
  );
}

/** Soru bölümü. Başlık, ilk soruyla birlikte taşınır (sayfa sonunda yalnız kalmaz). */
function ItemSection({
  title,
  items,
  values,
}: {
  title: string;
  items: Item[];
  values: CheckupData;
}) {
  const [first, ...rest] = items;
  const keyOf = (item: Item) =>
    item.kind === "question" ? item.question.key : item.label;

  // Kısa bölüm (en fazla 8 soru, uzun açıklama yok) sayfa arasında bölünmez;
  // sığmazsa bütünüyle sonraki sayfaya geçer. Uzun bölümler eskisi gibi akar.
  const answerLength = items.reduce(
    (sum, item) =>
      sum +
      (item.kind === "text"
        ? item.value.length
        : questionDetails(item.question, values).reduce(
            (s, d) => s + d.value.length,
            0,
          )),
    0,
  );
  if (items.length <= 8 && answerLength <= 400) {
    return (
      <View wrap={false}>
        <View style={styles.gap} />
        <SectionRow title={title} />
        {items.map((item) => (
          <ItemRow key={keyOf(item)} item={item} values={values} />
        ))}
      </View>
    );
  }

  return (
    <View>
      <View style={styles.gap} />
      <ItemRow
        item={first}
        values={values}
        head={<SectionRow title={title} />}
      />
      {rest.map((item) => (
        <ItemRow key={keyOf(item)} item={item} values={values} />
      ))}
    </View>
  );
}

/** Başlıklı küçük liste (ortaklar, görüşülen kişiler) */
function ListTable({
  title,
  headers,
  widths,
  rows,
  emptyText,
}: {
  title: string;
  headers: string[];
  widths: string[];
  rows: string[][];
  emptyText: string;
}) {
  return (
    <View>
      <View wrap={false}>
        <Row
          style={styles.subRow}
          cells={[
            {
              width: "100%",
              children: <Text style={styles.bold}>{title}</Text>,
            },
          ]}
        />
        {rows.length === 0 ? (
          <Row
            cells={[{ width: "100%", children: <Text>{emptyText}</Text> }]}
          />
        ) : (
          <Row
            cells={headers.map((header, i) => ({
              width: widths[i],
              style: styles.labelCell,
              children: <Text>{header}</Text>,
            }))}
          />
        )}
      </View>
      {rows.map((row, index) => (
        <Row
          key={index}
          cells={row.map((value, i) => ({
            width: widths[i],
            children: <Text>{value}</Text>,
          }))}
        />
      ))}
    </View>
  );
}

// ---------------------------------------------------------------
// Belge — sorular, etiketler ve sıra ekrandaki form ile birebir aynı
// ---------------------------------------------------------------

/** Firma bilgileri bölümünün sonundaki sorular */
const FIRM_QUESTIONS: Question[] = [
  {
    key: "isInOSB",
    label: "Firma OSB (Organize Sanayi Bölgesi) içerisinde mi?",
  },
  {
    key: "hasRAndDCenter",
    label: "Ar-Ge / Tasarım Merkeziniz var mı?",
    note: { key: "hasRAndDCenterNote", placeholder: "Açıklama" },
  },
  {
    key: "hasTechnogirisimBadge",
    label: "Firmanızın Teknogirişim Rozeti var mı?",
    note: { key: "hasTechnogirisimBadgeNote", placeholder: "Açıklama" },
  },
];

function CheckupPdfDocument({ values }: { values: CheckupData }) {
  const companyName = values.companyName.trim() || "Firma";
  const [exportQuestion, ...otherTradeQuestions] = TRADE_QUESTIONS;

  // Kalite belgeleri ikişer ikişer; listenin sonunda "Diğer" hücresi
  const otherCertificates = values.otherQualityCertificates;
  const hasOther = hasText(otherCertificates);
  const certificateCells: ReactNode[] = [
    ...QUALITY_CERTIFICATES.map((item) => (
      <View key={item.value} style={styles.checkLine}>
        <CheckBox checked={values.qualityCertificates.includes(item.value)} />
        <Text>
          <Text style={styles.bold}>{item.code}</Text> – {item.label}
        </Text>
      </View>
    )),
    <View key="other" style={styles.checkLine}>
      <CheckBox checked={hasOther} />
      <Text style={{ flex: 1 }}>
        <Text style={styles.bold}>Diğer</Text>
        {hasOther ? `: ${String(otherCertificates).trim()}` : ""}
      </Text>
    </View>,
  ];
  const certificateRows: ReactNode[][] = [];
  for (let i = 0; i < certificateCells.length; i += 2) {
    certificateRows.push(certificateCells.slice(i, i + 2));
  }

  return (
    <Document title={`Firma Bilgi Formu – ${companyName}`} language="tr">
      <Page size="A4" style={styles.page}>
        {/* Her sayfanın altı */}
        <View style={styles.footerLine} fixed />
        <Text style={styles.footerLeft} fixed>
          Firma Bilgi Formu – {companyName}
        </Text>
        <Text
          style={styles.footerRight}
          fixed
          render={({ pageNumber, totalPages }) =>
            `Sayfa ${pageNumber} / ${totalPages}`
          }
        />

        {/* Başlık */}
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Firma Bilgi Formu</Text>
            <Text style={styles.subtitle}>Teşvik Check-Up</Text>
          </View>
        </View>

        {/* 1. Firma bilgileri */}
        <View style={styles.gap} />
        <View wrap={false}>
          <SectionRow title="Firma bilgileri" />
          <FieldRow
            label="Firma adı / ünvanı"
            value={text(values.companyName)}
          />
        </View>
        <FieldRow label="Sektör (NACE kodu)" value={text(values.naceCode)} />
        <FieldRow
          label="Tehlike sınıfı"
          value={values.hazardClass ? HAZARD_LABELS[values.hazardClass] : EMPTY}
        />
        <FieldRow
          label="Adres"
          value={text(formatAddress(values.address, values.district, values.city) || null)}
        />

        <ListTable
          title="İşletme ortakları"
          headers={["Ad soyad", "Ortaklık yüzdesi (%)", "Mezuniyet durumu"]}
          widths={["38%", "22%", "40%"]}
          rows={values.partners.map((p) => [
            text(p.fullName),
            text(p.sharePercent),
            text(p.education),
          ])}
          emptyText="Henüz ortak eklenmedi."
        />

        <ListTable
          title="Görüşülen kişiler"
          headers={["Ad soyad", "Görevi", "Telefon", "E-posta"]}
          widths={["25%", "20%", "20%", "35%"]}
          rows={values.contactPersons.map((c) => [
            text(c.fullName),
            text(c.role),
            text(formatPhone(c.phone)),
            text(c.email),
          ])}
          emptyText="Henüz görüşülen kişi eklenmedi."
        />

        <FieldRow
          label="Üretilen ürün / ürün grupları"
          value={text(values.products)}
        />
        <FieldRow label="Çalışan sayısı" value={text(values.employeeCount)} />
        <FieldRow label="Beyaz yaka" value={text(values.whiteCollarCount)} />
        <FieldRow label="Mavi yaka" value={text(values.blueCollarCount)} />
        <FieldRow label="Mühendis sayısı" value={text(values.engineerCount)} />
        {/* Firma bilgilerinin devamı (başlıksız, aynı tablo) */}
        {FIRM_QUESTIONS.map((question) => (
          <ItemRow
            key={question.key}
            item={{ kind: "question", question }}
            values={values}
          />
        ))}

        <ItemSection
          title="KOSGEB ve destekler"
          items={asQuestions(KOSGEB_QUESTIONS)}
          values={values}
        />

        <ItemSection
          title="Fikri mülkiyet ve hukuk"
          items={asQuestions(IP_QUESTIONS)}
          values={values}
        />

        <ItemSection
          title="Dış ticaret"
          values={values}
          items={[
            { kind: "question", question: exportQuestion },
            {
              kind: "text",
              label: "İhracatın satışlara oranı (%)",
              value:
                values.exportSharePercent === null
                  ? EMPTY
                  : `%${values.exportSharePercent}`,
            },
            {
              kind: "text",
              label: "İhracat yaptığı ülkeler",
              value: text(values.exportCountries),
            },
            {
              kind: "question",
              question: {
                key: "hasECommerce",
                label: "E-Ticaret Yapıyor musunuz?",
              },
            },
            ...asQuestions(otherTradeQuestions),
          ]}
        />

        {/* 5. Kalite belgeleri */}
        <View style={styles.gap} />
        <View wrap={false}>
          <SectionRow title="Kalite belgeleri" />
          <Row
            cells={[
              {
                width: "100%",
                children: (
                  <Text>Firmanın sahip olduğu belgeleri işaretleyin.</Text>
                ),
              },
            ]}
          />
          {certificateRows.map((pair, index) => (
            <Row
              key={index}
              cells={[
                ...pair.map((cell) => ({ width: "50%", children: cell })),
                // Hücre sayısı tekse son satırı boş hücreyle tamamla (hizalı dursun)
                ...(pair.length === 1
                  ? [{ width: "50%", children: <Text> </Text> }]
                  : []),
              ]}
            />
          ))}
        </View>

        <ItemSection
          title="Belgeler"
          items={asQuestions(DOCUMENT_QUESTIONS)}
          values={values}
        />

        <ItemSection
          title="İstihdam, uyum ve finans"
          values={values}
          items={[
            ...asQuestions(EMPLOYMENT_QUESTIONS),
            {
              kind: "text",
              label: "Cirosu",
              value: text(annualRevenueLabel(values.annualRevenue)),
            },
          ]}
        />

        <ItemSection
          title="Firma profili"
          values={values}
          items={[
            { kind: "question", question: GLOBAL_QUESTION },
            ...PROFILE_TEXT_FIELDS.map(
              (field): Item => ({
                kind: "text",
                label: field.label,
                value: text(values[field.key]),
              }),
            ),
            { kind: "question", question: TRAINING_QUESTION },
            {
              kind: "text",
              label: "Firma Görüşleri",
              value: text(values.companyOpinions),
            },
            {
              kind: "text",
              label: "Danışman Görüşleri",
              value: text(values.consultantOpinions),
            },
          ]}
        />
      </Page>
    </Document>
  );
}

// ---------------------------------------------------------------
// İndirme
// ---------------------------------------------------------------

function toFileName(companyName: string): string {
  const safe = companyName
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return `${safe || "Firma"} - Firma Bilgi Formu.pdf`;
}

/** Formdaki bilgileri PDF olarak oluşturup indirir */
export async function downloadCheckupPdf(values: CheckupData) {
  const blob = await pdf(<CheckupPdfDocument values={values} />).toBlob();
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = toFileName(values.companyName);
  document.body.appendChild(link);
  link.click();
  link.remove();

  // İndirme başladıktan sonra belleği boşalt
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
