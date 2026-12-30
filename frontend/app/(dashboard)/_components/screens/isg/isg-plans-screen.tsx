"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileDown,
  FileSpreadsheet,
  LoaderCircle,
  Search,
} from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  downloadIsgExcel,
  downloadIsgPdf,
  fetchIsgFirmsOverview,
  fetchIsgOverview,
  type IsgFirmOverviewRow,
  type IsgOverviewRow,
} from "@/lib/isg";
import { cn } from "@/lib/utils";

import { ISG_CARD_TABLE, ISG_ZOOM_CLASS } from "./isg-shared";

/**
 * İSG → Plan Takibi (yönetici). Tek satırlık özet, sayılı durum çipleri
 * (basınca liste süzülür), iki görünüm: uzmanlar ve firmalar.
 */

function istanbulMonth(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" })
    .format(new Date())
    .slice(0, 7);
}

function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + delta, 1))
    .toISOString()
    .slice(0, 7);
}

function monthTitle(month: string): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1, 1)).toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function shortDate(value: string): string {
  return `${value.slice(8, 10)}.${value.slice(5, 7)}`;
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}

const errorMessage = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Bir hata oluştu, tekrar deneyin.";

type View = "uzmanlar" | "firmalar";

export function IsgPlansScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { toasts, showToast, dismissToast } = useToasts();

  const current = istanbulMonth();
  const monthParam = params.get("ay");
  const month =
    monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)
      ? monthParam
      : current;
  const view: View =
    params.get("gorunum") === "firmalar" ? "firmalar" : "uzmanlar";

  const [experts, setExperts] = useState<{
    month: string;
    rows: IsgOverviewRow[];
    error: string | null;
  } | null>(null);
  const [firms, setFirms] = useState<{
    month: string;
    rows: IsgFirmOverviewRow[];
    error: string | null;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchIsgOverview(month)
      .then(
        (data) =>
          !cancelled && setExperts({ month, rows: data.rows, error: null }),
      )
      .catch(
        (err) =>
          !cancelled &&
          setExperts({ month, rows: [], error: errorMessage(err) }),
      );
    fetchIsgFirmsOverview(month)
      .then(
        (data) =>
          !cancelled && setFirms({ month, rows: data.rows, error: null }),
      )
      .catch(
        (err) =>
          !cancelled && setFirms({ month, rows: [], error: errorMessage(err) }),
      );
    return () => {
      cancelled = true;
    };
  }, [month]);

  const expertRows = useMemo(
    () => (experts?.month === month ? experts.rows : []),
    [experts, month],
  );
  const firmRows = useMemo(
    () => (firms?.month === month ? firms.rows : []),
    [firms, month],
  );

  const setQuery = (changes: Record<string, string | null>) => {
    const query = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) query.delete(key);
      else query.set(key, value);
    }
    const text = query.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  };
  const setMonth = (next: string) =>
    setQuery({ ay: next === current ? null : next });

  const totals = useMemo(() => {
    const planned = expertRows.reduce((sum, row) => sum + row.plannedVisits, 0);
    const required = expertRows.reduce(
      (sum, row) => sum + row.requiredVisits,
      0,
    );
    const firms = expertRows.reduce((sum, row) => sum + row.activeFirms, 0);
    return {
      experts: expertRows.length,
      firms,
      // Firma bazında: bir firmaya iki kez gidilmesi eksik firmayı kapatmaz
      plannedFirms:
        firms - expertRows.reduce((sum, row) => sum + row.missingFirms, 0),
      planned,
      required,
    };
  }, [expertRows]);

  const error = view === "uzmanlar" ? experts?.error : firms?.error;
  const loading =
    view === "uzmanlar" ? experts?.month !== month : firms?.month !== month;

  return (
    <div className={cn(ISG_ZOOM_CLASS, "flex flex-col gap-2")}>
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {/* Tek satırlık özet + görünüm + ay */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-t-xl border border-border bg-card px-4 py-2.5">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight">
            Plan Takibi
            <span className="font-normal text-muted-foreground">
              {" "}
              · <span className="capitalize">{monthTitle(month)}</span>
            </span>
          </h1>
          <p className="text-xs text-muted-foreground">
            {totals.experts} uzman · {totals.plannedFirms}/{totals.firms} firma
            planlandı · {totals.planned} ziyaret planlandı
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Görünüm"
          className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-sm"
        >
          {(
            [
              ["uzmanlar", "Uzmanlar"],
              ["firmalar", "Firmalar"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={view === value}
              onClick={() =>
                setQuery({
                  gorunum: value === "uzmanlar" ? null : value,
                  durum: null,
                })
              }
              className={cn(
                "rounded-md px-3 py-1",
                view === value
                  ? "bg-background font-medium shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label="Önceki ay"
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <span className="min-w-28 text-center text-sm font-medium capitalize">
            {monthTitle(month)}
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Sonraki ay"
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
          {month !== current && (
            <Button variant="ghost" size="sm" onClick={() => setMonth(current)}>
              Bu ay
            </Button>
          )}
        </div>
      </header>

      {error ? (
        <p className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
          {error}
        </p>
      ) : loading ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Yükleniyor…
        </p>
      ) : view === "uzmanlar" ? (
        <ExpertsView
          rows={expertRows}
          month={month}
          current={current}
          filter={params.get("durum")}
          onFilter={(value) => setQuery({ durum: value })}
          onError={(message) => showToast({ kind: "error", title: message })}
        />
      ) : (
        <FirmsView
          rows={firmRows}
          month={month}
          current={current}
          filter={params.get("durum")}
          onFilter={(value) => setQuery({ durum: value })}
        />
      )}
    </div>
  );
}

/* ---------- Ortak parçalar ---------- */

/** Cari Borçlar'daki gibi sayılı durum çipi; basınca liste süzülür */
function FilterChip({
  active,
  dot,
  label,
  count,
  onClick,
}: {
  active: boolean;
  dot: string;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm",
        active
          ? "border-[#0b3b4c] bg-[#0b3b4c] font-medium text-white"
          : count
            ? "border-border bg-background font-medium hover:border-foreground/30"
            : "border-border bg-background text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "size-2 rounded-full",
          count || active ? dot : "bg-muted-foreground/30",
        )}
        aria-hidden
      />
      {label}
      <span className="tabular-nums">{count}</span>
    </button>
  );
}

/** Satır içi küçük rozet */
function Badge({
  tone,
  children,
  title,
}: {
  tone:
    "slate" | "green" | "amber" | "yellow" | "sky" | "orange" | "red" | "teal";
  children: React.ReactNode;
  title?: string;
}) {
  const tones = {
    slate: "bg-slate-700 text-white",
    green:
      "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
    amber: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
    yellow:
      "bg-yellow-100 text-yellow-900 dark:bg-yellow-900 dark:text-yellow-100",
    sky: "bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100",
    orange:
      "bg-orange-100 text-orange-900 dark:bg-orange-900 dark:text-orange-100",
    red: "bg-red-600 text-white",
    teal: "bg-teal-600 text-white",
  } as const;
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center rounded px-1.5 py-px text-[11px] leading-4 font-semibold whitespace-nowrap",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

/* ---------- Uzmanlar ---------- */

type ExpertFilter = "gonderilmedi" | "degisti" | "eksik" | "yeni";

function ExpertsView({
  rows,
  month,
  current,
  filter,
  onFilter,
  onError,
}: {
  rows: IsgOverviewRow[];
  month: string;
  current: string;
  filter: string | null;
  onFilter: (value: string | null) => void;
  onError: (message: string) => void;
}) {
  const [downloading, setDownloading] = useState<number | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState<number | null>(null);

  const tests: Record<ExpertFilter, (row: IsgOverviewRow) => boolean> = {
    gonderilmedi: (row) => !row.plan,
    degisti: (row) => !!row.plan?.changedAfterSubmit,
    eksik: (row) => row.missingFirms > 0,
    yeni: (row) => row.unseen,
  };
  const chips: { key: ExpertFilter; label: string; dot: string }[] = [
    { key: "yeni", label: "Yeni gönderilen", dot: "bg-teal-600" },
    { key: "gonderilmedi", label: "Plan gönderilmedi", dot: "bg-slate-500" },
    {
      key: "degisti",
      label: "Gönderildikten sonra değişti",
      dot: "bg-amber-500",
    },
    { key: "eksik", label: "Planı eksik", dot: "bg-orange-500" },
  ];
  const active = chips.find((chip) => chip.key === filter)?.key ?? null;
  const shown = active ? rows.filter(tests[active]) : rows;

  const download = async (expertId: number) => {
    setDownloading(expertId);
    try {
      await downloadIsgExcel(month, expertId);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setDownloading(null);
    }
  };
  const downloadPdf = async (expertId: number) => {
    setDownloadingPdf(expertId);
    try {
      await downloadIsgPdf(month, expertId);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setDownloadingPdf(null);
    }
  };
  const calendarHref = (expertId: number) =>
    `/isg/ziyaret-takvimi?${new URLSearchParams({
      ...(month !== current ? { ay: month } : {}),
      uzman: String(expertId),
    })}`;

  if (rows.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        İSG sayfası izni olan uzman yok. Yetkilendirme&apos;den uzmanlara İSG
        izinlerini verin.
      </p>
    );
  }

  return (
    <>
      <div className="-mt-2 flex flex-wrap items-center gap-2 rounded-b-xl border border-t-0 border-border bg-muted/20 px-4 py-2">
        <FilterChip
          active={!active}
          dot="bg-slate-700"
          label="Tümü"
          count={rows.length}
          onClick={() => onFilter(null)}
        />
        {chips.map((chip) => (
          <FilterChip
            key={chip.key}
            active={active === chip.key}
            dot={chip.dot}
            label={chip.label}
            count={rows.filter(tests[chip.key]).length}
            onClick={() => onFilter(active === chip.key ? null : chip.key)}
          />
        ))}
      </div>

      <div className="rounded-xl border border-border bg-card">
        <table
          className={cn(ISG_CARD_TABLE.table, "w-full table-fixed text-sm")}
        >
          <colgroup className="max-lg:hidden">
            <col />
            <col className="w-48" />
            <col className="w-36" />
            <col className="w-40" />
            <col className="w-64" />
          </colgroup>
          <thead className={ISG_CARD_TABLE.head}>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-4 py-2 font-medium">Uzman</th>
              <th className="px-2 py-2 font-medium">Firma planı</th>
              <th className="px-2 py-2 font-medium">Ziyaret</th>
              <th className="px-2 py-2 font-medium">Gidilen</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody className={ISG_CARD_TABLE.body}>
            {shown.map((row) => {
              // Çubuk firma bazında: her firma bu ay en az bir kez planlandı mı
              const plannedFirms = row.activeFirms - row.missingFirms;
              const ratio = row.activeFirms
                ? plannedFirms / row.activeFirms
                : 0;
              return (
                <tr
                  key={row.expert.id}
                  className={cn(
                    ISG_CARD_TABLE.row,
                    "border-b border-border last:border-0 hover:bg-muted/40",
                  )}
                >
                  <td
                    className={cn(
                      "px-4 py-2.5 align-top",
                      ISG_CARD_TABLE.title,
                    )}
                  >
                    <Link
                      href={calendarHref(row.expert.id)}
                      className="block truncate font-semibold uppercase hover:underline"
                    >
                      {row.expert.name}
                      {!row.expert.isActive && (
                        <span className="ml-2 text-xs font-normal normal-case text-muted-foreground">
                          (ayrıldı)
                        </span>
                      )}
                    </Link>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {!row.plan ? (
                        <Badge tone="slate">Plan gönderilmedi</Badge>
                      ) : row.plan.changedAfterSubmit ? (
                        <Badge tone="amber" title={row.plan.note ?? undefined}>
                          Gönderildi {formatDateTime(row.plan.submittedAt)} ·
                          sonra değişti
                        </Badge>
                      ) : (
                        <Badge tone="green" title={row.plan.note ?? undefined}>
                          Gönderildi {formatDateTime(row.plan.submittedAt)}
                        </Badge>
                      )}
                      {row.unseen && <Badge tone="teal">Yeni</Badge>}
                      {row.plan?.note && <Badge tone="slate">Not var</Badge>}
                      {row.missingFirms > 0 && (
                        <Badge tone="orange">
                          {row.missingFirms} firma planlanmadı
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td
                    data-label="Firma planı"
                    className={cn("px-2 py-2.5 align-top", ISG_CARD_TABLE.cell)}
                  >
                    {row.activeFirms === 0 ? (
                      <span className="text-sm font-medium text-amber-700 dark:text-amber-300">
                        Firma listesi boş
                      </span>
                    ) : (
                      <div>
                        <div className="tabular-nums">
                          <span className="text-base font-semibold">
                            {plannedFirms}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {" "}
                            / {row.activeFirms} firma planlandı
                          </span>
                        </div>
                        <div
                          className="mt-1 h-1.5 w-32 max-lg:ml-auto overflow-hidden rounded-full bg-muted"
                          aria-hidden
                        >
                          <div
                            className={cn(
                              "h-full rounded-full",
                              ratio >= 1 ? "bg-emerald-500" : "bg-orange-400",
                            )}
                            style={{ width: `${ratio * 100}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </td>
                  <td
                    data-label="Ziyaret"
                    className={cn(
                      "px-2 py-2.5 align-top tabular-nums",
                      ISG_CARD_TABLE.cell,
                    )}
                    title="Planlanan ziyaret / ayda gereken ziyaret"
                  >
                    <span>
                      <span className="text-base font-semibold">
                        {row.plannedVisits}
                      </span>
                      <span className="text-sm text-muted-foreground">
                        {" "}
                        / {row.requiredVisits} ziyaret
                      </span>
                    </span>
                  </td>
                  <td
                    data-label="Gidilen"
                    className={cn(
                      "px-2 py-2.5 align-top text-sm tabular-nums",
                      ISG_CARD_TABLE.cell,
                    )}
                  >
                    {row.doneVisits === 0 && row.missedVisits === 0 ? (
                      <span className="text-muted-foreground">–</span>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        {row.doneVisits > 0 && (
                          <span className="font-medium text-emerald-700 dark:text-emerald-300">
                            ✓ {row.doneVisits} gidildi
                          </span>
                        )}
                        {row.missedVisits > 0 && (
                          <span className="font-medium text-red-700 dark:text-red-300">
                            ✗ {row.missedVisits} gidilmedi
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2.5 align-top max-lg:block max-lg:w-full max-lg:p-0">
                    <div className="flex justify-end gap-1 max-lg:gap-2 max-lg:pt-1 max-lg:[&>*]:h-10 max-lg:[&>*]:flex-1">
                      <Link
                        href={calendarHref(row.expert.id)}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        <CalendarDays aria-hidden />
                        Takvim
                      </Link>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`${row.expert.name} Excel`}
                        title="Excel olarak indir"
                        disabled={
                          downloading === row.expert.id ||
                          row.plannedVisits === 0
                        }
                        onClick={() => download(row.expert.id)}
                      >
                        {downloading === row.expert.id ? (
                          <LoaderCircle className="animate-spin" aria-hidden />
                        ) : (
                          <FileSpreadsheet aria-hidden />
                        )}
                        Excel
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`${row.expert.name} PDF`}
                        title="PDF olarak indir"
                        disabled={
                          downloadingPdf === row.expert.id ||
                          row.plannedVisits === 0
                        }
                        onClick={() => downloadPdf(row.expert.id)}
                      >
                        {downloadingPdf === row.expert.id ? (
                          <LoaderCircle className="animate-spin" aria-hidden />
                        ) : (
                          <FileDown aria-hidden />
                        )}
                        PDF
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            Bu durumda uzman yok.
          </p>
        )}
      </div>
    </>
  );
}

/* ---------- Firmalar ---------- */

type FirmFilter = "planlanmadi";

function FirmsView({
  rows,
  month,
  current,
  filter,
  onFilter,
}: {
  rows: IsgFirmOverviewRow[];
  month: string;
  current: string;
  filter: string | null;
  onFilter: (value: string | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [expertId, setExpertId] = useState<string>("");

  const tests: Record<FirmFilter, (row: IsgFirmOverviewRow) => boolean> = {
    planlanmadi: (row) => !row.ended && row.planned < row.monthlyVisits,
  };
  const chips: { key: FirmFilter; label: string; dot: string }[] = [
    { key: "planlanmadi", label: "Bu ay planlanmadı", dot: "bg-slate-500" },
  ];
  const active = chips.find((chip) => chip.key === filter)?.key ?? null;

  const experts = useMemo(() => {
    const map = new Map<number, string>();
    for (const row of rows)
      if (row.expert) map.set(row.expert.id, row.expert.name);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [rows]);

  const query = search.trim().toLocaleLowerCase("tr-TR");
  const base = rows.filter(
    (row) =>
      (!expertId ||
        (expertId === "yok"
          ? !row.expert
          : String(row.expert?.id) === expertId)) &&
      (!query ||
        row.displayName.toLocaleLowerCase("tr-TR").includes(query) ||
        row.name.toLocaleLowerCase("tr-TR").includes(query)),
  );
  const shown = active ? base.filter(tests[active]) : base;
  const calendarHref = (id: number) =>
    `/isg/ziyaret-takvimi?${new URLSearchParams({
      ...(month !== current ? { ay: month } : {}),
      uzman: String(id),
    })}`;

  return (
    <>
      <div className="-mt-2 flex flex-wrap items-center gap-2 rounded-b-xl border border-t-0 border-border bg-muted/20 px-4 py-2">
        <FilterChip
          active={!active}
          dot="bg-slate-700"
          label="Tümü"
          count={base.length}
          onClick={() => onFilter(null)}
        />
        {chips.map((chip) => (
          <FilterChip
            key={chip.key}
            active={active === chip.key}
            dot={chip.dot}
            label={chip.label}
            count={base.filter(tests[chip.key]).length}
            onClick={() => onFilter(active === chip.key ? null : chip.key)}
          />
        ))}
        <div className="ml-auto flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:w-full">
          <select
            value={expertId}
            onChange={(event) => setExpertId(event.target.value)}
            aria-label="Uzman"
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm"
          >
            <option value="">Bütün uzmanlar</option>
            {experts.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            <option value="yok">Atanmamış</option>
          </select>
          <label className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Firma ara"
              className="h-9 w-56 rounded-lg border border-border bg-background pr-2 pl-8 text-sm max-sm:h-11 max-sm:w-full max-sm:text-base"
            />
          </label>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card">
        <table
          className={cn(ISG_CARD_TABLE.table, "w-full table-fixed text-sm")}
        >
          <colgroup className="max-lg:hidden">
            <col />
            <col className="w-40" />
            <col className="w-96" />
          </colgroup>
          <thead className={ISG_CARD_TABLE.head}>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-4 py-2 font-medium">Firma</th>
              <th className="px-2 py-2 font-medium">Uzman</th>
              <th className="px-2 py-2 font-medium">Bu ayki ziyaretler</th>
            </tr>
          </thead>
          <tbody className={ISG_CARD_TABLE.body}>
            {shown.map((row) => {
              return (
                <tr
                  key={row.id}
                  className={cn(
                    ISG_CARD_TABLE.row,
                    "border-b border-border last:border-0 hover:bg-muted/40",
                  )}
                >
                  <td
                    className={cn("px-4 py-2 align-top", ISG_CARD_TABLE.title)}
                  >
                    <span
                      className="block truncate font-semibold uppercase"
                      title={row.name}
                    >
                      {row.displayName}
                    </span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {row.district && (
                        <span className="text-xs text-muted-foreground">
                          {row.district}
                        </span>
                      )}
                      {!row.ended && row.planned < row.monthlyVisits && (
                        <Badge tone="slate">
                          {row.planned === 0
                            ? "Bu ay planlanmadı"
                            : `${row.planned}/${row.monthlyVisits} planlandı`}
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td
                    data-label="Uzman"
                    className={cn("px-2 py-2 align-top", ISG_CARD_TABLE.cell)}
                  >
                    {row.expert ? (
                      <Link
                        href={calendarHref(row.expert.id)}
                        className="block truncate hover:underline"
                      >
                        {row.expert.name}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">Atanmamış</span>
                    )}
                  </td>
                  <td
                    data-label="Bu ayki ziyaretler"
                    className={cn("px-2 py-2 align-top", ISG_CARD_TABLE.cell)}
                  >
                    {row.visits.length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <div className="flex flex-wrap gap-1 max-lg:justify-end">
                        {row.visits.map((visit) => (
                          <span
                            key={visit.date}
                            title={[
                              visit.status === "DONE"
                                ? "Gidildi"
                                : visit.status === "MISSED"
                                  ? "Gidilmedi"
                                  : "Planlandı",
                              visit.withPhysician ? "hekimle" : null,
                              visit.by ? `giden: ${visit.by}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            className={cn(
                              "inline-flex items-center gap-0.5 rounded border px-1.5 text-xs tabular-nums",
                              visit.status === "DONE" &&
                                "border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
                              visit.status === "MISSED" &&
                                "text-muted-foreground line-through",
                              visit.status === "PLANNED" && "border-border",
                            )}
                          >
                            {visit.status === "DONE" && (
                              <Check className="size-3" aria-hidden />
                            )}
                            {shortDate(visit.date)}
                            {visit.withPhysician && (
                              <span className="text-[9px] font-bold text-teal-700 dark:text-teal-300">
                                DR
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            Bu durumda firma yok.
          </p>
        )}
      </div>
    </>
  );
}
