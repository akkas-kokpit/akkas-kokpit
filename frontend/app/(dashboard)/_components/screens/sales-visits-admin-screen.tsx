"use client";

import { fitToViewport } from "@/lib/fit-to-viewport";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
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
  MEETING_TYPE_LABELS,
  periodRange,
  PERIOD_LABELS,
  PERIOD_PHRASES,
  personName,
  SALES_SERVICES,
  SERVICE_LABELS,
  todayIstanbul,
  type MeetingType,
  type Period,
  type PersonSummary,
  type SalesService,
  type SalesVisit,
  type TeamMemberDay,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

import { VisitDetail } from "./sales-visits/visit-detail";

/* ---------- Süzgeçler ---------- */

/** Tarih süzgeci: hazır dönemler ya da özel aralık */
type DateFilter = Period | "custom";
const DATE_FILTERS: DateFilter[] = ["all", "today", "week", "month", "lastMonth", "custom"];
const DATE_FILTER_LABELS: Record<DateFilter, string> = {
  ...PERIOD_LABELS,
  custom: "Özel aralık",
};

/** Arama kutusunun nerede arayacağı */
type SearchField = "all" | "firm" | "contact" | "notes" | "address";
const SEARCH_FIELDS: SearchField[] = ["all", "firm", "contact", "notes", "address"];
const SEARCH_FIELD_LABELS: Record<SearchField, string> = {
  all: "Her yerde",
  firm: "Firma",
  contact: "Görüşülen kişi",
  notes: "Notlar",
  address: "Adres",
};
/** Arama alanı seçim kutusundaki yazılar */
const SEARCH_FIELD_OPTIONS: Record<SearchField, string> = {
  all: "Her yerde ara",
  firm: "Firmada ara",
  contact: "Görüşülen kişide ara",
  notes: "Notlarda ara",
  address: "Adreste ara",
};
const SEARCH_PLACEHOLDERS: Record<SearchField, string> = {
  all: "Firma, kişi, not veya adres ara",
  firm: "Firma adı ara",
  contact: "Görüşülen kişi ara",
  notes: "Notlarda ve çıkabilecek işlerde ara",
  address: "Adreste ara",
};

const MEETING_TYPES: MeetingType[] = ["IN_PERSON", "ONLINE", "PHONE"];

type SortColumn = "date" | "rep" | "firm";
type SortState = { column: SortColumn; direction: "asc" | "desc" };
const DEFAULT_SORT: SortState = { column: "date", direction: "desc" };

type Filters = {
  text: string;
  field: SearchField;
  date: DateFilter;
  from: string;
  to: string;
  reps: number[];
  services: SalesService[];
  meeting: MeetingType | null;
};

