"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Download, Search } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import {
  displayValue,
  FILTER_FIELDS,
  matchesFilter,
  REPORT_STATUS_FIELD,
  type ActiveFilter,
  type FilterField,
  type FilterRow,
} from "@/lib/checkup-filters";
import { fetchCheckupDetails, fetchCheckups } from "@/lib/checkups";
import { formatAddress } from "@/lib/turkey-locations";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../_lib/permissions";
import { ActiveFilterChips, CheckupReportFilterPanel } from "./checkup-report-filters";
import { CheckupReportQuery } from "./checkup-report-query";
import { PanelEdgeToggle } from "./checkup/checkup-layout";
import { formatPhone } from "@/lib/phone";

/** Firma formuna gidip dönünce filtreler kaybolmasın (sekme kapanınca silinir) */
const STATE_KEY = "checkup-report-state";
/** Filtre panelinin açık/kapalı tercihi (tarayıcıda kalıcı) */
const PANEL_KEY = "checkup-report-filters-collapsed";

type SavedState = { filters: ActiveFilter[]; search: string };

function readSavedState(): SavedState | null {
  try {
    const raw = window.sessionStorage.getItem(STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    return {
      filters: Array.isArray(parsed.filters) ? parsed.filters : [],
      search: typeof parsed.search === "string" ? parsed.search : "",
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------------------

const LOWERCASE_WORDS = new Set(["ve", "ile", "veya"]);

/** "METAROLLER MAKİNA VE ..." → "Metaroller Makina ve ..." */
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
  return value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/\s+/g, "");
}

// ---------------------------------------------------------------------------
// Excel'e aktarma (Türkçe Excel'in doğrudan açtığı ; ayraçlı CSV)
// ---------------------------------------------------------------------------

/** Excel'de firma adı sütununun genişliği (karakter) */
const NAME_WIDTH = 55;

async function exportToExcel(rows: FilterRow[], extraFields: FilterField[]) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Check-Up Raporu", {
    // Normal Excel görünümü (ızgara çizgileri açık), başlık satırı sabit
    views: [{ state: "frozen", ySplit: 1 }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: "1:1",
    },
  });

  const columns = [
    { header: "Sıra", width: 7, center: true },
    { header: "Firma adı", width: NAME_WIDTH },
    { header: "NACE kodu", width: 13, center: true },
    { header: "İlçe / İl", width: 24 },
    ...extraFields.map((field) => ({
      header: field.label,
      // Sabit genişlik: her filtre sütunu aynı ölçüde
      width: 20,
      center: field.kind !== "choice" && field.kind !== "text",
    })),
    { header: "Görüşülen kişi", width: 24 },
    { header: "Telefon", width: 18 },
    { header: "E-posta", width: 32 },
  ];
  sheet.columns = columns.map((column) => ({ width: column.width }));

  const BRAND = "FF164D5B";
  const LINE = { style: "thin" as const, color: { argb: "FFC9D6DA" } };
  const border = { top: LINE, left: LINE, bottom: LINE, right: LINE };

  // Başlık satırı
  const header = sheet.addRow(columns.map((column) => column.header));
  header.height = 32;
  header.eachCell((cell, index) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = {
      vertical: "middle",
      horizontal: columns[index - 1].center ? "center" : "left",
      wrapText: true,
      indent: columns[index - 1].center ? 0 : 1,
    };
    cell.border = border;
  });

  // Firmalar
  rows.forEach((item, index) => {
    const contacts = item.contactPersons.filter((person) => person.fullName.trim());
    const row = sheet.addRow([
      index + 1,
      toDisplayName(item.companyName),
      item.naceCode ?? "",
      formatAddress(null, item.answers?.district, item.answers?.city),
      ...extraFields.map((field) => {
        // Sayılar Excel'e sayı olarak yazılır (sıralanabilsin, toplanabilsin)
        if (field.kind === "number") {
          const number = item.answers?.[field.key];
          return typeof number === "number" ? number : "";
        }
        const value = displayValue(field, item);
        return value === "—" ? "" : value;
      }),
      contacts.map((person) => person.fullName).join("\n"),
      contacts.map((person) => formatPhone(person.phone)).join("\n"),
      contacts.map((person) => person.email).join("\n"),
    ]);
    // Uzun firma adı ya da birden fazla görüşülen kişi varsa satır yüksekliği artar
    const nameLines = Math.ceil(toDisplayName(item.companyName).length / (NAME_WIDTH - 6));
    const lines = Math.max(1, contacts.length, nameLines);
    row.height = lines === 1 ? 22 : lines * 15 + 7;
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      const center = columns[column - 1].center;
      cell.font = { name: "Calibri", size: 11, color: { argb: "FF1F2D33" } };
      cell.alignment = {
        vertical: "middle",
        horizontal: center ? "center" : "left",
        wrapText: true,
        indent: center ? 0 : 1,
      };
      cell.border = border;
      const field = extraFields[column - 5];
      if (field?.kind === "number" && field.suffix === "%") cell.numFmt = '"%"0';
      if (index % 2 === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F7F8" } };
      }
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Check-Up Raporu ${new Date().toLocaleDateString("tr-TR")}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Ekran
// ---------------------------------------------------------------------------

/**
 * Yöneticilerin firmaları Check-Up formundaki cevaplara göre sorguladığı sayfa.
 * Ör. "cirosu 50–100 milyon TL olan ve ISO 9001 belgesi olmayan firmalar".
 */
export function CheckupReportScreen() {
  const router = useRouter();
  const user = useSessionUser();
  // Analiz raporu durumu sadece raporu yükleyen ya da onaylayanlara görünür
  const canSeeReport =
    hasPermission(user, "checkup:report-upload") || hasPermission(user, "checkup:approve");
  const canExport = hasPermission(user, "checkup:report-export");
  const filterFields = useMemo(
    () => (canSeeReport ? [...FILTER_FIELDS, REPORT_STATUS_FIELD] : FILTER_FIELDS),
    [canSeeReport],
  );

  const [rows, setRows] = useState<FilterRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [isPanelCollapsed, setIsPanelCollapsed] = useState(false);
  // Kayıtlı durum okunmadan boş durum kaydedilmesin
  const [isRestored, setIsRestored] = useState(false);

  // Sayfa açılınca: son filtreler ve panel tercihi
  useEffect(() => {
    const saved = readSavedState();
    if (saved) {
      const known = new Set(FILTER_FIELDS.map((field) => field.id).concat(REPORT_STATUS_FIELD.id));
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFilters(saved.filters.filter((filter) => known.has(filter.fieldId)));
      setSearch(saved.search);
    }
    try {
      setIsPanelCollapsed(window.localStorage.getItem(PANEL_KEY) === "1");
    } catch {
      // Depolama kapalıysa panel açık başlar
    }
    setIsRestored(true);
  }, []);

  useEffect(() => {
    if (!isRestored) return;
    try {
      window.sessionStorage.setItem(STATE_KEY, JSON.stringify({ filters, search }));
    } catch {
      // Kaydedilemezse sadece geri dönünce filtreler sıfırlanır
    }
  }, [filters, search, isRestored]);

  function togglePanel() {
    setIsPanelCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(PANEL_KEY, next ? "1" : "0");
      } catch {
        // Tercih kaydedilemezse sadece bu sayfada geçerli olur
      }
      return next;
    });
  }

  const load = useCallback(async () => {
    try {
      const [list, details] = await Promise.all([fetchCheckups(), fetchCheckupDetails()]);
      const answersById = new Map(details.map((detail) => [detail.id, detail]));
      setRows(list.map((item) => ({ ...item, answers: answersById.get(item.id) ?? null })));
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

  // Filtrelenen sorulardan tabloya sütun olarak eklenecekler
  const extraFields = useMemo(
    () =>
      filters
        .map((filter) => filterFields.find((field) => field.id === filter.fieldId))
        // İl / ilçe firma adının altında zaten yazıyor
        .filter(
          (field): field is FilterField =>
            Boolean(field) && field!.id !== "city" && field!.id !== "district",
        ),
    [filters, filterFields],
  );

  const results = useMemo(() => {
    const query = toSearchText(search);
    return rows
      .filter((item) =>
        filters.every((filter) => {
          const field = filterFields.find((f) => f.id === filter.fieldId);
          return !field || matchesFilter(field, filter.value, item);
        }),
      )
      .filter(
        (item) =>
          !query ||
          [
            item.companyName,
            item.naceCode ?? "",
            formatAddress(null, item.answers?.district, item.answers?.city),
            ...item.contactPersons.flatMap((person) => [person.fullName, person.phone, person.email]),
          ].some((text) => toSearchText(text).includes(query)),
      )
      .sort((a, b) => a.companyName.localeCompare(b.companyName, "tr"));
  }, [rows, filters, filterFields, search]);

  const isFiltered = filters.length > 0 || search.trim() !== "";

  return (
    <div className="flex flex-col gap-6 lg:[zoom:0.8]">
      <div className="flex flex-col gap-1">
        <h1 className="text-[26px] font-semibold tracking-tight">Check-Up Raporu</h1>
        <p className="text-sm text-muted-foreground">
          Teşvik Check-Up kayıtlarına göre firma sorgulama
        </p>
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

      <CheckupReportQuery onApply={setFilters} />

      <div
        className={cn(
          "grid grid-cols-1 items-start gap-5",
          isPanelCollapsed ? "lg:grid-cols-[16px_minmax(0,1fr)]" : "lg:grid-cols-[280px_minmax(0,1fr)]",
        )}
      >
        {isPanelCollapsed ? (
          // Kapalıyken: solda ince şerit, ortasında paneli açan düğme
          <div className="sticky top-[40vh] hidden lg:block">
            <PanelEdgeToggle
              isOpen={false}
              onClick={togglePanel}
              openLabel={filters.length ? `Filtreleri göster (${filters.length})` : "Filtreleri göster"}
              closeLabel="Filtreleri gizle"
              className="-ml-[15px]"
            />
          </div>
        ) : (
          <div className="relative self-start lg:sticky lg:top-6">
            <CheckupReportFilterPanel
              fields={filterFields}
              filters={filters}
              onChange={setFilters}
            />
            <PanelEdgeToggle
              isOpen
              onClick={togglePanel}
              openLabel="Filtreleri göster"
              closeLabel="Filtreleri gizle"
              className="absolute top-1/2 -right-[15px] hidden -translate-y-1/2 lg:flex"
            />
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-5">
        <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3.5">
            <p className="mr-auto text-sm">
              {isLoading ? (
                <span className="text-muted-foreground">Firmalar yükleniyor...</span>
              ) : (
                <>
                  <span className="font-semibold tabular-nums">{results.length}</span>{" "}
                  <span className="text-muted-foreground">
                    {isFiltered ? `firma listeleniyor · toplam ${rows.length}` : "firma"}
                  </span>
                </>
              )}
            </p>
            <div className="flex h-9 w-[260px] items-center gap-2 rounded-lg border border-input px-3">
              <Search className="size-4 shrink-0 text-subtle" aria-hidden />
              <input
                type="search"
                aria-label="Firma adı, NACE kodu veya görüşülen kişi ara"
                placeholder="Firma ara"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
              />
            </div>
            {canExport && (
            <Button
              variant="outline"
              onClick={() => void exportToExcel(results, extraFields)}
              disabled={isLoading || results.length === 0}
              className="h-9 gap-2"
            >
              <Download className="size-4" aria-hidden />
              Excel&apos;e aktar
            </Button>
            )}
          </div>

          <ActiveFilterChips fields={filterFields} filters={filters} onChange={setFilters} />

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-secondary/50 text-left text-[11px] uppercase tracking-wide text-subtle">
                  <Th>Firma</Th>
                  {extraFields.map((field) => (
                    <Th key={field.id} className="whitespace-nowrap">
                      {field.label}
                    </Th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!isLoading && results.length === 0 ? (
                  <tr>
                    <td
                      colSpan={1 + extraFields.length}
                      className="px-5 py-12 text-center text-muted-foreground"
                    >
                      {rows.length === 0
                        ? "Henüz kayıtlı firma yok."
                        : "Seçilen filtrelere uyan firma bulunamadı."}
                    </td>
                  </tr>
                ) : (
                  results.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => router.push(`/checkup/${item.id}`)}
                      className="cursor-pointer border-t border-secondary transition-colors hover:bg-secondary/60"
                    >
                      <td className="px-5 py-3">
                        <div className="flex min-w-[240px] flex-col gap-0.5">
                          <span className="line-clamp-2" title={item.companyName}>
                            {toDisplayName(item.companyName)}
                          </span>
                          {(item.naceCode || item.answers?.city) && (
                            <span className="text-xs text-subtle">
                              {[
                                item.naceCode && `NACE ${item.naceCode}`,
                                formatAddress(null, item.answers?.district, item.answers?.city),
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          )}
                        </div>
                      </td>
                      {extraFields.map((field) => {
                        const tone = toneOf(field, item);
                        return (
                          <td
                            key={field.id}
                            title={field.kind === "text" ? displayValue(field, item) : undefined}
                            className={cn(
                              "whitespace-nowrap px-5 py-3",
                              field.kind === "text" && "max-w-[280px] truncate",
                              tone === "positive" && "text-emerald-700 dark:text-emerald-300",
                              tone === "negative" && "text-red-700 dark:text-red-300",
                              tone === "empty" && "text-subtle",
                            )}
                          >
                            {displayValue(field, item)}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
        </div>
      </div>
    </div>
  );
}

/** Var / Evet yeşil, Yok / Hayır kırmızı, boş soluk */
function toneOf(field: FilterField, row: FilterRow): "positive" | "negative" | "empty" | null {
  const text = displayValue(field, row);
  if (text === "—") return "empty";
  if (field.kind !== "yesno" && field.kind !== "certificate") return null;
  return text.startsWith("Var") || text.startsWith("Evet") ? "positive" : "negative";
}

function Th({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <th scope="col" className={`px-5 py-3 font-medium ${className}`}>
      {children}
    </th>
  );
}
