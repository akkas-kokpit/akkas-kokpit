"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  CircleAlert,
  Download,
  Paperclip,
  Search,
  X,
} from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  downloadVisitsExcel,
  fetchTeamDay,
  fetchVisits,
  formatClock,
  formatShortDate,
  markVisitRead,
  periodRange,
  PERIOD_LABELS,
  personName,
  SALES_SERVICES,
  searchVisits,
  SERVICE_LABELS,
  todayIstanbul,
  type Period,
  type SalesService,
  type SalesVisit,
  type TeamMemberDay,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

import { MeetingTypeBadge } from "./sales-visits/meeting-type-badge";
import { ServiceChips } from "./sales-visits/service-chips";
import { VisitDetail } from "./sales-visits/visit-detail";

const PERIODS: Period[] = ["today", "week", "month"];

const STATUS_STYLES: Record<
  TeamMemberDay["status"],
  { label: string; className: string }
> = {
  SUBMITTED: {
    label: "Gönderildi",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  },
  DRAFT: { label: "Taslak", className: "bg-warning/10 text-warning" },
  NONE: {
    label: "Gönderilmedi",
    className: "bg-secondary text-muted-foreground",
  },
};

/** "Ayşe Yılmaz" → "ayse-yilmaz" (dosya adı için) */
function toFileSlug(value: string): string {
  const map: Record<string, string> = {
    ç: "c",
    ğ: "g",
    ı: "i",
    ö: "o",
    ş: "s",
    ü: "u",
  };
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (char) => map[char] ?? char)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function SalesVisitsAdminScreen() {
  const [today] = useState(todayIstanbul);
  const [period, setPeriod] = useState<Period>("week");
  const [visits, setVisits] = useState<SalesVisit[]>([]);
  const [team, setTeam] = useState<TeamMemberDay[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  /** Yazmayı bitirince (300 ms sonra) aranan metin */
  const [query, setQuery] = useState("");
  const [service, setService] = useState<SalesService | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const range = useMemo(() => periodRange(period, today), [period, today]);

  // Her tuşta değil, yazma bitince ara
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const isSearching = query.length >= 2;

  const load = useCallback(async () => {
    try {
      const [nextVisits, nextTeam] = await Promise.all([
        // Arama varken dönem süzgeci yok: firmanın bütün geçmişi gelir
        isSearching ? searchVisits(query) : fetchVisits(range.from, range.to),
        // Kartlar seçili döneme uyar; "Bugün" seçiliyken günün durumu gösterilir
        fetchTeamDay(today, period === "today" ? undefined : range),
      ]);
      setVisits(nextVisits);
      setTeam(nextTeam);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ziyaretler yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, [isSearching, query, range, today, period]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);


  /** Hizmet süzgeci uygulanmadan önceki liste (ilgi çubukları buna göre sayılır) */
  const baseRows = visits;
  const rows = useMemo(
    () =>
      service
        ? baseRows.filter((visit) => visit.services.includes(service))
        : baseRows,
    [baseRows, service],
  );

  const interest = useMemo(() => {
    const counts = SALES_SERVICES.map((item) => ({
      service: item,
      count: baseRows.filter((visit) => visit.services.includes(item)).length,
    }));
    const max = Math.max(1, ...counts.map((item) => item.count));
    return counts.map((item) => ({ ...item, ratio: item.count / max }));
  }, [baseRows]);

  const reps = useMemo(() => {
    const byId = new Map(team.map((member) => [member.user.id, member.user]));
    visits.forEach((visit) => byId.set(visit.rep.id, visit.rep));
    return [...byId.values()].sort((a, b) =>
      personName(a).localeCompare(personName(b), "tr"),
    );
  }, [team, visits]);

  const selected = visits.find((visit) => visit.id === selectedId);
  const repCount = new Set(visits.map((visit) => visit.rep.id)).size;

  /** Aktarılacaklar: dönem/arama ve hizmet süzgeci geçerli, satışçı menüden seçilir */
  const exportRows = useMemo(
    () =>
      service
        ? visits.filter((visit) => visit.services.includes(service))
        : visits,
    [visits, service],
  );

  const exportOptions = useMemo(() => {
    const counts = new Map<number, number>();
    exportRows.forEach((visit) =>
      counts.set(visit.rep.id, (counts.get(visit.rep.id) ?? 0) + 1),
    );
    return reps
      .filter((rep) => counts.has(rep.id))
      .map((rep) => ({ rep, count: counts.get(rep.id) ?? 0 }));
  }, [exportRows, reps]);

  // Menü dışına tıklayınca ya da Esc'e basınca kapansın
  useEffect(() => {
    if (!isExportOpen) return;

    function handlePointer(event: PointerEvent) {
      if (!exportMenuRef.current?.contains(event.target as Node)) {
        setIsExportOpen(false);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setIsExportOpen(false);
    }

    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isExportOpen]);

  function changePeriod(next: Period) {
    if (next === period && !isSearching) return;
    setPeriod(next);
    setSearch("");
    setQuery("");
    setIsLoading(true);
    setSelectedId(null);
  }

  function selectVisit(visit: SalesVisit) {
    if (selectedId === visit.id) {
      setSelectedId(null);
      return;
    }

    setSelectedId(visit.id);
    if (visit.isRead) return;

    setVisits((current) =>
      current.map((item) =>
        item.id === visit.id ? { ...item, isRead: true } : item,
      ),
    );
    // Okundu bilgisi kaydedilemezse ekranı bozmaya gerek yok
    markVisitRead(visit.id).catch(() => undefined);
  }

  /** repIdToExport null ise tüm satışçılar */
  async function handleExport(repIdToExport: number | null) {
    setIsExportOpen(false);
    setError(null);
    setIsExporting(true);

    const selectedRows =
      repIdToExport === null
        ? exportRows
        : exportRows.filter((visit) => visit.rep.id === repIdToExport);
    const repPart =
      repIdToExport === null
        ? "tum-satiscilar"
        : toFileSlug(
          personName(
            selectedRows[0]?.rep ?? { id: 0, firstName: "", lastName: "" },
          ),
        );
    const datePart = isSearching
      ? `arama-${today}`
      : range.from === range.to
        ? range.from
        : `${range.from}_${range.to}`;

    try {
      await downloadVisitsExcel(
        selectedRows,
        `satis-ziyaretleri-${repPart}-${datePart}.xlsx`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Excel dosyası oluşturulamadı.",
      );
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Başlık: dar ekranda dönem ve Excel alta iner, tam genişlik olur */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-4 sm:px-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Müşteri Ziyaret Raporları
          </h1>
          <p className="text-sm text-muted-foreground">
            {isSearching
              ? `“${query}” için tüm tarihlerde ${visits.length} ziyaret, ${repCount} satışçı`
              : `${PERIOD_LABELS[period]} ${visits.length} ziyaret, ${repCount} satışçı`}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          <div
            role="group"
            aria-label="Dönem"
            className="flex flex-1 rounded-lg border border-border bg-popover p-1 sm:flex-none"
          >
            {PERIODS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={!isSearching && period === item}
                onClick={() => changePeriod(item)}
                className={cn(
                  "h-8 flex-1 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors sm:flex-none",
                  !isSearching && period === item
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {PERIOD_LABELS[item]}
              </button>
            ))}
          </div>
          <div ref={exportMenuRef} className="relative flex-1 sm:flex-none">
            <Button
              onClick={() => setIsExportOpen((open) => !open)}
              disabled={exportRows.length === 0 || isExporting}
              aria-haspopup="menu"
              aria-expanded={isExportOpen}
              className="h-9 w-full gap-2 sm:w-auto"
            >
              <Download className="size-4" aria-hidden />
              {isExporting ? "Hazırlanıyor..." : "Excel'e aktar"}
              <ChevronDown className="size-4" aria-hidden />
            </Button>

            {isExportOpen && (
              <div
                role="menu"
                aria-label="Excel'e aktar"
                className="absolute right-0 z-20 mt-2 flex w-[min(280px,calc(100vw-32px))] flex-col rounded-xl border border-border bg-popover p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExport(null)}
                  className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-secondary"
                >
                  Tüm satışçılar
                  <span className="text-xs font-normal text-subtle">
                    {exportRows.length} ziyaret
                  </span>
                </button>
                {exportOptions.length > 0 && (
                  <div
                    className="my-1 border-t border-border"
                    role="separator"
                  />
                )}
                {exportOptions.map(({ rep, count }) => (
                  <button
                    key={rep.id}
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport(rep.id)}
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-secondary"
                  >
                    {personName(rep)}
                    <span className="text-xs text-subtle">{count} ziyaret</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Uyarıyı kapat"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <section aria-labelledby="team-heading" className="flex flex-col gap-2">
        <h2 id="team-heading" className="text-sm font-semibold">
          {PERIOD_LABELS[period]} ekip durumu
        </h2>
        {team.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {isLoading ? "Yükleniyor..." : "Satış ekibinde kimse yok."}
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {team.map((member) => {
              const status = STATUS_STYLES[member.status];
              const isToday = period === "today";
              // Hafta / ay: listeyle aynı kural, yalnızca gönderilmiş günler sayılır
              const count = isToday
                ? member.visitCount
                : (member.periodVisitCount ?? 0);
              return (
                <li
                  key={member.user.id}
                  className="flex flex-col gap-1 rounded-xl border border-border bg-card px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">
                      {personName(member.user)}
                    </span>
                    {isToday && (
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          status.className,
                        )}
                      >
                        {status.label}
                      </span>
                    )}
                  </div>
                  <p className="flex items-baseline gap-1.5">
                    <span className="text-xl font-semibold tabular-nums">
                      {count}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      ziyaret
                    </span>
                  </p>
                  <p className="text-xs text-subtle">
                    {!isToday
                      ? member.lastVisitDate
                        ? `Son ziyaret ${formatShortDate(member.lastVisitDate)}`
                        : `${PERIOD_LABELS[period]} gönderilmiş ziyaret yok`
                      : member.status === "SUBMITTED" && member.submittedAt
                        ? `${formatClock(member.submittedAt)} saatinde gönderildi`
                        : member.status === "DRAFT"
                          ? "Gün henüz kapatılmadı"
                          : "Bugün ziyaret girilmedi"}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="interest-heading"
        className="flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="interest-heading" className="text-sm font-semibold">
            Hizmet ilgisi
          </h2>
          <p className="text-xs text-subtle">
            Hizmetin geçtiği ziyaret sayısı. Bir hizmete tıklayınca liste süzülür.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 sm:grid-cols-3 lg:grid-cols-5">
          {interest.map((item) => {
            const isOn = service === item.service;
            return (
              <button
                key={item.service}
                type="button"
                aria-pressed={isOn}
                onClick={() => setService(isOn ? null : item.service)}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border px-2 py-1.5 text-left transition-colors",
                  isOn
                    ? "border-ring bg-secondary"
                    : "border-transparent hover:bg-secondary/60",
                )}
              >
                <span className="flex justify-between gap-2 text-[13px]">
                  <span>{SERVICE_LABELS[item.service]}</span>
                  <span className="font-semibold tabular-nums">
                    {item.count}
                  </span>
                </span>
                <span className="block h-1 rounded-full bg-secondary">
                  <span
                    className={cn(
                      "block h-full rounded-full",
                      isOn ? "bg-chart-3" : "bg-chart-1",
                    )}
                    style={{ width: `${Math.round(item.ratio * 100)}%` }}
                  />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        aria-label="Ziyaret listesi"
        className="flex min-w-0 flex-col gap-3"
      >
        <div className="flex flex-wrap gap-2">
          <div className="flex h-10 min-w-0 flex-[1_1_240px] items-center gap-2.5 rounded-lg border border-input bg-popover px-3 focus-within:border-ring">
            <Search className="size-4 text-subtle" aria-hidden />
            <label htmlFor="visit-search" className="sr-only">
              Firma, kişi veya not ara
            </label>
            <input
              id="visit-search"
              type="search"
              placeholder="Firma, kişi veya not ara"
              title="Firma, kişi veya not ara (tüm tarihler)"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
            />
          </div>



          {service && (
            <button
              type="button"
              onClick={() => setService(null)}
              className="flex h-10 items-center gap-2 rounded-lg border border-ring bg-secondary px-3 text-sm font-medium"
            >
              Hizmet: {SERVICE_LABELS[service]}
              <X className="size-4" aria-hidden />
              <span className="sr-only">süzgecini kaldır</span>
            </button>
          )}
        </div>

        {/* Dar ekran (telefon): her ziyaret bir kart */}
        <ul className="flex flex-col gap-2 md:hidden">
          {isLoading ? (
            <li className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
              Ziyaretler yükleniyor...
            </li>
          ) : rows.length === 0 ? (
            <li className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
              {visits.length === 0
                ? isSearching
                  ? `“${query}” ile eşleşen ziyaret yok.`
                  : "Bu dönemde ziyaret girilmedi."
                : "Süzgece uygun ziyaret bulunamadı."}
            </li>
          ) : (
            rows.map((visit) => (
              <li key={visit.id}>
                <button
                  type="button"
                  aria-expanded={selectedId === visit.id}
                  onClick={() => selectVisit(visit)}
                  className={cn(
                    "flex w-full flex-col gap-1.5 rounded-xl border bg-card px-3.5 py-2.5 text-left transition-colors",
                    selectedId === visit.id
                      ? "border-ring bg-secondary"
                      : "border-border hover:bg-secondary/40",
                  )}
                >
                  <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">{personName(visit.rep)}</span>
                    <span className="shrink-0 font-mono">
                      {formatShortDate(visit.date)} {formatClock(visit.visitedAt)}
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
                    {!visit.isRead && (
                      <span
                        className="size-2 shrink-0 rounded-full bg-sky-500"
                        aria-label="Yeni"
                      />
                    )}
                    <span className="min-w-0 break-words">{visit.firmName}</span>
                    {(visit.attachments?.length ?? 0) > 0 && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-normal text-subtle">
                        <Paperclip className="size-3" aria-hidden />
                        {visit.attachments?.length}
                      </span>
                    )}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <MeetingTypeBadge meetingType={visit.meetingType} />
                    <span>
                      {visit.contactName}
                      {visit.employeeCount !== null &&
                        ` · ${visit.employeeCount} çalışan`}
                    </span>
                  </span>
                  <ServiceChips
                    services={visit.services}
                    otherService={visit.otherService}
                    size="sm"
                  />
                </button>
              </li>
            ))
          )}
        </ul>

        {/* Orta ve geniş ekran: tablo */}
        <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
          <table className="w-full min-w-[680px] border-collapse text-[13px]">
            <thead>
              <tr className="text-left text-xs text-subtle">
                <th
                  scope="col"
                  className="w-[110px] border-b border-border px-3.5 py-2.5 font-medium"
                >
                  Tarih
                </th>
                <th
                  scope="col"
                  className="w-[150px] border-b border-border px-3.5 py-2.5 font-medium"
                >
                  Satışçı
                </th>
                <th
                  scope="col"
                  className="border-b border-border px-3.5 py-2.5 font-medium"
                >
                  Firma
                </th>
                <th
                  scope="col"
                  className="w-[34%] border-b border-border px-3.5 py-2.5 font-medium"
                >
                  Hizmetler
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3.5 py-10 text-center text-muted-foreground"
                  >
                    Ziyaretler yükleniyor...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3.5 py-10 text-center text-muted-foreground"
                  >
                    {visits.length === 0
                      ? isSearching
                        ? `“${query}” ile eşleşen ziyaret yok.`
                        : "Bu dönemde ziyaret girilmedi."
                      : "Süzgece uygun ziyaret bulunamadı."}
                  </td>
                </tr>
              ) : (
                rows.map((visit) => {
                  const isSelected = selectedId === visit.id;

                  return (
                    <tr
                      key={visit.id}
                      onClick={() => selectVisit(visit)}
                      className={cn(
                        "cursor-pointer border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/40",
                        isSelected && "bg-secondary",
                      )}
                    >
                      <td className="whitespace-nowrap px-3.5 py-1.5 text-muted-foreground">
                        <span className="font-mono text-xs">
                          {formatShortDate(visit.date)}
                        </span>{" "}
                        <span className="text-xs text-subtle">
                          {formatClock(visit.visitedAt)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-1.5">
                        {personName(visit.rep)}
                      </td>
                      <td className="px-3.5 py-1.5">
                        <button
                          type="button"
                          aria-expanded={isSelected}
                          onClick={(event) => {
                            // Satırın tıklamasıyla iki kez çalışmasın
                            event.stopPropagation();
                            selectVisit(visit);
                          }}
                          className="flex flex-col items-start gap-0.5 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                        >
                          <span className="flex items-center gap-2 font-medium">
                            {!visit.isRead && (
                              <span
                                className="size-2 shrink-0 rounded-full bg-sky-500"
                                aria-label="Yeni"
                              />
                            )}
                            {visit.firmName}
                            {(visit.attachments?.length ?? 0) > 0 && (
                              <span
                                className="inline-flex items-center gap-0.5 text-xs font-normal text-subtle"
                                title={`${visit.attachments?.length} dosya`}
                              >
                                <Paperclip className="size-3" aria-hidden />
                                {visit.attachments?.length}
                              </span>
                            )}
                          </span>
                          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <MeetingTypeBadge meetingType={visit.meetingType} />
                            <span>
                              {visit.contactName}
                              {visit.employeeCount !== null &&
                                ` · ${visit.employeeCount} çalışan`}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="px-3.5 py-1.5">
                        <ServiceChips
                          services={visit.services}
                          otherService={visit.otherService}
                          size="sm"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <SidePanel
          label={`${selected.firmName} ziyareti`}
          showClose={false}
          onClose={() => setSelectedId(null)}
        >
          <VisitDetail
            key={selected.id}
            visit={selected}
            onClose={() => setSelectedId(null)}
          />
        </SidePanel>
      )}
    </div>
  );
}
