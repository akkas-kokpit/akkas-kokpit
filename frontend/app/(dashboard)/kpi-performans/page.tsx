import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Gauge,
  Handshake,
  Lock,
  Medal,
  Target,
  Timer,
  TrendingUp,
  UserCheck,
  Users,
} from "lucide-react";

// ------------------------------------------------------------------
// DEMO: Bu sayfadaki tüm veriler örnek amaçlıdır, backend'e bağlı değildir.
// ------------------------------------------------------------------

const fmt = (value: number, digits = 1) =>
  value.toLocaleString("tr-TR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

type Band = { min: number; label: string; className: string; bar: string };

const BANDS: Band[] = [
  {
    min: 90,
    label: "Mükemmel",
    className:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
    bar: "bg-emerald-500",
  },
  {
    min: 75,
    label: "İyi",
    className: "bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
    bar: "bg-teal-600",
  },
  {
    min: 60,
    label: "Gelişmeli",
    className:
      "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
    bar: "bg-amber-500",
  },
  {
    min: 0,
    label: "Yetersiz",
    className: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300",
    bar: "bg-red-500",
  },
];

const bandOf = (score: number) =>
  BANDS.find((band) => score >= band.min) ?? BANDS[BANDS.length - 1];

// Kategori puanları ve ağırlıkları (örnek)
const categories = [
  { name: "ÇSYS / Mesai Takibi", score: 94, weight: 30, icon: Timer },
  { name: "Günlük Rapor", score: 88, weight: 20, icon: FileText },
  { name: "Teşvik Check-Up", score: 85, weight: 15, icon: ClipboardCheck },
  { name: "Müşteri Ziyaretleri", score: 82, weight: 20, icon: UserCheck },
  { name: "Teklifler", score: 71, weight: 15, icon: Handshake },
];

const totalWeight = categories.reduce((sum, c) => sum + c.weight, 0);
const overallScore =
  categories.reduce((sum, c) => sum + c.score * c.weight, 0) / totalWeight;

const TARGET_SCORE = 80;

// Kriter bazlı örnek karne
type Criterion = {
  name: string;
  category: string;
  unit: "%" | "dk" | "gün" | "adet";
  direction: "up" | "down";
  target: number;
  actual: number;
  weight: number;
};

const criteria: Criterion[] = [
  { name: "Mesai Tamamlama Oranı", category: "Mesai", unit: "%", direction: "up", target: 95, actual: 93.2, weight: 15 },
  { name: "Eksik Çalışma Süresi", category: "Mesai", unit: "dk", direction: "down", target: 120, actual: 145, weight: 5 },
  { name: "Mesaiye Katılım Oranı", category: "Mesai", unit: "%", direction: "up", target: 98, actual: 100, weight: 10 },
  { name: "Günlük Rapor Gönderme Oranı", category: "Günlük Rapor", unit: "%", direction: "up", target: 100, actual: 90.5, weight: 15 },
  { name: "Gönderilmeyen Günlük Rapor", category: "Günlük Rapor", unit: "gün", direction: "down", target: 1, actual: 2, weight: 5 },
  { name: "Oluşturulan Check-Up Formu", category: "Check-Up", unit: "adet", direction: "up", target: 20, actual: 17, weight: 15 },
  { name: "Yüz Yüze Müşteri Görüşmesi", category: "Ziyaret", unit: "adet", direction: "up", target: 12, actual: 10, weight: 10 },
  { name: "Gönderilen Müşteri Ziyaret Raporu", category: "Ziyaret", unit: "adet", direction: "up", target: 15, actual: 12, weight: 10 },
  { name: "Hazırlanan Teklif", category: "Teklif", unit: "adet", direction: "up", target: 14, actual: 10, weight: 15 },
];

const criterionScore = (c: Criterion) => {
  const raw =
    c.direction === "up"
      ? (c.actual / c.target) * 100
      : c.actual <= c.target
        ? 100
        : (c.target / c.actual) * 100;
  return Math.max(0, Math.min(100, raw));
};

const formatValue = (value: number, unit: Criterion["unit"]) =>
  unit === "%"
    ? `%${fmt(value, value % 1 === 0 ? 0 : 1)}`
    : `${fmt(value, 0)} ${unit}`;

// Son 6 ay genel puan (örnek)
const trend = [
  { month: "Tem", score: 79.2 },
  { month: "Ağu", score: 81.5 },
  { month: "Eyl", score: 80.1 },
  { month: "Eki", score: 83.7 },
  { month: "Kas", score: 85.0 },
  { month: "Ara", score: overallScore },
];

// Örnek personel sıralaması (gerçek kişiler değildir)
const ranking = [
  { name: "Örnek Personel 1", department: "Satış", score: 95.8, delta: 2.1 },
  { name: "Örnek Personel 2", department: "Teşvik", score: 92.4, delta: 0.8 },
  { name: "Örnek Personel 3", department: "OSGB", score: 89.1, delta: -1.2 },
  { name: "Örnek Personel 4", department: "Satış", score: 86.7, delta: 3.4 },
  { name: "Örnek Personel 5", department: "Muhasebe", score: 72.3, delta: -4.5 },
];

const departments = [
  { name: "Satış", score: 88.6, people: 9 },
  { name: "Teşvik", score: 86.9, people: 12 },
  { name: "OSGB", score: 84.2, people: 14 },
  { name: "Muhasebe", score: 79.5, people: 7 },
];

const periods = [
  { name: "Aralık 2026", range: "01.12 – 31.12", status: "OPEN" as const },
  { name: "Kasım 2026", range: "01.11 – 30.11", status: "CLOSED" as const },
  { name: "Ekim 2026", range: "01.10 – 31.10", status: "LOCKED" as const },
  { name: "Eylül 2026", range: "01.09 – 30.09", status: "LOCKED" as const },
];

const PERIOD_STATUS = {
  OPEN: {
    label: "Açık",
    icon: Timer,
    className: "bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
  },
  CLOSED: {
    label: "Kapandı · Onay bekliyor",
    icon: CheckCircle2,
    className:
      "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  },
  LOCKED: {
    label: "Kilitli",
    icon: Lock,
    className: "bg-muted text-muted-foreground",
  },
};

const sections = [
  { name: "Performansım", desc: "Kişisel karne ve hedefler", icon: ClipboardList },
  { name: "Personel Performansı", desc: "Ekip bazlı puanlar", icon: Users },
  { name: "Departman Performansı", desc: "Birim karşılaştırmaları", icon: Building2 },
  { name: "Hedef ve KPI Yönetimi", desc: "Hedef, ağırlık ve atamalar", icon: Target },
  { name: "Performans Takvimi", desc: "Dönem açma, kapama, kilit", icon: CalendarDays },
  { name: "Performans Raporları", desc: "Excel / PDF dışa aktarım", icon: FileSpreadsheet },
];

// ------------------------------------------------------------------

function ScoreRing({ score }: { score: number }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);
  const targetAngle = (TARGET_SCORE / 100) * 360 - 90;
  const tx = 60 + radius * Math.cos((targetAngle * Math.PI) / 180);
  const ty = 60 + radius * Math.sin((targetAngle * Math.PI) / 180);

  return (
    <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0">
      <circle cx="60" cy="60" r={radius} fill="none" strokeWidth="10" className="stroke-muted" />
      <circle
        cx="60"
        cy="60"
        r={radius}
        fill="none"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 60 60)"
        className="stroke-teal-600"
      />
      <circle cx={tx} cy={ty} r="4" className="fill-background stroke-foreground" strokeWidth="2">
        <title>Hedef: {TARGET_SCORE}</title>
      </circle>
      <text x="60" y="58" textAnchor="middle" className="fill-foreground text-[22px] font-semibold">
        {fmt(score)}
      </text>
      <text x="60" y="76" textAnchor="middle" className="fill-muted-foreground text-[9px]">
        / 100 puan
      </text>
    </svg>
  );
}

