"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CircleAlert,
  ClipboardCheck,
  Download,
  Gauge,
  Search,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { fetchCheckups, type CheckupListItem } from "@/lib/checkups";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------------------

const LOWERCASE_WORDS = new Set(["ve", "ile", "veya"]);

/** Listedeki gibi: "METAROLLER MAKİNA VE ..." → "Metaroller Makina ve ..." */
function toDisplayName(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .map((word, index) => {
      if (word.includes(".")) return word.toLocaleUpperCase("tr-TR");
      const lower = word.toLocaleLowerCase("tr-TR");
      if (index > 0 && LOWERCASE_WORDS.has(lower)) return lower;
      return lower.charAt(0).toLocaleUpperCase("tr-TR") + lower.slice(1);
    })
    .join(" ");
}

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatShortDate(value: string) {
  return new Date(value).toLocaleDateString("tr-TR");
}

function average(values: number[]) {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function fullName(person: { firstName: string; lastName: string }) {
  return `${person.firstName} ${person.lastName}`;
}

// ---------------------------------------------------------------------------
// Dönem seçimi (son güncelleme tarihine göre)
// ---------------------------------------------------------------------------

type Period = "today" | "week" | "month" | "all";

const PERIODS: { value: Period; label: string }[] = [
  { value: "today", label: "Bugün" },
  { value: "week", label: "Bu hafta" },
  { value: "month", label: "Bu ay" },
  { value: "all", label: "Tümü" },
];

function periodStart(period: Period): Date | null {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "today") return start;
  if (period === "week") {
    const day = (start.getDay() + 6) % 7; // Pazartesi = 0
    start.setDate(start.getDate() - day);
    return start;
  }
  if (period === "month") return new Date(now.getFullYear(), now.getMonth(), 1);
  return null;
}

const PERIOD_TEXT: Record<Period, string> = {
  today: "Bugün güncellenen",
  week: "Bu hafta güncellenen",
  month: "Bu ay güncellenen",
  all: "Toplam",
};

// ---------------------------------------------------------------------------
// Excel'e aktarma (Türkçe Excel'in doğrudan açtığı ; ayraçlı CSV)
// ---------------------------------------------------------------------------