const DEFAULT_FILTERS: Filters = {
  text: "",
  field: "all",
  date: "all",
  from: "",
  to: "",
  reps: [],
  services: [],
  meeting: null,
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Adres çubuğundaki süzgeçleri okur (sayfa yenilenince / link paylaşılınca aynısı açılsın) */
function filtersFromUrl(search: string): { filters: Filters; sort: SortState } {
  const params = new URLSearchParams(search);
  const list = (key: string) =>
    (params.get(key) ?? "").split(",").map((item) => item.trim()).filter(Boolean);

  const field = params.get("alan") as SearchField | null;
  const date = params.get("tarih") as DateFilter | null;
  const meeting = params.get("tur") as MeetingType | null;
  const column = params.get("sirala") as SortColumn | null;
  const from = params.get("bas") ?? "";
  const to = params.get("bit") ?? "";

  return {
    filters: {
      text: params.get("q") ?? "",
      field: field && SEARCH_FIELDS.includes(field) ? field : "all",
      date: date && DATE_FILTERS.includes(date) ? date : "all",
      from: DATE_PATTERN.test(from) ? from : "",
      to: DATE_PATTERN.test(to) ? to : "",
      reps: list("satisci").map(Number).filter((id) => Number.isInteger(id) && id > 0),
      services: list("hizmet").filter((item): item is SalesService =>
        (SALES_SERVICES as readonly string[]).includes(item),
      ),
      meeting: meeting && MEETING_TYPES.includes(meeting) ? meeting : null,
    },
    sort:
      column && ["date", "rep", "firm"].includes(column)
        ? { column, direction: params.get("yon") === "asc" ? "asc" : "desc" }
        : DEFAULT_SORT,
  };
}

/** Süzgeçleri adres çubuğuna yazar; varsayılan değerler yazılmaz */
function filtersToUrl(filters: Filters, sort: SortState): string {
  const params = new URLSearchParams();
  if (filters.text.trim()) params.set("q", filters.text.trim());
  if (filters.field !== "all") params.set("alan", filters.field);
  if (filters.date !== "all") params.set("tarih", filters.date);
  if (filters.date === "custom") {
    if (filters.from) params.set("bas", filters.from);
    if (filters.to) params.set("bit", filters.to);
  }
  if (filters.reps.length) params.set("satisci", filters.reps.join(","));
  if (filters.services.length) params.set("hizmet", filters.services.join(","));
  if (filters.meeting) params.set("tur", filters.meeting);
  if (sort.column !== DEFAULT_SORT.column || sort.direction !== DEFAULT_SORT.direction) {
    params.set("sirala", sort.column);
    params.set("yon", sort.direction);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

const PLAIN_LETTERS: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
};

/**
 * Aramada karşılaştırma için: Türkçe küçük harf, Türkçe harfler sadeleşir
 * ("insaat" yazan "İNŞAAT"ı bulur), boşluklar teke iner.
 */
function foldText(value: string): string {
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/̇/g, "")
    .replace(/[çğıöşü]/g, (char) => PLAIN_LETTERS[char] ?? char)
    .replace(/\s+/g, " ")
    .trim();
}

/** Seçilen alana göre ziyaretin aranacak metinleri */
function searchableTexts(visit: SalesVisit, field: SearchField): (string | null | undefined)[] {
  const firm = [visit.firmName];
  const contact = [visit.contactName, visit.contactTitle];
  const notes = [visit.notes, visit.potentialJobs, visit.otherService];
  const address = [visit.address];
  switch (field) {
    case "firm":
      return firm;
    case "contact":
      return contact;
    case "notes":
      return notes;
    case "address":
      return address;
    default:
      return [...firm, ...contact, ...notes, ...address, visit.phone, visit.email];
  }
}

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
  return foldText(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** "12.11–20.11" gibi kısa aralık */
function rangeLabel(from: string, to: string): string {
  return from === to
    ? formatShortDate(from)
    : `${formatShortDate(from)}–${formatShortDate(to)}`;
}

/* ---------- Çoklu seçim kutusu ---------- */

type MultiOption<T> = { value: T; label: string; count?: number };

function MultiSelect<T extends string | number>({
  id,
  label,
  allLabel,
  options,
  selected,
  onChange,
}: {
  id: string;
  label: string;
  allLabel: string;
  options: MultiOption<T>[];
  selected: T[];
  onChange: (next: T[]) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Dışarı tıklayınca ya da Esc'e basınca kapansın
  useEffect(() => {
    if (!isOpen) return;
    function handlePointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isOpen]);

  const selectedLabels = options
    .filter((option) => selected.includes(option.value))
    .map((option) => option.label);
  const summary =
    selected.length === 0
      ? allLabel
      : selectedLabels.length <= 2 && selectedLabels.length === selected.length
        ? selectedLabels.join(", ")
        : `${selected.length} seçili`;

  function toggle(value: T) {
    onChange(
      selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value],
    );
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <span id={`${id}-label`} className="sr-only">
        {label}
      </span>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby={`${id}-label`}
        onClick={() => setIsOpen((open) => !open)}
        className={cn(
          "flex h-8 w-full items-center justify-between gap-2 rounded-md border bg-popover px-2.5 text-left text-[13px]",
          selected.length > 0 ? "border-ring font-medium" : "border-input",
        )}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-multiselectable
          aria-labelledby={`${id}-label`}
          className="absolute left-0 top-full z-30 mt-1 flex max-h-72 w-full min-w-[220px] flex-col overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-lg"
        >
          {options.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">Seçenek yok</p>
          )}
          {options.map((option) => {
            const isOn = selected.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isOn}
                onClick={() => toggle(option.value)}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary"
              >
                <span
                  className={cn(
                    "flex size-4 shrink-0 items-center justify-center rounded border",
                    isOn ? "border-primary bg-primary text-primary-foreground" : "border-input",
                  )}
                  aria-hidden
                >
                  {isOn && <Check className="size-3" />}
                </span>
                <span className="flex-1 truncate">{option.label}</span>
                {option.count !== undefined && (
                  <span className="text-xs tabular-nums text-subtle">{option.count}</span>
                )}
              </button>
            );
          })}
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="mt-1 rounded-lg border-t border-border px-2.5 py-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Seçimi temizle
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Sıralanabilir sütun başlığı ---------- */

function SortButton({
  label,
  column,
  sort,
  onSort,
}: {
  label: string;
  column: SortColumn;
  sort: SortState;
  onSort: (column: SortColumn) => void;
}) {
  const isActive = sort.column === column;
  const Icon = !isActive ? ArrowUpDown : sort.direction === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      className={cn(
        "inline-flex items-center gap-1 rounded hover:text-foreground",
        isActive && "text-foreground",
      )}
    >
      {label}
      <Icon className={cn("size-3.5", !isActive && "opacity-50")} aria-hidden />
    </button>
  );
}