function TrendChart() {
  const width = 320;
  const height = 140;
  const pad = { top: 12, right: 12, bottom: 24, left: 28 };
  const min = 70;
  const max = 100;
  const x = (i: number) =>
    pad.left + (i * (width - pad.left - pad.right)) / (trend.length - 1);
  const y = (v: number) =>
    pad.top + ((max - v) * (height - pad.top - pad.bottom)) / (max - min);

  const line = trend.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.score)}`).join(" ");
  const area = `${line} L${x(trend.length - 1)},${y(min)} L${x(0)},${y(min)} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full">
      {[70, 80, 90, 100].map((v) => (
        <g key={v}>
          <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth="1" />
          <text x={pad.left - 6} y={y(v) + 3} textAnchor="end" className="fill-muted-foreground text-[9px]">
            {v}
          </text>
        </g>
      ))}
      <line
        x1={pad.left}
        x2={width - pad.right}
        y1={y(TARGET_SCORE)}
        y2={y(TARGET_SCORE)}
        strokeDasharray="4 3"
        strokeWidth="1.5"
        className="stroke-red-500"
      />
      <path d={area} className="fill-teal-600/10" />
      <path d={line} fill="none" strokeWidth="2.5" strokeLinejoin="round" className="stroke-teal-600" />
      {trend.map((p, i) => (
        <g key={p.month}>
          <circle cx={x(i)} cy={y(p.score)} r="3.5" className="fill-background stroke-teal-600" strokeWidth="2">
            <title>
              {p.month}: {fmt(p.score)}
            </title>
          </circle>
          <text x={x(i)} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[9px]">
            {p.month}
          </text>
        </g>
      ))}
    </svg>
  );
}

