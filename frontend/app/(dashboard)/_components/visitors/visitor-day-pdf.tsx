import { Document, Font, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

import { fetchVisitHistory, personName, visitTime, type Visit } from "@/lib/visitors";

// ---------------------------------------------------------------
// Günlük ziyaretçi listesi (PDF). Seçilen günde giriş yapan herkes,
// yanındakiler ayrı satırda; altta o gün beklenip gelmeyen ön kayıtlar.
// Font: Türkçe karakterler için Noto Sans (frontend/public/fonts).
// ---------------------------------------------------------------

Font.register({
    family: "NotoSans",
    fonts: [
        { src: "/fonts/NotoSans-Regular.ttf" },
        { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
    ],
});

const RULE = "#5f5f5f";
const HEAD_BG = "#ececec";
const LINE = 0.75;

const styles = StyleSheet.create({
    page: {
        paddingTop: 36,
        paddingBottom: 50,
        paddingHorizontal: 32,
        fontFamily: "NotoSans",
        fontSize: 8.5,
        color: "#000000",
    },
    header: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-end",
        paddingBottom: 8,
        borderBottomWidth: 1.5,
        borderBottomColor: "#000000",
    },
    title: { fontSize: 16, fontWeight: 700 },
    subtitle: { fontSize: 10, marginTop: 2 },
    summary: { fontSize: 9, textAlign: "right" },
    sectionTitle: { fontSize: 10.5, fontWeight: 700, marginTop: 14, marginBottom: 5 },
    row: {
        flexDirection: "row",
        borderWidth: LINE,
        borderColor: RULE,
        marginTop: -LINE,
    },
    headRow: { backgroundColor: HEAD_BG },
    cell: {
        paddingVertical: 3.5,
        paddingHorizontal: 5,
        borderRightWidth: LINE,
        borderRightColor: RULE,
    },
    lastCell: { borderRightWidth: 0, flex: 1 },
    bold: { fontWeight: 700 },
    sub: { paddingLeft: 14, color: "#333333" },
    empty: { paddingVertical: 6, color: "#333333" },
    footerLeft: { position: "absolute", bottom: 24, left: 32, fontSize: 7.5, color: "#333333" },
    footerRight: {
        position: "absolute",
        bottom: 24,
        left: 32,
        right: 32,
        textAlign: "right",
        fontSize: 7.5,
        color: "#333333",
    },
});

type Column = { title: string; width: string };

const ARRIVED_COLUMNS: Column[] = [
    { title: "#", width: "4%" },
    { title: "Ad soyad", width: "19%" },
    { title: "Firma", width: "15%" },
    { title: "Ziyaret edilen", width: "15%" },
    { title: "Amaç", width: "12%" },
    { title: "Yer", width: "13%" },
    { title: "Giriş", width: "7%" },
    { title: "Çıkış", width: "8%" },
    { title: "Kart", width: "7%" },
];

const MISSED_COLUMNS: Column[] = [
    { title: "Ad soyad", width: "24%" },
    { title: "Firma", width: "20%" },
    { title: "Ziyaret edilen", width: "20%" },
    { title: "Amaç", width: "14%" },
    { title: "Beklenen saat", width: "11%" },
    { title: "Durum", width: "11%" },
];

function TableRow({ columns, values, head, subFirst }: {
    columns: Column[];
    values: string[];
    head?: boolean;
    subFirst?: number;
}) {
    return (
        <View style={head ? [styles.row, styles.headRow] : styles.row} wrap={false}>
            {columns.map((column, index) => {
                const last = index === columns.length - 1;
                return (
                    <View key={column.title} style={last ? [styles.cell, styles.lastCell] : [styles.cell, { width: column.width }]}>
                        <Text style={head ? styles.bold : index === subFirst ? styles.sub : {}}>{values[index] ?? ""}</Text>
                    </View>
                );
            })}
        </View>
    );
}

const dash = (value: string | null | undefined) => (value && value.trim() ? value : "-");

function place(v: Visit) {
    return v.room ? `${v.room.name}` : v.location.name;
}

function checkOutText(v: Visit) {
    if (v.checkedOutAt) return `${visitTime(v.checkedOutAt)}${v.checkedOutAutomatically ? " (oto)" : ""}`;
    return v.status === "CHECKED_IN" ? "Binada" : "-";
}

function longDate(day: string) {
    return new Intl.DateTimeFormat("tr-TR", {
        day: "numeric",
        month: "long",
        year: "numeric",
        weekday: "long",
        timeZone: "UTC",
    }).format(new Date(`${day}T00:00:00Z`));
}

type DayData = {
    day: string;
    isPastDay: boolean;
    locationName: string | null;
    arrived: Visit[];
    missed: Visit[];
};

function VisitorDayDocument({ data }: { data: DayData }) {
    const { arrived, missed } = data;
    const people = arrived.reduce((sum, v) => sum + Math.max(v.guestCount, 1 + v.companions.length), 0);
    const printedAt = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
    const dateText = longDate(data.day);

    let order = 0;
    const rows: { values: string[]; sub: boolean }[] = [];
    for (const v of arrived) {
        order += 1;
        rows.push({
            sub: false,
            values: [
                String(order),
                v.visitorName,
                dash(v.company),
                personName(v.host),
                v.purpose.name,
                place(v),
                v.checkedInAt ? visitTime(v.checkedInAt) : "-",
                checkOutText(v),
                dash(v.badgeNo),
            ],
        });
        const extras =
            v.companions.length > 0
                ? v.companions
                : v.guestCount > 1
                    ? [`+${v.guestCount - 1} kişi (adları girilmemiş)`]
                    : [];
        for (const name of extras) {
            rows.push({
                sub: true,
                values: ["", `${name} (${v.visitorName} ile)`, dash(v.company), personName(v.host), "", place(v), "", "", ""],
            });
        }
    }

    return (
        <Document title={`Ziyaretçi listesi – ${dateText}`} language="tr">
            <Page size="A4" orientation="landscape" style={styles.page}>
                <Text style={styles.footerLeft} fixed>
                    Akkaş Kokpit · Ziyaretçi listesi · {dateText} · Oluşturma: {printedAt}
                </Text>
                <Text
                    style={styles.footerRight}
                    fixed
                    render={({ pageNumber, totalPages }) => `Sayfa ${pageNumber} / ${totalPages}`}
                />

                <View style={styles.header}>
                    <View>
                        <Text style={styles.title}>Günlük ziyaretçi listesi</Text>
                        <Text style={styles.subtitle}>
                            {dateText}
                            {data.locationName ? ` · ${data.locationName}` : ""}
                        </Text>
                    </View>
                    <View>
                        <Text style={styles.summary}>
                            <Text style={styles.bold}>{people}</Text> kişi · {arrived.length} ziyaret
                        </Text>
                        {missed.length > 0 && (
                            <Text style={styles.summary}>
                                {missed.length} ön kayıt {data.isPastDay ? "gelmedi" : "bekleniyor"}
                            </Text>
                        )}
                    </View>
                </View>

                <Text style={styles.sectionTitle}>Gelen ziyaretçiler</Text>
                {rows.length === 0 ? (
                    <Text style={styles.empty}>Bu gün giriş yapan ziyaretçi yok.</Text>
                ) : (
                    <View>
                        <TableRow columns={ARRIVED_COLUMNS} values={ARRIVED_COLUMNS.map((c) => c.title)} head />
                        {rows.map((row, index) => (
                            <TableRow
                                key={index}
                                columns={ARRIVED_COLUMNS}
                                values={row.values}
                                subFirst={row.sub ? 1 : undefined}
                            />
                        ))}
                    </View>
                )}

                {missed.length > 0 && (
                    <View>
                        <Text style={styles.sectionTitle} minPresenceAhead={40}>
                            {data.isPastDay ? "Beklenip gelmeyenler" : "Henüz gelmeyen ön kayıtlar"}
                        </Text>
                        <TableRow columns={MISSED_COLUMNS} values={MISSED_COLUMNS.map((c) => c.title)} head />
                        {missed.map((v) => (
                            <TableRow
                                key={v.id}
                                columns={MISSED_COLUMNS}
                                values={[
                                    v.companions.length > 0 ? `${v.visitorName} (+${v.companions.length})` : v.visitorName,
                                    dash(v.company),
                                    personName(v.host),
                                    v.purpose.name,
                                    v.expectedAt ? visitTime(v.expectedAt) : "-",
                                    data.isPastDay ? "Gelmedi" : "Bekleniyor",
                                ]}
                            />
                        ))}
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
export async function downloadVisitorDayPdf(options: {
    day: string;
    today: string;
    locationId?: number;
    locationName?: string | null;
}) {
    const all = await fetchVisitHistory({ from: options.day, to: options.day });
    const list = options.locationId ? all.filter((v) => v.location.id === options.locationId) : all;

    const arrived = list
        .filter((v) => v.checkedInAt)
        .sort((a, b) => (a.checkedInAt ?? "").localeCompare(b.checkedInAt ?? ""));
    const missed = list
        .filter((v) => !v.checkedInAt && v.status === "EXPECTED")
        .sort((a, b) => (a.expectedAt ?? "").localeCompare(b.expectedAt ?? ""));

    const blob = await pdf(
        <VisitorDayDocument
            data={{
                day: options.day,
                isPastDay: options.day < options.today,
                locationName: options.locationName ?? null,
                arrived,
                missed,
            }}
        />,
    ).toBlob();

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Ziyaretçi listesi ${options.day}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}