export function SalesVisitsAdminScreen() {
  const [today] = useState(todayIstanbul);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  /** Adres çubuğundaki süzgeçler okundu mu (okunmadan yükleme yapılmaz) */
  const [isUrlRead, setIsUrlRead] = useState(false);
  const [visits, setVisits] = useState<SalesVisit[]>([]);
  const [team, setTeam] = useState<TeamMemberDay[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Yazmayı bitirince (250 ms sonra) uygulanan arama metni */
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  function update(patch: Partial<Filters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setSelectedId(null);
  }

  // Açılışta adres çubuğundaki süzgeçler uygulanır
  useEffect(() => {
    const fromUrl = filtersFromUrl(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect */
    setFilters(fromUrl.filters);
    setSort(fromUrl.sort);
    setQuery(fromUrl.filters.text.trim());
    setIsUrlRead(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Süzgeçler değişince adres çubuğu güncellenir (geçmişe yeni kayıt eklenmez)
  useEffect(() => {
    if (!isUrlRead) return;
    const next = `${window.location.pathname}${filtersToUrl(filters, sort)}`;
    if (next !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [filters, sort, isUrlRead]);

  // Her tuşta değil, yazma bitince süz
  useEffect(() => {
    const timer = setTimeout(() => setQuery(filters.text.trim()), 250);
    return () => clearTimeout(timer);
  }, [filters.text]);

  /** Seçili tarih aralığı; özel aralık eksik ya da ters girildiyse null */
  const range = useMemo(() => {
    if (filters.date !== "custom") return periodRange(filters.date, today);
    if (!filters.from || !filters.to || filters.from > filters.to) return null;
    return { from: filters.from, to: filters.to };
  }, [filters.date, filters.from, filters.to, today]);

  // Arka arkaya istek gidince yalnızca en son isteğin cevabı ekrana yazılır
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    if (!range) return;
    const requestId = ++requestRef.current;
    setIsLoading(true);
    try {
      const [nextVisits, nextTeam] = await Promise.all([
        fetchVisits(range.from, range.to),
        // Ekip listesi ve bugünün durumu ("Bugün" seçiliyken kartlarda gösterilir)
        fetchTeamDay(today),
      ]);
      if (requestId !== requestRef.current) return;
      setVisits(nextVisits);
      setTeam(nextTeam);
      setError(null);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setError(err instanceof Error ? err.message : "Ziyaretler yüklenemedi.");
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, [range, today]);

  useEffect(() => {
    if (!isUrlRead) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, isUrlRead]);

  const needle = useMemo(() => foldText(query), [query]);

  /**
   * Ziyaret süzgeçlere uyuyor mu? skip: o süzgeç atlanır
   * (ekip kartları satışçı süzgecini, hizmet çubukları hizmet süzgecini atlar).
   */
  const matches = useCallback(
    (visit: SalesVisit, skip?: "rep" | "service") => {
      if (needle && !searchableTexts(visit, filters.field).some(
        (value) => !!value && foldText(value).includes(needle),
      )) {
        return false;
      }
      if (skip !== "rep" && filters.reps.length > 0 && !filters.reps.includes(visit.rep.id)) {
        return false;
      }
      if (
        skip !== "service" &&
        filters.services.length > 0 &&
        !filters.services.some((item) => visit.services.includes(item))
      ) {
        return false;
      }
      if (filters.meeting && visit.meetingType !== filters.meeting) return false;
      return true;
    },
    [needle, filters.field, filters.reps, filters.services, filters.meeting],
  );

  /** Ekranda listelenenler: bütün süzgeçler + sıralama */
  const rows = useMemo(() => {
    const list = visits.filter((visit) => matches(visit));
    const factor = sort.direction === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      let result = 0;
      if (sort.column === "rep") {
        result = personName(a.rep).localeCompare(personName(b.rep), "tr");
      } else if (sort.column === "firm") {
        result = a.firmName.localeCompare(b.firmName, "tr");
      }
      if (result === 0) {
        result = `${a.date}${a.visitedAt}`.localeCompare(`${b.date}${b.visitedAt}`);
        // Satışçı / firma sıralamasında aynı gruptakiler yeniden eskiye
        if (sort.column !== "date") return -result;
      }
      return result * factor;
    });
  }, [visits, matches, sort]);

  /** Hizmet çubukları: hizmet süzgeci dışındaki süzgeçlere uyan ziyaretler */
  const interest = useMemo(() => {
    const base = visits.filter((visit) => matches(visit, "service"));
    const counts = SALES_SERVICES.map((item) => ({
      service: item,
      count: base.filter((visit) => visit.services.includes(item)).length,
    }));
    const max = Math.max(1, ...counts.map((item) => item.count));
    return counts.map((item) => ({ ...item, ratio: item.count / max }));
  }, [visits, matches]);

  /** Kapalıyken başlıkta gösterilen en çok ilgi gören hizmetler */
  const topInterest = useMemo(
    () =>
      interest
        .filter((item) => item.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 3),
    [interest],
  );

  /** Ekip kartları: satışçı süzgeci dışındaki süzgeçlere uyan ziyaretlerden sayılır */
  const statsByRep = useMemo(() => {
    const stats = new Map<number, { count: number; lastDate: string }>();
    for (const visit of visits) {
      if (!matches(visit, "rep")) continue;
      const current = stats.get(visit.rep.id);
      if (!current) {
        stats.set(visit.rep.id, { count: 1, lastDate: visit.date });
      } else {
        current.count += 1;
        if (visit.date > current.lastDate) current.lastDate = visit.date;
      }
    }
    return stats;
  }, [visits, matches]);

  /** "Bugün" seçiliyken kartlar günün durumunu (gönderildi / taslak) da gösterir */
  const isTodayView = filters.date === "today";
  /** Satışçı dışında bir süzgeç (arama, hizmet, görüşme türü) uygulanmış mı */
  const hasNarrowing =
    !!needle || filters.services.length > 0 || filters.meeting !== null;

  /** Ekip ve listede geçen bütün satışçılar (seçim kutusu için) */
  const reps = useMemo(() => {
    const byId = new Map<number, PersonSummary>(
      team.map((member) => [member.user.id, member.user]),
    );
    visits.forEach((visit) => byId.set(visit.rep.id, visit.rep));
    return [...byId.values()].sort((a, b) =>
      personName(a).localeCompare(personName(b), "tr"),
    );
  }, [team, visits]);

  /** En çok ziyaret yapan başta */
  const sortedTeam = useMemo(
    () =>
      [...team].sort(
        (a, b) =>
          (statsByRep.get(b.user.id)?.count ?? 0) -
          (statsByRep.get(a.user.id)?.count ?? 0),
      ),
    [team, statsByRep],
  );

  /** Firma önerileri: dönemdeki firmalar, tekrarsız */
  const firmSuggestions = useMemo(
    () =>
      [...new Set(visits.map((visit) => visit.firmName.trim()))].sort((a, b) =>
        a.localeCompare(b, "tr"),
      ),
    [visits],
  );

  const selected = visits.find((visit) => visit.id === selectedId);
  const repCount = new Set(rows.map((visit) => visit.rep.id)).size;

  const dateText =
    filters.date === "custom"
      ? range
        ? `${rangeLabel(range.from, range.to)} arası`
        : "Tarih aralığı seçilmedi"
      : PERIOD_PHRASES[filters.date];

  const emptyMessage = !range
    ? "Başlangıç ve bitiş tarihini seçin."
    : visits.length === 0
      ? "Bu tarihlerde gönderilmiş ziyaret yok."
      : "Süzgeçlere uyan ziyaret bulunamadı.";

  /** Uygulanan süzgeçlerin etiketleri (her biri tek tıkla kaldırılır) */
  const chips: { key: string; label: string; remove: () => void }[] = [];
  if (filters.text.trim()) {
    chips.push({
      key: "text",
      label: `${SEARCH_FIELD_LABELS[filters.field]}: “${filters.text.trim()}”`,
      remove: () => update({ text: "" }),
    });
  }
  if (filters.date !== "all") {
    chips.push({
      key: "date",
      label:
        filters.date === "custom"
          ? `Tarih: ${range ? rangeLabel(range.from, range.to) : "eksik"}`
          : `Tarih: ${PERIOD_LABELS[filters.date]}`,
      remove: () => update({ date: "all", from: "", to: "" }),
    });
  }
  filters.reps.forEach((id) => {
    const rep = reps.find((item) => item.id === id);
    chips.push({
      key: `rep-${id}`,
      label: `Satışçı: ${rep ? personName(rep) : id}`,
      remove: () => update({ reps: filters.reps.filter((item) => item !== id) }),
    });
  });
  filters.services.forEach((item) => {
    chips.push({
      key: `service-${item}`,
      label: `Hizmet: ${SERVICE_LABELS[item]}`,
      remove: () =>
        update({ services: filters.services.filter((value) => value !== item) }),
    });
  });
  if (filters.meeting) {
    chips.push({
      key: "meeting",
      label: `Görüşme: ${MEETING_TYPE_LABELS[filters.meeting]}`,
      remove: () => update({ meeting: null }),
    });
  }

  function clearAll() {
    setFilters(DEFAULT_FILTERS);
    setQuery("");
    setSelectedId(null);
  }

  function toggleRep(id: number) {
    update({
      reps: filters.reps.includes(id)
        ? filters.reps.filter((item) => item !== id)
        : [...filters.reps, id],
    });
  }

  function toggleService(item: SalesService) {
    update({
      services: filters.services.includes(item)
        ? filters.services.filter((value) => value !== item)
        : [...filters.services, item],
    });
  }

  function toggleSort(column: SortColumn) {
    setSort((current) =>
      current.column === column
        ? { column, direction: current.direction === "asc" ? "desc" : "asc" }
        : { column, direction: column === "date" ? "desc" : "asc" },
    );
  }

  function sortAria(column: SortColumn): "ascending" | "descending" | "none" {
    if (sort.column !== column) return "none";
    return sort.direction === "asc" ? "ascending" : "descending";
  }

  /** Aktarılacaklar: ekranda listelenenlerin aynısı (bütün süzgeçler geçerli) */
  const exportRows = rows;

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

  /** repIdToExport null ise listedeki bütün satışçılar */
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
    const datePart =
      filters.date === "all" || !range
        ? `tumu-${today}`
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


  /** Hizmetler hücresi: ilk üçü, fazlası "+N" */
  function serviceText(visit: SalesVisit): { short: string; full: string } {
    const labels = visit.services.map((item) =>
      item === "DIGER" && visit.otherService?.trim()
        ? `Diğer: ${visit.otherService.trim()}`
        : SERVICE_LABELS[item],
    );
    if (labels.length === 0) return { short: "—", full: "Hizmet seçilmedi" };
    const short =
      labels.length > 3
        ? `${labels.slice(0, 3).join(" · ")} · +${labels.length - 3}`
        : labels.join(" · ");
    return { short, full: labels.join(", ") };
  }

  const controlClass =
    "h-8 rounded-md border bg-popover px-2.5 text-[13px] outline-none focus-visible:border-ring";

  return (
    <div className="person-card-scale page-fit flex min-w-0 flex-col gap-3 lg:gap-2.5">
      {/* Başlık ve Excel */}
      <section className="flex flex-col rounded-xl border border-border bg-card lg:shrink-0 lg:rounded-none lg:border-0 lg:bg-transparent">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2 lg:gap-x-2 lg:p-0">
          <h1 className="text-base font-semibold tracking-tight md:text-[18px]">
            Müşteri Ziyaret Raporları
          </h1>
          <p className="text-[13px] text-muted-foreground">
            {`${dateText} ${rows.length} ziyaret, ${repCount} satışçı`}
          </p>
          <div ref={exportMenuRef} className="relative ml-auto">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsExportOpen((open) => !open)}
              disabled={exportRows.length === 0 || isExporting}
              aria-haspopup="menu"
              aria-expanded={isExportOpen}
              className="h-8 gap-1.5 md:text-xs"
            >
              <Download className="size-4" aria-hidden />
              {isExporting ? "Hazırlanıyor..." : "Excel"}
              <ChevronDown className="size-3.5" aria-hidden />
            </Button>

            {isExportOpen && (
              <div
                role="menu"
                aria-label="Excel'e aktar"
                className="absolute right-0 z-30 mt-1 flex max-h-[70dvh] w-[min(280px,calc(100vw-32px))] flex-col overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExport(null)}
                  className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-secondary"
                >
                  Listedeki herkes
                  <span className="text-xs font-normal text-subtle">
                    {exportRows.length} ziyaret
                  </span>
                </button>
                {exportOptions.length > 1 && (
                  <>
                    <div
                      className="my-1 border-t border-border"
                      role="separator"
                    />
                    {exportOptions.map(({ rep, count }) => (
                      <button
                        key={rep.id}
                        type="button"
                        role="menuitem"
                        onClick={() => void handleExport(rep.id)}
                        className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary"
                      >
                        {personName(rep)}
                        <span className="text-xs text-subtle">{count} ziyaret</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </header>
      </section>

      {/* Ekip durumu: kim kaç ziyaret yapmış (karta tıklayınca satışçı süzgecine eklenir) */}
      <section aria-labelledby="team-heading" className="flex flex-col gap-2 lg:shrink-0 lg:gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="team-heading" className="text-sm font-semibold">
            {filters.date === "all"
              ? "Ekip durumu"
              : filters.date === "custom"
                ? range
                  ? `${rangeLabel(range.from, range.to)} ekip durumu`
                  : "Ekip durumu"
                : `${PERIOD_LABELS[filters.date]} ekip durumu`}
          </h2>
          {topInterest.length > 0 && (
            <span className="text-xs text-subtle">
              En çok ilgi:{" "}
              {topInterest.map((item, index) => (
                <span key={item.service}>
                  {index > 0 && " · "}
                  <button
                    type="button"
                    onClick={() => toggleService(item.service)}
                    className="underline-offset-2 hover:text-foreground hover:underline"
                  >
                    {SERVICE_LABELS[item.service]} ({item.count})
                  </button>
                </span>
              ))}
            </span>
          )}
        </div>
        {team.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {isLoading ? "Yükleniyor..." : "Satış ekibinde kimse yok."}
          </p>
        ) : (
          // Herkes tek sırada: sığmazsa yana kaydırılır (alt satıra taşıp yer kaplamaz)
          <ul className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:scroll-px-0 sm:px-0">
            {sortedTeam.map((member) => {
              const stats = statsByRep.get(member.user.id);
              const isOn = filters.reps.includes(member.user.id);
              const status = STATUS_STYLES[member.status];
              const detail = isTodayView
                ? member.status === "SUBMITTED" && member.submittedAt
                  ? `${formatClock(member.submittedAt)} gönderildi`
                  : member.status === "DRAFT"
                    ? "Gün kapatılmadı"
                    : "Bugün girilmedi"
                : stats
                  ? `son ${formatShortDate(stats.lastDate)}`
                  : hasNarrowing
                    ? "süzgece uyan yok"
                    : "ziyaret yok";
              return (
                <li
                  key={member.user.id}
                  className="w-40 shrink-0 snap-start sm:w-auto sm:min-w-[150px] sm:max-w-[240px] sm:flex-1"
                >
                  <button
                    type="button"
                    aria-pressed={isOn}
                    onClick={() => toggleRep(member.user.id)}
                    title={`${personName(member.user)}: listeyi bu kişiye süz`}
                    className={cn(
                      "flex h-full w-full flex-col gap-0.5 rounded-lg border px-3 py-1.5 text-left transition-colors",
                      isOn
                        ? "border-ring bg-secondary"
                        : "border-border bg-card hover:border-ring/60 hover:bg-secondary/30",
                      !stats && !isOn && "opacity-70",
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium">
                        {personName(member.user)}
                      </span>
                      {isTodayView && (
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold",
                            status.className,
                          )}
                        >
                          {status.label}
                        </span>
                      )}
                    </span>
                    {/* Sayı ve açıklama aynı satırda */}
                    <span className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
                      <span className="text-base font-semibold tabular-nums">
                        {stats?.count ?? 0}
                      </span>
                      <span className="text-xs text-muted-foreground">ziyaret</span>
                      <span className="truncate text-xs text-subtle">· {detail}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Süzgeçler tablonun hemen üstünde */}
      <section aria-label="Süzgeçler" className="flex flex-col rounded-xl border border-border bg-card lg:shrink-0">
        {/* Süzgeçler: tek satır, dar ekranda alt alta */}
        <div className="flex flex-wrap items-center gap-1.5 px-3.5 py-2 lg:px-2.5 lg:py-1.5">
          <label htmlFor="visit-search-field" className="sr-only">
            Nerede aransın
          </label>
          <select
            id="visit-search-field"
            value={filters.field}
            onChange={(event) => update({ field: event.target.value as SearchField })}
            className={cn(controlClass, "border-input")}
          >
            {SEARCH_FIELDS.map((item) => (
              <option key={item} value={item}>
                {SEARCH_FIELD_OPTIONS[item]}
              </option>
            ))}
          </select>
          <div className="flex h-8 min-w-0 flex-[1_1_220px] items-center gap-2 rounded-md border border-input bg-popover px-2.5 focus-within:border-ring">
            <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
            <label htmlFor="visit-search" className="sr-only">
              {SEARCH_PLACEHOLDERS[filters.field]}
            </label>
            <input
              id="visit-search"
              type="search"
              list={filters.field === "firm" ? "visit-firm-suggestions" : undefined}
              autoComplete="off"
              placeholder={SEARCH_PLACEHOLDERS[filters.field]}
              value={filters.text}
              onChange={(event) => update({ text: event.target.value })}
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-subtle"
            />
            <datalist id="visit-firm-suggestions">
              {firmSuggestions.map((firm) => (
                <option key={firm} value={firm} />
              ))}
            </datalist>
          </div>

          <label htmlFor="visit-date" className="sr-only">
            Tarih
          </label>
          <select
            id="visit-date"
            value={filters.date}
            onChange={(event) => {
              const date = event.target.value as DateFilter;
              // Özel aralığa geçerken önceki dönemin günleri başlangıç olur
              if (date === "custom" && range && filters.date !== "all") {
                update({ date, from: filters.from || range.from, to: filters.to || range.to });
              } else {
                update({ date });
              }
            }}
            className={cn(
              controlClass,
              filters.date !== "all" ? "border-ring font-medium" : "border-input",
            )}
          >
            {DATE_FILTERS.map((item) => (
              <option key={item} value={item}>
                {item === "all" ? "Tüm tarihler" : DATE_FILTER_LABELS[item]}
              </option>
            ))}
          </select>

          {filters.date === "custom" && (
            <span className="flex items-center gap-1">
              <label htmlFor="visit-from" className="sr-only">
                Başlangıç
              </label>
              <input
                id="visit-from"
                type="date"
                value={filters.from}
                max={filters.to || today}
                onChange={(event) => update({ from: event.target.value })}
                className={cn(controlClass, "border-input")}
              />
              <span className="text-subtle">–</span>
              <label htmlFor="visit-to" className="sr-only">
                Bitiş
              </label>
              <input
                id="visit-to"
                type="date"
                value={filters.to}
                min={filters.from || undefined}
                max={today}
                onChange={(event) => update({ to: event.target.value })}
                className={cn(controlClass, "border-input")}
              />
            </span>
          )}

          <div className="w-[170px]">
            <MultiSelect
              id="visit-reps"
              label="Satışçı"
              allLabel="Tüm satışçılar"
              options={reps.map((rep) => ({
                value: rep.id,
                label: personName(rep),
                count: statsByRep.get(rep.id)?.count ?? 0,
              }))}
              selected={filters.reps}
              onChange={(next) => update({ reps: next })}
            />
          </div>

          <div className="w-[170px]">
            <MultiSelect
              id="visit-services"
              label="Hizmet"
              allLabel="Tüm hizmetler"
              options={interest.map((item) => ({
                value: item.service,
                label: SERVICE_LABELS[item.service],
                count: item.count,
              }))}
              selected={filters.services}
              onChange={(next) => update({ services: next })}
            />
          </div>

          <label htmlFor="visit-meeting" className="sr-only">
            Görüşme türü
          </label>
          <select
            id="visit-meeting"
            value={filters.meeting ?? ""}
            onChange={(event) =>
              update({ meeting: (event.target.value || null) as MeetingType | null })
            }
            className={cn(
              controlClass,
              filters.meeting ? "border-ring font-medium" : "border-input",
            )}
          >
            <option value="">Tüm görüşmeler</option>
            {MEETING_TYPES.map((item) => (
              <option key={item} value={item}>
                {MEETING_TYPE_LABELS[item]}
              </option>
            ))}
          </select>
        </div>

        {(chips.length > 0 ||
          (filters.from && filters.to && filters.from > filters.to)) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-3.5 py-1.5">
            {filters.from && filters.to && filters.from > filters.to && (
              <span className="text-xs text-warning">
                Başlangıç, bitişten sonra olamaz.
              </span>
            )}
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.remove}
                className="inline-flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 text-xs font-medium hover:bg-secondary/70"
              >
                {chip.label}
                <X className="size-3" aria-hidden />
                <span className="sr-only">süzgecini kaldır</span>
              </button>
            ))}
            {chips.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                className="ml-auto text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                Tümünü temizle
              </button>
            )}
          </div>
        )}

      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-2.5 text-sm text-warning"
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

      <section aria-label="Ziyaret listesi" className="min-w-0 lg:flex lg:min-h-0 lg:flex-col">
        {/* Dar ekran (telefon): sıkı kart listesi */}
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-card md:hidden">
          {isLoading ? (
            <li className="px-4 py-6 text-center text-sm text-muted-foreground">
              Ziyaretler yükleniyor...
            </li>
          ) : rows.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm text-muted-foreground">
              {emptyMessage}
            </li>
          ) : (
            rows.map((visit) => (
              <li key={visit.id}>
                <button
                  type="button"
                  aria-expanded={selectedId === visit.id}
                  onClick={() => selectVisit(visit)}
                  className={cn(
                    "flex w-full flex-col gap-0.5 px-3 py-2 text-left text-[13px]",
                    selectedId === visit.id ? "bg-secondary" : "hover:bg-secondary/40",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-medium">
                    {!visit.isRead && (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-sky-500"
                        aria-label="Yeni"
                      />
                    )}
                    <span className="truncate">{visit.firmName}</span>
                    <span className="ml-auto shrink-0 font-mono text-xs font-normal text-muted-foreground">
                      {formatShortDate(visit.date)} {formatClock(visit.visitedAt)}
                    </span>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {personName(visit.rep)} · {visit.contactName}
                    {visit.meetingType && ` · ${MEETING_TYPE_LABELS[visit.meetingType]}`}
                    {` · ${serviceText(visit).short}`}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>

        {/* Orta ve geniş ekran: sıkı tablo, başlık satırı kaydırırken sabit */}
        <div ref={fitToViewport} className="hidden overflow-auto rounded-xl border border-border bg-card md:block lg:relative lg:min-h-0">
          <table className="w-full min-w-[860px] table-fixed border-collapse text-[13px]">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="text-left text-xs text-subtle">
                                <th scope="col" aria-sort={sortAria("date")} className="w-[11%] border-b border-border px-3 py-2 font-medium">
                  <SortButton label="Tarih" column="date" sort={sort} onSort={toggleSort} />
                </th>
                                <th scope="col" aria-sort={sortAria("rep")} className="w-[14%] border-b border-border px-3 py-2 font-medium">
                  <SortButton label="Satışçı" column="rep" sort={sort} onSort={toggleSort} />
                </th>
                                <th scope="col" aria-sort={sortAria("firm")} className="w-[27%] border-b border-border px-3 py-2 font-medium">
                  <SortButton label="Firma" column="firm" sort={sort} onSort={toggleSort} />
                </th>
                                <th scope="col" className="w-[16%] border-b border-border px-3 py-2 font-medium">
                  Görüşülen
                </th>
                               <th scope="col" className="w-[9%] border-b border-border px-3 py-2 font-medium">
                  Tür
                </th>
                                  <th scope="col" className="w-[23%] border-b border-border px-3 py-2 font-medium">
                  Hizmetler
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                    Ziyaretler yükleniyor...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                    {emptyMessage}
                  </td>
                </tr>
              ) : (
                rows.map((visit) => {
                  const isSelected = selectedId === visit.id;
                  const services = serviceText(visit);
                  const fileCount = visit.attachments?.length ?? 0;
                  return (
                    <tr
                      key={visit.id}
                      onClick={() => selectVisit(visit)}
                      className={cn(
                        "cursor-pointer border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/40",
                        isSelected && "bg-secondary",
                      )}
                    >
                      <td className="whitespace-nowrap px-3 py-1.5 font-mono text-xs text-muted-foreground">
                        {formatShortDate(visit.date)}{" "}
                        <span className="text-subtle">{formatClock(visit.visitedAt)}</span>
                      </td>
                      <td className="truncate px-3 py-1.5">{personName(visit.rep)}</td>
                      <td className="px-3 py-1.5">
                        <button
                          type="button"
                          aria-expanded={isSelected}
                          title={visit.firmName}
                          onClick={(event) => {
                            // Satırın tıklamasıyla iki kez çalışmasın
                            event.stopPropagation();
                            selectVisit(visit);
                          }}
                          className="flex w-full min-w-0 items-center gap-1.5 rounded text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          {!visit.isRead && (
                            <span
                              className="size-1.5 shrink-0 rounded-full bg-sky-500"
                              aria-label="Yeni"
                            />
                          )}
                          <span className="truncate">{visit.firmName}</span>
                          {fileCount > 0 && (
                            <span
                              className="inline-flex shrink-0 items-center gap-0.5 text-xs font-normal text-subtle"
                              title={`${fileCount} dosya`}
                            >
                              <Paperclip className="size-3" aria-hidden />
                              {fileCount}
                            </span>
                          )}
                        </button>
                      </td>
                      <td
                        className="truncate px-3 py-1.5 text-muted-foreground"
                        title={visit.contactTitle ? `${visit.contactName} (${visit.contactTitle})` : visit.contactName}
                      >
                        {visit.contactName}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-xs text-muted-foreground">
                        {visit.meetingType ? MEETING_TYPE_LABELS[visit.meetingType] : "—"}
                      </td>
                      <td className="truncate px-3 py-1.5 text-xs" title={services.full}>
                        {services.short}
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
          {/* Ayrıntı da sayfayla aynı ölçüde */}
          <div className="person-card-scale">
            <VisitDetail
              key={selected.id}
              visit={selected}
              onClose={() => setSelectedId(null)}
            />
          </div>
        </SidePanel>
      )}
    </div>
  );
}
