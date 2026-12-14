import { Document, Font, Image, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

import {
    checkOutText,
    companionsOf,
    dash,
    daySummary,
    durationText,
    expectedText,
    loadVisitorDay,
    longDate,
    place,
    saveBlob,
    stayMinutes,
    type VisitorDayData,
    type VisitorDayOptions,
} from "@/app/(dashboard)/_components/visitors/visitor-day-data";
import { personName, visitTime, type Visit } from "@/lib/visitors";
import { formatPhone } from "@/lib/phone";

// ---------------------------------------------------------------
// Günlük ziyaretçi listesi (PDF). Üstte özet kutuları; sonra gelenler
// (yanındakiler ayrı satırda), beklenip gelmeyen / henüz gelmeyen ön
// kayıtlar ve iptal edilenler. Renkler uygulamanın temasından.
// Font: Türkçe karakterler için Noto Sans (frontend/public/fonts).
// ---------------------------------------------------------------

Font.register({
    family: "NotoSans",
    fonts: [
        { src: "/fonts/NotoSans-Regular.ttf" },
        { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
    ],
});

const C = {
    navy: "#0b3f4c",
    accent: "#6ad6f0",
    navySoft: "#e6f2f5",
    zebra: "#f5f9fa",
    line: "#d3dee2",
    text: "#1a2b30",
    muted: "#5b6b70",
    green: "#15803d",
    greenSoft: "#dcfce7",
    amber: "#b45309",
    amberSoft: "#fef3c7",
    red: "#b91c1c",
    redSoft: "#fee2e2",
    gray: "#6b7280",
    graySoft: "#eef0f2",
};

const styles = StyleSheet.create({
    page: {
        paddingTop: 28,
        paddingBottom: 46,
        paddingHorizontal: 28,
        fontFamily: "NotoSans",
        fontSize: 8,
        color: C.text,
    },
    band: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: C.navy,
        borderRadius: 5,
        paddingVertical: 10,
        paddingHorizontal: 14,
    },
    logo: { height: 34, width: 54, objectFit: "contain", marginRight: 14 },
    bandText: { flex: 1 },
    title: { fontSize: 16, fontWeight: 700, color: "#ffffff" },
    subtitle: { fontSize: 10, marginTop: 2, color: C.accent },
    bandRight: { fontSize: 7.5, color: "#d4f1f8", textAlign: "right" },
    stats: { flexDirection: "row", marginTop: 10, gap: 6 },
    stat: {
        flex: 1,
        borderRadius: 4,
        borderLeftWidth: 3,
        paddingVertical: 5,
        paddingHorizontal: 8,
    },
    statValue: { fontSize: 15, fontWeight: 700 },
    statLabel: { fontSize: 7.5, color: C.muted },
    sectionHead: { flexDirection: "row", alignItems: "center", marginTop: 14, marginBottom: 5 },
    sectionBar: { width: 4, height: 13, borderRadius: 2, marginRight: 6 },
    sectionTitle: { fontSize: 10.5, fontWeight: 700 },
    sectionCount: {
        fontSize: 7.5,
        fontWeight: 700,
        marginLeft: 6,
        paddingVertical: 1,
        paddingHorizontal: 5,
        borderRadius: 7,
    },
    row: {
        flexDirection: "row",
        borderBottomWidth: 0.6,
        borderBottomColor: C.line,
    },
    cell: { paddingVertical: 3.5, paddingHorizontal: 4 },
    headCell: { color: "#ffffff", fontWeight: 700, fontSize: 7.5 },
    subLine: { fontSize: 6.8, color: C.muted, marginTop: 1 },
    companion: { paddingLeft: 10, color: C.muted },
    empty: { paddingVertical: 6, color: C.muted },
    footerLeft: { position: "absolute", bottom: 20, left: 28, fontSize: 7, color: C.muted },
    footerRight: {
        position: "absolute",
        bottom: 20,
        left: 28,
        right: 28,
        textAlign: "right",
        fontSize: 7,
        color: C.muted,
    },
    footerLine: {
        position: "absolute",
        bottom: 32,
        left: 28,
        right: 28,
        borderTopWidth: 1.5,
        borderTopColor: C.navy,
    },
});

// ---------------------------------------------------------------
// Tablo
// ---------------------------------------------------------------

type Column = { title: string; width?: string };

/** Hücre: düz metin ya da renk/kalınlık/alt satır içeren metin */
type Cell =
    | string
    | { text: string; color?: string; bg?: string; bold?: boolean; sub?: string; companion?: boolean };

function cellParts(cell: Cell) {
    return typeof cell === "string" ? { text: cell } : cell;
}

function Table({ columns, rows, color }: { columns: Column[]; rows: Cell[][]; color: string }) {
    const widthOf = (column: Column) => (column.width ? { width: column.width } : { flex: 1 });
    return (
        <View>
            <View style={[styles.row, { backgroundColor: color, borderBottomWidth: 0 }]}>
                {columns.map((column) => (
                    <View key={column.title} style={[styles.cell, widthOf(column)]}>
                        <Text style={styles.headCell}>{column.title}</Text>
                    </View>
                ))}
            </View>
            {rows.map((row, rowIndex) => (
                <View
                    key={rowIndex}
                    style={[styles.row, rowIndex % 2 === 1 ? { backgroundColor: C.zebra } : {}]}
                    wrap={false}
                >
                    {columns.map((column, index) => {
                        const part = cellParts(row[index] ?? "");
                        return (
                            <View key={column.title} style={[styles.cell, widthOf(column)]}>
                                <Text
                                    style={[
                                        part.companion ? styles.companion : {},
                                        part.bold ? { fontWeight: 700 } : {},
                                        part.color ? { color: part.color } : {},
                                        part.bg
                                            ? {
                                                backgroundColor: part.bg,
                                                borderRadius: 3,
                                                paddingHorizontal: 3,
                                                alignSelf: "flex-start",
                                            }
                                            : {},
                                    ]}
                                >
                                    {part.text}
                                </Text>
                                {part.sub ? <Text style={styles.subLine}>{part.sub}</Text> : null}
                            </View>
                        );
                    })}
                </View>
            ))}
        </View>
    );
}

function SectionHead({ title, count, color, soft }: { title: string; count: number; color: string; soft: string }) {
    return (
        <View style={styles.sectionHead} minPresenceAhead={50}>
            <View style={[styles.sectionBar, { backgroundColor: color }]} />
            <Text style={[styles.sectionTitle, { color }]}>{title}</Text>
            <Text style={[styles.sectionCount, { color, backgroundColor: soft }]}>{count}</Text>
        </View>
    );
}

function Stat({ value, label, color, soft }: { value: number; label: string; color: string; soft: string }) {
    return (
        <View style={[styles.stat, { borderLeftColor: color, backgroundColor: soft }]}>
            <Text style={[styles.statValue, { color }]}>{value}</Text>
            <Text style={styles.statLabel}>{label}</Text>
        </View>
    );
}

// ---------------------------------------------------------------
// Sütunlar
// ---------------------------------------------------------------

const ARRIVED_COLUMNS: Column[] = [
    { title: "#", width: "3%" },
    { title: "Ad soyad", width: "13%" },
    { title: "Firma", width: "10%" },
    { title: "Telefon", width: "9.5%" },
    { title: "Ziyaret edilen", width: "12%" },
    { title: "Amaç", width: "8%" },
    { title: "Yer", width: "8%" },
    { title: "Ön kayıt", width: "5.5%" },
    { title: "Giriş", width: "5%" },
    { title: "Çıkış", width: "6.5%" },
    { title: "Süre", width: "6.5%" },
    { title: "Kart", width: "4.5%" },
    { title: "Not" },
];

const MISSED_COLUMNS: Column[] = [
    { title: "Ad soyad", width: "15%" },
    { title: "Yanındakiler", width: "12%" },
    { title: "Firma", width: "11%" },
    { title: "Telefon", width: "9%" },
    { title: "Ziyaret edilen", width: "12%" },
    { title: "Amaç", width: "8%" },
    { title: "Yer", width: "8%" },
    { title: "Beklenen", width: "6%" },
    { title: "Durum", width: "7%" },
    { title: "Not" },
];

const CANCELLED_COLUMNS: Column[] = [
    { title: "Ad soyad", width: "17%" },
    { title: "Firma", width: "14%" },
    { title: "Ziyaret edilen", width: "15%" },
    { title: "Amaç", width: "11%" },
    { title: "Yer", width: "11%" },
    { title: "Beklenen", width: "7%" },
    { title: "İptal saati", width: "8%" },
    { title: "Not" },
];

function hostCell(v: Visit): Cell {
    return { text: personName(v.host), sub: v.host.team ?? undefined };
}

function checkOutCell(v: Visit): Cell {
    const text = checkOutText(v);
    if (v.status === "CHECKED_IN") return { text, color: C.green, bg: C.greenSoft, bold: true };
    if (v.checkedOutAutomatically) return { text, color: C.amber };
    return text;
}

function arrivedRows(arrived: Visit[]): Cell[][] {
    const rows: Cell[][] = [];
    arrived.forEach((v, index) => {
        rows.push([
            { text: String(index + 1), color: C.muted },
            { text: v.visitorName, bold: true },
            dash(v.company),
            dash(formatPhone(v.phone)),
            hostCell(v),
            v.purpose.name,
            place(v),
            { text: expectedText(v), color: C.muted },
            { text: v.checkedInAt ? visitTime(v.checkedInAt) : "-", bold: true },
            checkOutCell(v),
            durationText(stayMinutes(v)),
            dash(v.badgeNo),
            { text: v.note ?? "", color: C.muted },
        ]);
        for (const name of companionsOf(v)) {
            rows.push([
                "",
                { text: `${name} (${v.visitorName} ile)`, companion: true },
                { text: dash(v.company), color: C.muted },
                "",
                { text: personName(v.host), color: C.muted },
                "",
                { text: place(v), color: C.muted },
                "",
                "",
                "",
                "",
                "",
                "",
            ]);
        }
    });
    return rows;
}

// ---------------------------------------------------------------
// Belge
// ---------------------------------------------------------------

function VisitorDayDocument({ data }: { data: VisitorDayData }) {
    const { arrived, missed, cancelled } = data;
    const summary = daySummary(data);
    const printedAt = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
    const dateText = longDate(data.day);
    const missedColor = data.isPastDay ? C.red : C.amber;
    const missedSoft = data.isPastDay ? C.redSoft : C.amberSoft;

    return (
        <Document title={`Ziyaretçi listesi – ${dateText}`} language="tr">
            <Page size="A4" orientation="landscape" style={styles.page}>
                <View style={styles.footerLine} fixed />
                <Text style={styles.footerLeft} fixed>
                    Akkaş Kokpit · Ziyaretçi listesi · {dateText} · Oluşturma: {printedAt}
                </Text>
                <Text
                    style={styles.footerRight}
                    fixed
                    render={({ pageNumber, totalPages }) => `Sayfa ${pageNumber} / ${totalPages}`}
                />

                <View style={styles.band}>
                    {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, alt yok */}
                    <Image src="/brand/akkas-kokpit-logo-beyaz.png" style={styles.logo} />
                    <View style={styles.bandText}>
                        <Text style={styles.title}>Günlük ziyaretçi listesi</Text>
                        <Text style={styles.subtitle}>
                            {dateText}
                            {data.locationName ? ` · ${data.locationName}` : " · Tüm lokasyonlar"}
                        </Text>
                    </View>
                    <Text style={styles.bandRight}>Oluşturma{"\n"}{printedAt}</Text>
                </View>

                <View style={styles.stats}>
                    <Stat value={summary.people} label="Toplam kişi" color={C.navy} soft={C.navySoft} />
                    <Stat value={summary.visits} label="Ziyaret" color={C.navy} soft={C.navySoft} />
                    <Stat value={summary.inside} label="Hâlâ binada" color={C.green} soft={C.greenSoft} />
                    <Stat value={summary.left} label="Çıkış yaptı" color={C.gray} soft={C.graySoft} />
                    <Stat
                        value={summary.missed}
                        label={data.isPastDay ? "Gelmedi" : "Bekleniyor"}
                        color={missedColor}
                        soft={missedSoft}
                    />
                    <Stat value={summary.cancelled} label="İptal" color={C.gray} soft={C.graySoft} />
                </View>

                <SectionHead title="Gelen ziyaretçiler" count={arrived.length} color={C.navy} soft={C.navySoft} />
                {arrived.length === 0 ? (
                    <Text style={styles.empty}>Bu gün giriş yapan ziyaretçi yok.</Text>
                ) : (
                    <Table columns={ARRIVED_COLUMNS} rows={arrivedRows(arrived)} color={C.navy} />
                )}

                {missed.length > 0 && (
                    <View>
                        <SectionHead
                            title={data.isPastDay ? "Beklenip gelmeyenler" : "Henüz gelmeyen ön kayıtlar"}
                            count={missed.length}
                            color={missedColor}
                            soft={missedSoft}
                        />
                        <Table
                            columns={MISSED_COLUMNS}
                            color={missedColor}
                            rows={missed.map((v) => [
                                { text: v.visitorName, bold: true },
                                { text: companionsOf(v).join(", ") || "-", color: C.muted },
                                dash(v.company),
                                dash(formatPhone(v.phone)),
                                hostCell(v),
                                v.purpose.name,
                                place(v),
                                { text: expectedText(v), bold: true },
                                {
                                    text: data.isPastDay ? "Gelmedi" : "Bekleniyor",
                                    color: missedColor,
                                    bg: missedSoft,
                                    bold: true,
                                },
                                { text: v.note ?? "", color: C.muted },
                            ])}
                        />
                    </View>
                )}

                {cancelled.length > 0 && (
                    <View>
                        <SectionHead title="İptal edilenler" count={cancelled.length} color={C.gray} soft={C.graySoft} />
                        <Table
                            columns={CANCELLED_COLUMNS}
                            color={C.gray}
                            rows={cancelled.map((v) => [
                                { text: v.visitorName, bold: true },
                                dash(v.company),
                                hostCell(v),
                                v.purpose.name,
                                place(v),
                                expectedText(v),
                                v.cancelledAt ? visitTime(v.cancelledAt) : "-",
                                { text: v.note ?? "", color: C.muted },
                            ])}
                        />
                    </View>
                )}
            </Page>
        </Document>
    );
}

/**
 * Seçilen günün (YYYY-MM-DD) ziyaretçi listesini PDF olarak indirir.
 * Veri, Geçmiş ekranının kullandığı tarih aralığı sorgusundan gelir:
 * o gün giriş yapanlar + o gün beklenip giriş yapmamış kayıtlar.
 */
export async function downloadVisitorDayPdf(options: VisitorDayOptions) {
    const data = await loadVisitorDay(options);
    const blob = await pdf(<VisitorDayDocument data={data} />).toBlob();
    saveBlob(blob, `Ziyaretçi listesi ${options.day}.pdf`);
}