function BandChip({ score }: { score: number }) {
  const band = bandOf(score);
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${band.className}`}>
      {band.label}
    </span>
  );
}

function Delta({ value }: { value: number }) {
  const up = value >= 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-medium ${
        up ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
      }`}
    >
      <Icon className="h-3 w-3" />
      {fmt(Math.abs(value))}
    </span>
  );
}

const cardClass = "rounded-xl border bg-card p-5 shadow-sm";

// ------------------------------------------------------------------

export default function KpiPerformancePage() {
  const lastMonth = trend[trend.length - 2].score;
  const reachedTarget = Math.round((30 / 42) * 100);

  const stats = [
    { label: "Değerlendirilen Personel", value: "42", hint: "6 kişi inceleme bekliyor", icon: Users },
    { label: "Hedefe Ulaşan", value: `%${reachedTarget}`, hint: `Hedef puan ≥ ${TARGET_SCORE}`, icon: Target },
    { label: "Aktif KPI Kriteri", value: "15", hint: "5 kategori", icon: Gauge },
  ];

  return (
    <div className="space-y-5 p-4 md:p-6">
      {/* Başlık */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">KPI ve Performans</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Personel performans değerlendirme sistemi
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium">
            <CalendarDays className="h-3.5 w-3.5 text-teal-600" />
            Aralık 2026 · Açık dönem
          </span>
          <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-bold tracking-wide text-white">
            DEMO
          </span>
        </div>
      </div>

      {/* Uyarı */}
      <div
        role="alert"
        className="flex items-start gap-3 rounded-lg border border-red-700 bg-red-600 p-3.5 text-sm text-white shadow-sm dark:border-red-800 dark:bg-red-700"
      >
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Bu modül geliştirme aşamasındadır.</p>
          <p className="text-red-50">Gösterilen tüm veriler örnek amaçlıdır.</p>
        </div>
      </div>

      {/* Genel puan + özet kartlar */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)]">
        <div className={`${cardClass} flex items-center gap-5`}>
          <ScoreRing score={overallScore} />
          <div className="min-w-0 space-y-2">
            <p className="text-xs text-muted-foreground">Genel Performans Puanı</p>
            <div className="flex flex-wrap items-center gap-2">
              <BandChip score={overallScore} />
              <Delta value={overallScore - lastMonth} />
              <span className="text-xs text-muted-foreground">geçen aya göre</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Kategori puanlarının ağırlıklı ortalaması. Hedef puan:{" "}
              <span className="font-semibold text-foreground">{TARGET_SCORE}</span>
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {stats.map((item) => (
            <div key={item.label} className="rounded-xl border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">{item.label}</p>
                <item.icon className="h-5 w-5 text-teal-600" />
              </div>
              <p className="mt-3 text-3xl font-semibold">{item.value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.hint}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Kategori dağılımı + trend */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className={cardClass}>
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-base font-semibold">Kategori Bazlı Performans</h2>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="inline-block h-3 w-0.5 bg-red-500" /> Hedef {TARGET_SCORE}
            </span>
          </div>
          <div className="space-y-4">
            {categories.map((item) => {
              const band = bandOf(item.score);
              return (
                <div key={item.name}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2">
                      <item.icon className="h-4 w-4 text-muted-foreground" />
                      {item.name}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-muted-foreground">Ağırlık %{item.weight}</span>
                      <span className="w-8 text-right font-semibold">{item.score}</span>
                    </span>
                  </div>
                  <div className="relative h-2.5 rounded-full bg-muted">
                    <div className={`h-full rounded-full ${band.bar}`} style={{ width: `${item.score}%` }} />
                    <div
                      className="absolute -top-1 h-4.5 w-0.5 bg-red-500"
                      style={{ left: `${TARGET_SCORE}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className={cardClass}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Son 6 Ay</h2>
            <TrendingUp className="h-5 w-5 text-teal-600" />
          </div>
          <TrendChart />
          <p className="mt-2 text-xs text-muted-foreground">
            Kesikli kırmızı çizgi hedef puanı gösterir.
          </p>
        </div>
      </div>

      {/* KPI karnesi */}
      <div className={cardClass}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Örnek KPI Karnesi</h2>
            <p className="text-xs text-muted-foreground">
              Hedef / gerçekleşen karşılaştırması ve kriter puanları
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <ArrowUp className="h-3 w-3" /> Yüksek iyi
            </span>
            <span className="flex items-center gap-1">
              <ArrowDown className="h-3 w-3" /> Düşük iyi
            </span>
          </div>
        </div>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-5 py-2 font-medium">Kriter</th>
                <th className="px-3 py-2 font-medium">Kategori</th>
                <th className="px-3 py-2 text-right font-medium">Hedef</th>
                <th className="px-3 py-2 text-right font-medium">Gerçekleşen</th>
                <th className="px-3 py-2 text-right font-medium">Ağırlık</th>
                <th className="w-48 px-5 py-2 font-medium">Puan</th>
              </tr>
            </thead>
            <tbody>
              {criteria.map((c) => {
                const score = criterionScore(c);
                const band = bandOf(score);
                const DirIcon = c.direction === "up" ? ArrowUp : ArrowDown;
                return (
                  <tr key={c.name} className="border-b last:border-0">
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-1.5 font-medium">
                        <DirIcon className="h-3.5 w-3.5 text-muted-foreground" />
                        {c.name}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">{c.category}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatValue(c.target, c.unit)}</td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                      {formatValue(c.actual, c.unit)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">%{c.weight}</td>
                    <td className="px-5 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 rounded-full bg-muted">
                          <div className={`h-full rounded-full ${band.bar}`} style={{ width: `${score}%` }} />
                        </div>
                        <span className="w-10 text-right font-semibold tabular-nums">{fmt(score, 0)}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sıralama + departman + dönemler */}
      <div className="grid gap-3 xl:grid-cols-3">
        <div className={cardClass}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold">Personel Sıralaması</h2>
            <Medal className="h-5 w-5 text-teal-600" />
          </div>
          <ol className="space-y-3">
            {ranking.map((person, i) => (
              <li key={person.name} className="flex items-center gap-3">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    i === 0
                      ? "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{person.name}</p>
                  <p className="text-xs text-muted-foreground">{person.department}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold tabular-nums">{fmt(person.score)}</p>
                  <Delta value={person.delta} />
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className={cardClass}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold">Departman Ortalamaları</h2>
            <Building2 className="h-5 w-5 text-teal-600" />
          </div>
          <div className="space-y-4">
            {departments.map((d) => (
              <div key={d.name}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span>
                    {d.name}{" "}
                    <span className="text-xs text-muted-foreground">· {d.people} kişi</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <BandChip score={d.score} />
                    <span className="font-semibold tabular-nums">{fmt(d.score)}</span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-muted">
                  <div className={`h-full rounded-full ${bandOf(d.score).bar}`} style={{ width: `${d.score}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-1.5 border-t pt-4">
            {BANDS.map((band, i) => (
              <span key={band.label} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${band.className}`}>
                {band.label} {i === 0 ? `${band.min}+` : `${band.min}–${BANDS[i - 1].min - 1}`}
              </span>
            ))}
          </div>
        </div>

        <div className={cardClass}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold">Değerlendirme Dönemleri</h2>
            <CalendarDays className="h-5 w-5 text-teal-600" />
          </div>
          <ul className="space-y-2.5">
            {periods.map((p) => {
              const status = PERIOD_STATUS[p.status];
              return (
                <li key={p.name} className="flex items-center justify-between gap-2 rounded-lg border p-3">
                  <div>
                    <p className="text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">{p.range}</p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.className}`}
                  >
                    <status.icon className="h-3 w-3" />
                    {status.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Yönetim modülleri */}
      <h2 className="text-base font-semibold">Performans Yönetimi</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {sections.map((item) => (
          <div key={item.name} className="flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm">
            <div className="rounded-lg bg-teal-50 p-3 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300">
              <item.icon className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{item.name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{item.desc}</p>
            </div>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
              Yakında
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