function exportToExcel(rows: CheckupListItem[]) {
  const header = [
    "Firma adı",
    "NACE kodu",
    "Çalışan sayısı",
    "Görüşülen kişiler",
    "Görevleri",
    "Telefonlar",
    "E-postalar",
    "Form doluluğu (%)",
    "Formu dolduran",
    "Son güncelleme",
    "Güncelleyen",
  ];

  const lines = rows.map((item) => [
    item.companyName,
    item.naceCode ?? "",
    item.employeeCount ?? "",
    item.contactPersons.map((person) => person.fullName).join(" | "),
    item.contactPersons.map((person) => person.role).join(" | "),
    item.contactPersons.map((person) => person.phone).join(" | "),
    item.contactPersons.map((person) => person.email).join(" | "),
    item.completionPercent,
    fullName(item.createdBy),
    formatShortDate(item.updatedAt),
    fullName(item.updatedBy),
  ]);
  const escape = (value: string | number) =>
    `"${String(value).replace(/"/g, '""')}"`;
  const csv = [header, ...lines]
    .map((line) => line.map(escape).join(";"))
    .join("\r\n");

  // Başa eklenen BOM sayesinde Excel Türkçe karakterleri doğru gösterir
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `tesvik-checkup-raporu-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Ekran
// ---------------------------------------------------------------------------

const COMPLETION_BANDS = [
  { label: "%0 – 24", min: 0, max: 24 },
  { label: "%25 – 49", min: 25, max: 49 },
  { label: "%50 – 74", min: 50, max: 74 },
  { label: "%75 – 100", min: 75, max: 100 },
];

export function CheckupReportScreen() {
  const router = useRouter();
  const [checkups, setCheckups] = useState<CheckupListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("all");
  const [search, setSearch] = useState("");
  const [creatorId, setCreatorId] = useState<number | "all">("all");

  const load = useCallback(async () => {
    try {
      setCheckups(await fetchCheckups());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Veriler yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Seçilen döneme giren kayıtlar (özet kutuları ve paneller bunu kullanır)
  const inPeriod = useMemo(() => {
    const start = periodStart(period);
    if (!start) return checkups;
    return checkups.filter((item) => new Date(item.updatedAt) >= start);
  }, [checkups, period]);

  // Tablo ve Excel: döneme ek olarak arama ve kişi filtresi
 const tableRows = useMemo(() => {
  const query = toSearchText(search);

  return inPeriod
    .filter((item) => {
      if (creatorId !== "all" && item.createdBy.id !== creatorId) {
        return false;
      }

      if (!query) return true;

      return [
        item.companyName,
        item.naceCode ?? "",
        ...item.contactPersons.flatMap((person) => [
          person.fullName,
          person.role,
          person.phone,
          person.email,
        ]),
      ].some((text) => toSearchText(text).includes(query));
    })
    .sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() -
        new Date(a.updatedAt).getTime(),
    );
}, [inPeriod, search, creatorId]);

  const creatorOptions = useMemo(() => {
    const map = new Map<number, string>();
    checkups.forEach((item) =>
      map.set(item.createdBy.id, fullName(item.createdBy)),
    );
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) =>
      a.name.localeCompare(b.name, "tr"),
    );
  }, [checkups]);

  const stats = useMemo(() => {
    const completions = inPeriod.map((item) => item.completionPercent);

    const bands = COMPLETION_BANDS.map((band) => ({
      ...band,
      count: inPeriod.filter(
        (item) =>
          item.completionPercent >= band.min &&
          item.completionPercent <= band.max,
      ).length,
    }));

    const creatorMap = new Map<
      number,
      { name: string; count: number; completions: number[] }
    >();
    inPeriod.forEach((item) => {
      const entry = creatorMap.get(item.createdBy.id) ?? {
        name: fullName(item.createdBy),
        count: 0,
        completions: [],
      };
      entry.count += 1;
      entry.completions.push(item.completionPercent);
      creatorMap.set(item.createdBy.id, entry);
    });
    const creators = Array.from(creatorMap.values())
      .map((c) => ({ ...c, average: average(c.completions) }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"));

    return {
      total: inPeriod.length,
      averageCompletion: average(completions),
      highlyComplete: completions.filter((v) => v >= 75).length,
      bands,
      creators,
      missing: [
        {
          label: "NACE kodu girilmemiş",
          count: inPeriod.filter((item) => !item.naceCode).length,
        },
        {
          label: "Çalışan sayısı girilmemiş",
          count: inPeriod.filter((item) => item.employeeCount == null).length,
        },
        {
          label: "Görüşülen kişi bilgisi eksik",
          count: inPeriod.filter(
            (item) =>
              item.contactPersons.length === 0 ||
              item.contactPersons.some(
                (person) =>
                  !person.fullName.trim() ||
                  !person.role.trim() ||
                  !person.phone.trim() ||
                  !person.email.trim(),
              ),
          ).length,
        },
      ],
    };
  }, [inPeriod]);

  const maxBand = Math.max(1, ...stats.bands.map((band) => band.count));

  return (
    <div className="flex flex-col gap-6">
      {/* Başlık, dönem seçimi ve Excel */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Teşvik Check-Up raporu
          </h1>
          <p className="text-sm text-muted-foreground">
            {PERIOD_TEXT[period]} {stats.total} firma, {stats.creators.length}{" "}
            kişi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Dönem"
            className="flex rounded-lg border border-border bg-card p-1"
          >
            {PERIODS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setPeriod(option.value)}
                aria-pressed={period === option.value}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs transition-colors",
                  period === option.value
                    ? "bg-secondary font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <Button
            onClick={() => exportToExcel(tableRows)}
            disabled={tableRows.length === 0}
            className="h-10 gap-2"
          >
            <Download className="size-4" aria-hidden />
            Excel&apos;e aktar
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{error}</span>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
          Rapor hazırlanıyor...
        </div>
      ) : (
        <>
          {/* Özet kutuları */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={Building2}
              label={period === "all" ? "Kayıtlı firma" : PERIOD_TEXT[period]}
              value={String(stats.total)}
            />
            <StatCard
              icon={Gauge}
              label="Ortalama form doluluğu"
              value={`%${stats.averageCompletion}`}
              progress={stats.averageCompletion}
            />
            <StatCard
              icon={ClipboardCheck}
              label="%75 ve üzeri dolu"
              value={String(stats.highlyComplete)}
              hint={`${stats.total} firmadan`}
            />
            <StatCard
              icon={Users}
              label="Formu dolduran kişi"
              value={String(stats.creators.length)}
            />
          </div>

          {stats.total > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Panel title="Form doluluğu dağılımı">
                <div className="flex flex-col gap-3.5">
                  {stats.bands.map((band) => (
                    <div key={band.label} className="flex items-center gap-3">
                      <span className="w-[72px] shrink-0 text-xs tabular-nums text-muted-foreground">
                        {band.label}
                      </span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-secondary">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{
                            width: `${(band.count / maxBand) * 100}%`,
                          }}
                        />
                      </div>
                      <span className="w-6 shrink-0 text-right text-sm tabular-nums">
                        {band.count}
                      </span>
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel title="Eksik bilgiler">
                <ul className="flex flex-col divide-y divide-secondary">
                  {stats.missing.map((row) => (
                    <li
                      key={row.label}
                      className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <span className="text-sm text-muted-foreground">
                        {row.label}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums",
                          row.count > 0
                            ? "bg-warning-muted text-warning"
                            : "bg-secondary text-muted-foreground",
                        )}
                      >
                        {row.count} firma
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel title="Formu dolduranlar">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-subtle">
                      <th scope="col" className="pb-2 font-medium">
                        Kişi
                      </th>
                      <th scope="col" className="pb-2 text-center font-medium">
                        Firma
                      </th>
                      <th scope="col" className="pb-2 text-right font-medium">
                        Ort.
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.creators.map((creator) => (
                      <tr
                        key={creator.name}
                        className="border-t border-secondary"
                      >
                        <td className="py-2">{creator.name}</td>
                        <td className="py-2 text-center tabular-nums text-muted-foreground">
                          {creator.count}
                        </td>
                        <td className="py-2 text-right tabular-nums text-muted-foreground">
                          %{creator.average}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            </div>
          )}

          {/* Arama + kişi filtresi */}
          <div className="flex flex-wrap gap-2.5">
            <div className="flex h-11 min-w-[240px] flex-1 items-center gap-2.5 rounded-lg border border-input bg-popover px-3.5">
              <Search className="size-4 text-subtle" aria-hidden />
              <label htmlFor="report-search" className="sr-only">
                Firma, kişi, telefon veya NACE kodu ara
              </label>
              <input
                id="report-search"
                type="search"
                placeholder="Firma, kişi, telefon veya NACE kodu ara"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
              />
            </div>
            <label htmlFor="report-creator" className="sr-only">
              Formu dolduran kişiye göre filtrele
            </label>
            <select
              id="report-creator"
              value={creatorId}
              onChange={(event) =>
                setCreatorId(
                  event.target.value === "all"
                    ? "all"
                    : Number(event.target.value),
                )
              }
              className="h-11 min-w-[200px] rounded-lg border border-input bg-popover px-3 text-sm"
            >
              <option value="all">Formu dolduran: Tümü</option>
              {creatorOptions.map((creator) => (
                <option key={creator.id} value={creator.id}>
                  {creator.name}
                </option>
              ))}
            </select>
          </div>

          {/* Firma tablosu */}
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-subtle">
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Firma
                  </th>
                  <th
                    scope="col"
                    className="w-[90px] border-b border-border px-[18px] py-3.5 text-center font-medium"
                  >
                    Çalışan
                  </th>
                  <th
                    scope="col"
                    className="w-[150px] border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Form doluluğu
                  </th>
                  <th
                    scope="col"
                    className="w-[180px] border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Formu dolduran
                  </th>
                  <th
                    scope="col"
                    className="w-[150px] border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Son güncelleme
                  </th>
                </tr>
              </thead>
              <tbody>
                {tableRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-[18px] py-10 text-center text-muted-foreground"
                    >
                      {inPeriod.length === 0
                        ? "Bu dönemde güncellenen firma yok."
                        : "Arama ya da filtreye uygun firma bulunamadı."}
                    </td>
                  </tr>
                ) : (
                  tableRows.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => router.push(`/checkup/${item.id}`)}
                      className="cursor-pointer border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/60"
                    >
                      <td className="px-[18px] py-3">
                        <div className="flex min-w-[240px] flex-col gap-0.5">
                          <span
                            className="line-clamp-2 font-medium"
                            title={item.companyName}
                          >
                            {toDisplayName(item.companyName)}
                          </span>
                          <span className="text-xs text-subtle">
                            {item.naceCode
                              ? `NACE ${item.naceCode}`
                              : "NACE kodu girilmedi"}
                          </span>
                        </div>
                      </td>
                      <td className="px-[18px] py-3 text-center tabular-nums text-muted-foreground">
                        {item.employeeCount ?? "—"}
                      </td>
                      <td className="px-[18px] py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${item.completionPercent}%` }}
                            />
                          </div>
                          <span className="text-xs tabular-nums text-muted-foreground">
                            %{item.completionPercent}
                          </span>
                        </div>
                      </td>
                      <td className="px-[18px] py-3 text-muted-foreground">
                        {fullName(item.createdBy)}
                      </td>
                      <td className="whitespace-nowrap px-[18px] py-3">
                        {formatDate(item.updatedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  progress,
}: {
  icon: typeof Building2;
  label: string;
  value: string;
  hint?: string;
  progress?: number;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
      <div className="flex items-center gap-2 text-xs text-subtle">
        <Icon className="size-4" aria-hidden />
        {label}
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-[28px] font-semibold tabular-nums tracking-tight">
          {value}
        </span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {progress !== undefined && (
        <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}
