"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardPaste,
  Copy,
  GraduationCap,
  House,
  Palmtree,
  FileDown,
  FileSpreadsheet,
  FileUp,
  Send,
  GripVertical,
  Pencil,
  LoaderCircle,
  Plus,
  Redo2,
  Scissors,
  Search,
  Stethoscope,
  Undo2,
  X,
} from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import {
  addIsgCheckNote,
  copyIsgMonth,
  deleteIsgCheckNote,
  updateIsgCheckNote,
  downloadIsgExcel,
  downloadIsgPdf,
  submitIsgPlan,
  createIsgEntry,
  createIsgFirms,
  listIsgFirm,
  unlistIsgFirm,
  searchIsgFirms,
  setIsgNickname,
  deleteIsgEntry,
  fetchIsgCalendar,
  ISG_DAY_KINDS,
  ISG_KIND_LABEL,
  ISG_STATUS_LABEL,
  saveIsgDayNote,
  moveIsgDay,
  undoIsgImport,
  updateIsgEntry,
  type IsgCalendar,
  type IsgCalendarFirm,
  type IsgCheckCategory,
  type IsgCheckNote,
  type IsgEntry,
  type IsgEntryKind,
  type IsgEntryStatus,
  type IsgFirmSearchResult,
  type IsgImportResult,
  type IsgImportUndo,
  type IsgPlan,
  answerIsgFirmMatch,
  fetchIsgFirmMatches,
  type IsgFirmMatch,
} from "@/lib/isg";
import { cn } from "@/lib/utils";

import { useIsgHistory, type IsgHistoryInput } from "./isg-history";
import { IsgImportBulk } from "./isg-import-bulk";
import { IsgImportPanel } from "./isg-import-panel";
import {
  ISG_CALENDAR_ZOOM_CLASS,
  SUGGEST_FIELD_CLASS,
  ExpertPicker,
  formatIsgDate,
  ISG_INPUT_CLASS,
  ISG_SELECT_CLASS,
  isgCalendarZoom,
  useIsgExpert,
} from "./isg-shared";
import { SuggestInput, type SuggestOption } from "./isg-suggest-input";

/* ---------- Tarih yardımcıları ("YYYY-MM-DD", UTC) ---------- */

function istanbulToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
  }).format(new Date());
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthIndex - 1 + delta, 1))
    .toISOString()
    .slice(0, 7);
}

function monthTitle(month: string): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthIndex - 1, 1)).toLocaleDateString(
    "tr-TR",
    {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    },
  );
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Ayı kapsayan haftalar, Pazartesi–Cumartesi (Pazar gösterilmez) */
function monthWeeks(month: string): string[][] {
  const [year, monthIndex] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, monthIndex - 1, 1));
  const last = new Date(Date.UTC(year, monthIndex, 0));
  const start = new Date(first);
  start.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));

  const weeks: string[][] = [];
  for (
    let cursor = new Date(start);
    cursor <= last;
    cursor.setUTCDate(cursor.getUTCDate() + 7)
  ) {
    const week: string[] = [];
    for (let day = 0; day < 6; day += 1) {
      const date = new Date(cursor);
      date.setUTCDate(cursor.getUTCDate() + day);
      week.push(iso(date));
    }
    // Ayın 1'i Pazar ise ilk hafta tamamen geçen aydadır
    if (week.some((date) => date.startsWith(month))) weeks.push(week);
  }
  return weeks;
}

const errorMessage = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Bir hata oluştu, tekrar deneyin.";

/* ---------- Sürükle-bırak verisi ---------- */

type Payload =
  // name: listede olmayan (havuzdan aranıp bulunan) firmanın adı
  | { type: "firm"; firmId: number; name?: string; foreign?: boolean }
  | { type: "kind"; kind: Exclude<IsgEntryKind, "VISIT"> }
  // expertId/date: başka uzmanın takviminden sürüklenen kayıt
  | { type: "entry"; entryId: number; expertId?: number; date?: string }
  // Yönetici: günün tamamı (tarih bandından sürüklenir)
  | { type: "day"; date: string; expertId: number; entryIds: number[] };

const DRAG_TYPE = "application/x-isg";

function setPayload(event: DragEvent, payload: Payload) {
  event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
  event.dataTransfer.setData("text/plain", "");
  // Takvimdeki kayıt: günler arasında taşınır, kontrol tablosuna kopyalanır
  event.dataTransfer.effectAllowed =
    payload.type === "entry" ? "copyMove" : "copy";
}

function readPayload(event: DragEvent): Payload | null {
  try {
    const raw = event.dataTransfer.getData(DRAG_TYPE);
    return raw ? (JSON.parse(raw) as Payload) : null;
  } catch {
    return null;
  }
}

/** Kaydırma, sayfanın alt ve üst kenarına bu kadar piksel kala başlar */
const SCROLL_EDGE = 110;
/** Kenarda bir karede en çok kayılan piksel */
const SCROLL_STEP = 12;

/**
 * Firma ya da kayıt sürüklenirken ekranın alt / üst kenarına yaklaşınca sayfa
 * kendiliğinden kayar: takvimden alttaki kontrol tablolarına tek seferde
 * bırakılabilsin. Kenara yaklaştıkça hızlanır.
 */
function useDragAutoScroll() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    let step = 0;
    let lastMove = 0;

    // Bilgisayarda sayfanın kutusu (main), telefonda pencerenin kendisi kayar
    const scroller = () => {
      const main = ref.current?.closest("main");
      return main && main.scrollHeight > main.clientHeight + 1
        ? main
        : document.scrollingElement;
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const tick = () => {
      // İmleç pencereden çıktıysa olay gelmez, kaydırma durur
      if (!step || performance.now() - lastMove > 400) {
        frame = 0;
        return;
      }
      scroller()?.scrollBy(0, step);
      frame = requestAnimationFrame(tick);
    };
    const onDragOver = (event: globalThis.DragEvent) => {
      if (!event.dataTransfer?.types.includes(DRAG_TYPE)) return;
      const box = scroller();
      if (!box) return;
      const page = box === document.scrollingElement;
      const rect = box.getBoundingClientRect();
      const top = page ? 0 : rect.top;
      const bottom = page
        ? window.innerHeight
        : Math.min(rect.bottom, window.innerHeight);
      const below = event.clientY - (bottom - SCROLL_EDGE);
      const above = top + SCROLL_EDGE - event.clientY;
      const depth = Math.min(Math.max(below, above) / SCROLL_EDGE, 1);
      step =
        depth > 0
          ? Math.ceil(depth * SCROLL_STEP) * (below > above ? 1 : -1)
          : 0;
      lastMove = performance.now();
      if (step && !frame) frame = requestAnimationFrame(tick);
    };

    document.addEventListener("dragover", onDragOver);
    document.addEventListener("drop", stop, true);
    document.addEventListener("dragend", stop, true);
    return () => {
      stop();
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("drop", stop, true);
      document.removeEventListener("dragend", stop, true);
    };
  }, []);
  return ref;
}

/* ---------- Kontrol işaretleri ----------
 * Uzmanların Excel'inin altındaki kontrol tabloları ve renkleri:
 *   mükerrer yazılanlar (sarı)            → EXTRA
 *   op. farklı uzmanda olan firmalar (yeşil) → FOREIGN
 *   op. bulunamayan firmalar (turuncu)     → UNREGISTERED
 *   iptal firmalar (kırmızı)               → ENDED
 *   op. olan burada olmayan firmalar        → planı eksik firmalar (ayrı liste)
 */
type EntryFlag =
  "EXTRA" | "ABSENT" | "FOREIGN" | "ASSIGNED" | "UNREGISTERED" | "ENDED";

const FLAG_INFO: Record<
  EntryFlag,
  {
    title: string;
    short: string;
    hint: string;
    stripe: string;
    dot: string;
    /** Ay görünümü: yazıyı kaydırmayan iç çizgi */
    inset: string;
    /** Planlanan kartın açık renk zemini */
    tint: string;
    /** Ay görünümü: Excel'deki gibi hücre dolgusu. Alttaki tablonun rengiyle aynı ton */
    fill: string;
  }
> = {
  EXTRA: {
    title: "MÜKERRER YAZILANLAR",
    short: "mükerrer",
    hint: "Firma ay içinde birden fazla kez yazılmış (tekrar)",
    stripe: "border-l-[#ffee4a]",
    fill: "bg-[#ffee4a] text-slate-950 dark:text-slate-950",
    inset: "shadow-[inset_3px_0_0_#ffee4a]",
    tint: "bg-yellow-50 border-yellow-200 dark:bg-yellow-950/40",
    dot: "bg-[#ffee4a]",
  },
  ABSENT: {
    title: "OP. OLAN BURADA OLMAYAN FİRMALAR",
    short: "burada olmayan",
    hint: "OSGB programında var, uzmanın listesinde yok",
    stripe: "border-l-slate-400",
    fill: "bg-slate-400 text-slate-950 dark:text-slate-950",
    inset: "shadow-[inset_3px_0_0_var(--color-slate-400)]",
    tint: "bg-slate-100 border-slate-300 dark:bg-slate-800/60",
    dot: "bg-slate-400",
  },
  FOREIGN: {
    title: "OP. FARKLI UZMANDA OLAN FİRMALAR",
    short: "farklı uzmanda",
    hint: "Firma başka bir uzmana atanmış",
    stripe: "border-l-sky-400",
    fill: "bg-sky-400 text-slate-950 dark:text-slate-950",
    inset: "shadow-[inset_3px_0_0_var(--color-sky-400)]",
    tint: "bg-sky-50 border-sky-200 dark:bg-sky-950/40",
    dot: "bg-sky-400",
  },
  ASSIGNED: {
    title: "GİDEN VE ATALI UZMAN",
    short: "giden ve atalı",
    hint: "Giden uzman ile atanmış uzman farklı",
    stripe: "border-l-violet-400",
    fill: "bg-violet-400 text-slate-950 dark:text-slate-950",
    inset: "shadow-[inset_3px_0_0_var(--color-violet-400)]",
    tint: "bg-violet-50 border-violet-200 dark:bg-violet-950/40",
    dot: "bg-violet-400",
  },
  UNREGISTERED: {
    title: "OP. BULUNAMAYAN FİRMALAR",
    short: "op. bulunamayan",
    hint: "OSGB firma listesinde bulunamadı, elle eklendi",
    stripe: "border-l-orange-400",
    fill: "bg-orange-400 text-slate-950 dark:text-slate-950",
    inset: "shadow-[inset_3px_0_0_var(--color-orange-400)]",
    tint: "bg-orange-50 border-orange-200 dark:bg-orange-950/40",
    dot: "bg-orange-400",
  },
  ENDED: {
    title: "İPTAL FİRMALAR",
    short: "iptal",
    hint: "Firma için hizmet bitti olarak işaretli",
    stripe: "border-l-red-400",
    fill: "bg-red-400 text-slate-950 dark:text-slate-950",
    inset: "shadow-[inset_3px_0_0_var(--color-red-400)]",
    tint: "bg-red-50 border-red-200 dark:bg-red-950/40",
    dot: "bg-red-400",
  },
};

const FLAG_ORDER: EntryFlag[] = [
  "EXTRA",
  "ABSENT",
  "FOREIGN",
  "ASSIGNED",
  "UNREGISTERED",
  "ENDED",
];

/**
 * Firma birden çok tablodaysa hücre tek renk alır: en önemlisi. Mükerrer en
 * sondadır, çünkü tekrar sayısı hücrede ayrıca yazar ("2 kez").
 */
const FLAG_RANK: EntryFlag[] = [
  "ENDED",
  "FOREIGN",
  "ASSIGNED",
  "UNREGISTERED",
  "ABSENT",
  "EXTRA",
];

/**
 * "Kontrolleri vurgula" açıkken işaretli kartlar ve firmalar renkli zeminle
 * öne çıkar, sorunsuz ziyaretler soluklaşır. Kapalıyken yalnız ince şerit.
 */
const HighlightContext = createContext(false);

/** Ay görünümü sıkı: ilk bakışta olabildiğince çok bilgi */
const CompactContext = createContext(false);

/** Kontrol tablosuna elle eklenen firma, takvimde o tablonun rengini alır */
const CATEGORY_FLAG: Partial<Record<IsgCheckCategory, EntryFlag>> = {
  MUKERRER: "EXTRA",
  OP_OLAN_BURADA_OLMAYAN: "ABSENT",
  OP_FARKLI_UZMANDA: "FOREIGN",
  GIDEN_VE_ATALI: "ASSIGNED",
  OP_BULUNAMAYAN: "UNREGISTERED",
  IPTAL: "ENDED",
};

/** Kendiliğinden bulunan işaret: mükerrer. Tablolardan gelenler sonra eklenir */
function computeFlags(
  entries: IsgEntry[],
  firmById: Map<number, IsgCalendarFirm>,
) {
  const visits = entries.filter(
    (entry) =>
      entry.kind === "VISIT" && entry.firmId && entry.status !== "MISSED",
  );
  // Mükerrer: firma ay içinde birden fazla kez yazılmış (tekrar gidiliyor)
  const perFirm = new Map<number, number>();
  for (const entry of visits)
    perFirm.set(entry.firmId!, (perFirm.get(entry.firmId!) ?? 0) + 1);

  // Yalnız mükerrer kendiliğinden işaretlenir; diğer kontrolleri uzman
  // tablolara kendisi ekler (eklenen firma takvimde o tablonun rengini alır)
  const flags = new Map<number, EntryFlag>();
  for (const entry of visits) {
    const firm = firmById.get(entry.firmId!);
    if (!firm) continue;
    if ((perFirm.get(firm.id) ?? 0) > 1) flags.set(entry.id, "EXTRA");
  }
  return flags;
}

/**
 * Taşınacak gün (ya da günden seçilen firmalar): yapıştırılan güne geçer, eski
 * günden kalkar. Yönetici başka uzmanın gününe de yapıştırabilir.
 */
type DayClip = {
  fromExpertId: number;
  fromExpertName: string;
  fromDate: string;
  entryIds: number[];
  labels: string[];
};
const CLIP_KEY = "isg-kopyalanan-gun";

/** Kopyalanan ay: başka aya geçince "Yapıştır" ile oraya eklenir */
type MonthClip = { expertId: number; month: string; count: number };

/** Aya topluca eklenen son kayıtlar: başka aydan kopya ya da Excel yüklemesi */
type BulkUndo = {
  kind: "copy" | "excel";
  /** Kopyalanan ay */
  from?: string;
  undo: IsgImportUndo;
};

const bulkUndoKey = (expertId: number, month: string) =>
  `isg-geri-al:${expertId}:${month}`;

/** Bildirim kapandıktan ya da sayfa yenilendikten sonra da geri alınabilsin */
function readBulkUndo(expertId: number, month: string): BulkUndo | null {
  try {
    const raw = window.localStorage.getItem(bulkUndoKey(expertId, month));
    return raw ? (JSON.parse(raw) as BulkUndo) : null;
  } catch {
    return null;
  }
}

function saveBulkUndo(expertId: number, month: string, value: BulkUndo | null) {
  try {
    const key = bulkUndoKey(expertId, month);
    if (value) window.localStorage.setItem(key, JSON.stringify(value));
    else window.localStorage.removeItem(key);
  } catch {
    // saklanamazsa yalnız bildirimdeki "Geri al" çalışır
  }
}

/**
 * İSG → Ziyaret Takvimi. Uzmanın aylık programı: firmalar sağda sabit
 * durur, sürüklenip bir güne bırakılır. Telefonda firmaya dokunup sonra
 * güne dokunarak da eklenir. Excel'in altındaki kontrol listesi (eksik
 * planlanan, başka uzmandaki, tekrar yazılan firmalar) üstte kendiliğinden çıkar.
 */
export function IsgCalendarScreen() {
  const expert = useIsgExpert();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { toasts, showToast, dismissToast } = useToasts();

  const today = istanbulToday();
  const monthParam = params.get("ay");
  const month =
    monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)
      ? monthParam
      : today.slice(0, 7);

  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data: IsgCalendar | null;
    error: string | null;
  } | null>(null);
  const [selected, setSelected] = useState<Payload | null>(null);
  const [openEntry, setOpenEntry] = useState<IsgEntry | null>(null);
  // Güne dokununca açılan ekleme paneli
  const [openDay, setOpenDay] = useState<string | null>(null);
  // "full": telefonda firma ekleme · "header": yalnız kiminle / bölge (bilgisayar)
  const [dayMode, setDayMode] = useState<"full" | "header">("full");
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [monthClip, setMonthClip] = useState<MonthClip | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  // Birden çok uzmanın dosyası bir arada seçildi
  const [bulkFiles, setBulkFiles] = useState<File[] | null>(null);
  const scrollRef = useDragAutoScroll();
  // Görünüm: bütün ay ya da tek hafta (geniş kutular)
  const [view, setView] = useState<"month" | "week">("month");
  const [weekIndex, setWeekIndex] = useState(0);
  // Sağdaki firma listesi gizlenebilir; tercih tarayıcıda hatırlanır
  // Taşınacak gün (başka aya ya da uzmanın takvimine geçince de durur)
  const [clip, setClip] = useState<DayClip | null>(() => {
    try {
      const raw = window.sessionStorage.getItem(CLIP_KEY);
      return raw ? (JSON.parse(raw) as DayClip) : null;
    } catch {
      return null;
    }
  });
  const saveClip = (value: DayClip | null) => {
    setClip(value);
    try {
      if (value) window.sessionStorage.setItem(CLIP_KEY, JSON.stringify(value));
      else window.sessionStorage.removeItem(CLIP_KEY);
    } catch {
      // saklanamazsa yalnız bu sayfada geçerli
    }
  };
  const [pasteTo, setPasteTo] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return window.localStorage.getItem("isg-firm-list-hidden") !== "1";
    } catch {
      return true;
    }
  });
  const toggleSidebar = (open: boolean) => {
    setSidebarOpen(open);
    try {
      window.localStorage.setItem("isg-firm-list-hidden", open ? "0" : "1");
    } catch {
      // tarayıcı saklamaya izin vermiyorsa yalnız bu sayfada geçerli
    }
  };

  const expertParam = expert.isSelf ? null : expert.expertId;
  const key = `${expert.expertId}:${month}:${version}`;
  const load = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    if (!expert.expertId) return;
    let cancelled = false;
    fetchIsgCalendar(month, expertParam)
      .then((data) => !cancelled && setResult({ key, data, error: null }))
      .catch(
        (err) =>
          !cancelled &&
          setResult((current) => ({
            key,
            data: current?.data ?? null,
            error: errorMessage(err),
          })),
      );
    return () => {
      cancelled = true;
    };
  }, [key, expert.expertId, expertParam, month]);

  // Başka ay ya da uzmana geçerken eski ayın kayıtları gösterilmesin
  const data =
    result?.data &&
    result.data.month === month &&
    result.key.split(":")[0] === String(expert.expertId)
      ? result.data
      : null;
  const loading = result?.key !== key;
  const error = result?.error ?? null;

  /** Ekrandaki takvimi sunucuya sormadan günceller (kaydedilen değişiklikler için) */
  const updateData = useCallback(
    (change: (data: IsgCalendar) => IsgCalendar) =>
      setResult((current) => {
        if (!current?.data) return current;
        const next = change(current.data);
        // Gönderilmiş planda yapılan değişiklik: "tekrar gönder" uyarısı çıksın
        const plan = next.plan && { ...next.plan, changedAfterSubmit: true };
        return { ...current, data: { ...next, plan } };
      }),
    [],
  );

  // Esc: kopyalananı bırak (yapıştırma onayı açık değilse)
  useEffect(() => {
    if (!clip || pasteTo) return;
    const onKey = (event: KeyboardEvent) =>
      event.key === "Escape" && saveClip(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Esc: kopyalanan ayı bırak
  useEffect(() => {
    if (!monthClip) return;
    const onKey = (event: KeyboardEvent) =>
      event.key === "Escape" && setMonthClip(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [monthClip]);

  // Esc: dokunarak ekleme seçimini bırak
  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) =>
      event.key === "Escape" && setSelected(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const setMonth = (next: string) => {
    const query = new URLSearchParams(params.toString());
    if (next === today.slice(0, 7)) query.delete("ay");
    else query.set("ay", next);
    const text = query.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  };

  const weeks = useMemo(() => monthWeeks(month), [month]);
  // Renkler artık her zaman hücrede; ayrı vurgu modu yok
  const highlight = false;
  // Ay görünümü: her sütun aynı haftagünü, pazartesi solda (Excel'deki gibi).
  // Hafta görünümünde gösterilen hafta (ay değişince ilk haftaya, bu ayda bugünün haftasına)
  const safeWeek = Math.min(weekIndex, weeks.length - 1);
  const visibleWeeks =
    view === "week" ? weeks.slice(safeWeek, safeWeek + 1) : weeks;
  const openWeekView = () => {
    const todayWeek = weeks.findIndex((week) => week.includes(today));
    setWeekIndex(todayWeek >= 0 ? todayWeek : 0);
    setView("week");
  };
  const entries = useMemo(() => data?.entries ?? [], [data]);
  const firms = useMemo(() => data?.firms ?? [], [data]);
  const firmById = useMemo(
    () => new Map(firms.map((firm) => [firm.id, firm])),
    [firms],
  );

  const entriesByDay = useMemo(() => {
    const map = new Map<string, IsgEntry[]>();
    for (const entry of [...entries].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.id - b.id,
    )) {
      const list = map.get(entry.date) ?? [];
      list.push(entry);
      map.set(entry.date, list);
    }
    return map;
  }, [entries]);

  const notes = useMemo(
    () => new Map((data?.dayNotes ?? []).map((note) => [note.date, note.text])),
    [data],
  );
  // Kokpit'teki hekimler, firmalarda ve kayıtlarda geçen hekim adları
  const physicianOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const name of [
      ...(data?.physicians ?? []),
      ...(data?.firms ?? []).map((firm) => firm.physicianName),
      ...(data?.entries ?? []).map((entry) => entry.physicianName),
    ]) {
      const clean = name?.replace(/^dr\.?\s*/i, "").trim();
      if (clean) names.set(clean.toLocaleUpperCase("tr-TR"), clean);
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b, "tr"));
  }, [data]);
  const physicianChoices = useMemo(
    () => physicianOptions.map((name) => `Dr. ${name}`),
    [physicianOptions],
  );
  const companions = useMemo(
    () =>
      new Map(
        (data?.dayNotes ?? []).map((note) => [note.date, note.companion ?? ""]),
      ),
    [data],
  );

  /** Firmanın bu ayki planlanan (gidilmedi hariç) ve gidilen ziyaretleri */
  const counts = useMemo(() => {
    const map = new Map<number, { planned: number; done: number }>();
    for (const entry of entries) {
      if (entry.kind !== "VISIT" || !entry.firmId) continue;
      const count = map.get(entry.firmId) ?? { planned: 0, done: 0 };
      if (entry.status !== "MISSED") count.planned += 1;
      if (entry.status === "DONE") count.done += 1;
      map.set(entry.firmId, count);
    }
    return map;
  }, [entries]);

  /* ---------- Kontroller (Excel'in altındaki elle yapılan liste) ---------- */

  const checks = useMemo(() => {
    // Uzmanın gittiği firmalar: listesindekiler (atama sayılmaz)
    const ownActive = firms.filter(
      (firm) => firm.isListed && firm.status === "ACTIVE",
    );
    const missing = ownActive
      .map((firm) => ({ firm, planned: counts.get(firm.id)?.planned ?? 0 }))
      .filter(({ firm, planned }) => planned < firm.monthlyVisits);

    // Sistemin kendi bulduğu işaretler (tablolardaki "otomatik" satırlar)
    const autoFlags = computeFlags(entries, firmById);
    const flagged = Object.fromEntries(
      FLAG_ORDER.map((flag) => [
        flag,
        entries.filter((entry) => autoFlags.get(entry.id) === flag),
      ]),
    ) as Record<EntryFlag, IsgEntry[]>;

    // Firmanın eklendiği tablolar; firma birden çok tabloda olabilir
    const manualByFirm = new Map<number, Set<EntryFlag>>();
    for (const note of data?.checkNotes ?? []) {
      const flag = CATEGORY_FLAG[note.category];
      // Eski notlarda firma bağı yoksa yazılan ad firmayla eşleştirilir
      const text = note.text.trim().toLocaleLowerCase("tr-TR");
      const firmId =
        note.firmId ??
        firms.find(
          (firm) =>
            firm.displayName.toLocaleLowerCase("tr-TR") === text ||
            firm.name.toLocaleLowerCase("tr-TR") === text,
        )?.id;
      if (firmId && flag)
        manualByFirm.set(
          firmId,
          (manualByFirm.get(firmId) ?? new Set()).add(flag),
        );
    }
    const sorted = (set: Set<EntryFlag>) =>
      FLAG_RANK.filter((flag) => set.has(flag));

    // Takvimdeki işaretler, en önemlisi başta: rengi ilki verir
    const flags = new Map<number, EntryFlag[]>();
    const byFirm = new Map(
      [...manualByFirm].map(([firmId, set]) => [firmId, new Set(set)]),
    );
    for (const entry of entries) {
      if (entry.kind !== "VISIT" || !entry.firmId) continue;
      const auto = autoFlags.get(entry.id);
      const found = new Set(manualByFirm.get(entry.firmId));
      if (auto) found.add(auto);
      if (!found.size) continue;
      flags.set(entry.id, sorted(found));
      if (auto)
        byFirm.set(
          entry.firmId,
          (byFirm.get(entry.firmId) ?? new Set()).add(auto),
        );
    }
    // Sağdaki listede firmanın bu ayki işaretleri
    const firmFlags = new Map(
      [...byFirm].map(([firmId, set]) => [firmId, sorted(set)]),
    );

    return { missing, flags, flagged, firmFlags };
  }, [firms, entries, counts, firmById, data?.checkNotes]);

  /* ---------- İşlemler ---------- */

  /** Kısa gün adı: "9 Aralık" */
  const dayShort = (date: string) =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString("tr-TR", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });

  const history = useIsgHistory(expert.expertId, {
    onDone: (step, direction) => {
      // Önceki bildirimlerin "Geri al"ı artık geçersiz
      for (const toast of toasts)
        if (toast.kind === "success") dismissToast(toast.id);
      showToast({
        kind: "success",
        title: `${direction === "undo" ? "Geri alındı" : "Yeniden yapıldı"}: ${step.label}`,
      });
      const target =
        direction === "undo" ? step.months.before : step.months.after;
      if (target === month || step.expertId !== expert.expertId) load();
      else setMonth(target);
    },
    onError: (err) => {
      showToast({
        kind: "error",
        title: "Bu işlem geri / ileri alınamadı.",
        description: `${errorMessage(err)} Kayıt bu arada değişmiş olabilir.`,
      });
      load();
    },
  });

  /** İşlemi geçmişe yazar (yukarıdaki geri / ileri al düğmeleri) */
  const remember = (step: IsgHistoryInput) =>
    history.record(expert.expertId ?? 0, step);

  /** İşlemi geçmişe yazar ve "Geri al" düğmeli bildirim gösterir */
  const rememberWithToast = (
    step: IsgHistoryInput,
    title: string,
    description?: string,
  ) => {
    const id = remember(step);
    showToast({
      kind: "success",
      title,
      description,
      actionLabel: "Geri al",
      onAction: () => void history.undoStep(id),
    });
  };

  const entryId = (entry: IsgEntry) => history.resolveId("entry", entry.id);

  /** Silinen kaydı bütün bilgileriyle yeniden açar */
  const restoreEntry = async (entry: IsgEntry) => {
    const created = await createIsgEntry({
      expertId: entry.expertId,
      date: entry.date,
      kind: entry.kind,
      firmId: entry.firmId,
      withPhysician: entry.withPhysician,
      physicianName: entry.physicianName,
      note: entry.note,
    });
    history.replaceId("entry", entry.id, created.id);
    await updateIsgEntry(created.id, {
      status: entry.status,
      sortOrder: Math.min(entry.sortOrder, 1000),
    });
  };

  const removeAll = (list: IsgEntry[]) =>
    Promise.all(list.map((entry) => deleteIsgEntry(entryId(entry))));
  const restoreAll = async (list: IsgEntry[]) => {
    for (const entry of list) await restoreEntry(entry);
  };

  const monthsOf = (before: string, after = before) => ({
    before: before.slice(0, 7),
    after: after.slice(0, 7),
  });

  const addedStep = (list: IsgEntry[], label: string): IsgHistoryInput => ({
    label,
    months: monthsOf(list[0].date),
    undo: () => removeAll(list),
    redo: () => restoreAll(list),
  });

  /** Kaydın değişen alanları (gün, durum, hekim, not) */
  const changedStep = (
    before: IsgEntry,
    after: IsgEntry,
    label: string,
  ): IsgHistoryInput => {
    const moved = before.date !== after.date;
    const fields = (entry: IsgEntry) => ({
      ...(moved
        ? { date: entry.date, sortOrder: Math.min(entry.sortOrder, 1000) }
        : {}),
      ...(before.status !== after.status ? { status: entry.status } : {}),
      ...(before.note !== after.note ? { note: entry.note } : {}),
      ...(before.withPhysician !== after.withPhysician ||
      before.physicianName !== after.physicianName
        ? {
            withPhysician: entry.withPhysician,
            physicianName: entry.physicianName,
          }
        : {}),
    });
    return {
      label,
      months: monthsOf(before.date, after.date),
      undo: () => updateIsgEntry(entryId(before), fields(before)),
      redo: () => updateIsgEntry(entryId(before), fields(after)),
    };
  };

  const addToDay = async (
    payload: Payload,
    date: string,
    options: { quiet?: boolean } = {},
  ): Promise<IsgEntry | null> => {
    if (!data) return null;

    if (payload.type === "day") return null;
    if (payload.type === "entry") {
      const entry = entries.find((item) => item.id === payload.entryId);
      if (!entry || entry.date === date) return null;
      // Hemen taşı, sunucu reddederse geri yükle
      updateData((current) => ({
        ...current,
        entries: current.entries.map((item) =>
          item.id === entry.id ? { ...item, date, sortOrder: 9999 } : item,
        ),
      }));
      try {
        const updated = await updateIsgEntry(entry.id, { date });
        updateData((current) => ({
          ...current,
          entries: current.entries.map((item) =>
            item.id === updated.id ? updated : item,
          ),
        }));
        rememberWithToast(
          changedStep(
            entry,
            updated,
            `${entryLabel(entry, firmById)} taşındı, ${dayShort(entry.date)} → ${dayShort(date)}`,
          ),
          `${dayShort(date)} gününe taşındı.`,
        );
      } catch (err) {
        showToast({ kind: "error", title: errorMessage(err) });
        load();
      }
      return null;
    }

    try {
      const firm =
        payload.type === "firm" ? firmById.get(payload.firmId) : null;
      if (
        firm &&
        entriesByDay.get(date)?.some((entry) => entry.firmId === firm.id)
      ) {
        showToast({
          kind: "error",
          title: `${firm.displayName} bu günde zaten var.`,
        });
        return null;
      }
      const entry = await createIsgEntry({
        expertId: expertParam,
        date,
        kind: payload.type === "firm" ? "VISIT" : payload.kind,
        firmId: payload.type === "firm" ? payload.firmId : null,
      });
      updateData((current) => ({
        ...current,
        entries: [...current.entries, entry],
      }));
      // Listede olmayan firmanın adı ve bilgisi için takvim yenilensin
      const poolFirm = payload.type === "firm" && !firm;
      if (poolFirm) load();
      if (!options.quiet) {
        const label =
          payload.type === "firm"
            ? (firm?.displayName ?? payload.name ?? "Firma")
            : ISG_KIND_LABEL[payload.kind];
        rememberWithToast(
          addedStep([entry], `${label} eklendi, ${dayShort(date)}`),
          `${label} ${dayShort(date)} gününe eklendi.`,
        );
      }
      return entry;
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
      return null;
    }
  };

  /**
   * Takvimdeki boş satıra firma adı yazıldı (Excel'deki gibi). Sırayla:
   * listemdeki firma → bütün listedeki aynı adlı firma → yoksa yeni firma
   * (uzmanın kendi listesine) açılır ve o güne konur.
   */
  const typeFirm = async (
    date: string,
    raw: string,
    picked?: { firmId: number; name: string; foreign?: boolean },
  ) => {
    // Öneriden seçildi: hangi firma olduğu belli
    if (picked) {
      await addToDay({ type: "firm", ...picked }, date);
      return;
    }
    const text = raw.trim().replace(/\s+/g, " ");
    if (text.length < 2) return;
    const key = (value: string | null | undefined) =>
      (value ?? "").trim().toLocaleLowerCase("tr-TR");
    const wanted = key(text);
    // Takvimdeki kısa ad birden çok firmaya uyabilir: unvan tutmuyorsa ve ad
    // tek firmaya uymuyorsa yanlış firma konmasın, kullanıcı listeden seçsin
    const pick = <T extends { name: string; displayName: string }>(
      firms: T[],
    ): T | "many" | undefined => {
      const exact = firms.find((firm) => key(firm.name) === wanted);
      if (exact) return exact;
      const same = firms.filter((firm) => key(firm.displayName) === wanted);
      if (same.length) return same.length > 1 ? "many" : same[0];
      // Unvanın başı yazıldıysa ("LANDERS ALÜMİNYUM") yeni firma açılmasın
      const starts = firms.filter((firm) =>
        key(firm.name).startsWith(`${wanted} `),
      );
      return starts.length > 1 ? "many" : starts[0];
    };
    const askToChoose = () =>
      showToast({
        kind: "error",
        title: `“${text}” adıyla birden çok firma var.`,
        description: "Sağdaki listede arayıp doğru olanı güne sürükleyin.",
      });
    const mine = pick(
      (data?.firms ?? []).filter(
        (firm) => firm.isListed && firm.status === "ACTIVE",
      ),
    );
    if (mine === "many") {
      askToChoose();
      return;
    }
    if (mine) {
      await addToDay({ type: "firm", firmId: mine.id }, date);
      return;
    }
    try {
      const found = pick(await searchIsgFirms(text, expertParam));
      if (found === "many") {
        askToChoose();
        return;
      }
      if (found) {
        await addToDay(
          {
            type: "firm",
            firmId: found.id,
            name: found.displayName,
            foreign: found.expertId !== null,
          },
          date,
        );
        return;
      }
      const result = await createIsgFirms({
        expertId: expertParam,
        names: [text],
        list: true,
      });
      const firmId = result.firmIds[0];
      if (!firmId) return;
      remember(listStep(firmId, text, true));
      await addToDay({ type: "firm", firmId, name: text }, date);
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  /** Firmayı listeye ekleme / listeden çıkarma (atama değişmez) */
  const listStep = (
    firmId: number,
    name: string,
    listed: boolean,
  ): IsgHistoryInput => {
    const owner = expertParam;
    const add = () => listIsgFirm(firmId, owner);
    const remove = () => unlistIsgFirm(firmId, owner);
    return {
      label: `${name} ${listed ? "listeye eklendi" : "listeden çıkarıldı"}`,
      months: monthsOf(month),
      undo: listed ? remove : add,
      redo: listed ? add : remove,
    };
  };

  /** Yönetici: kayıtları bir uzmandan / günden ötekine taşır */
  const moveBetween = async (
    from: { expertId: number; date: string },
    to: { expertId: number; date: string },
    entryIds: number[],
  ) => {
    // İki günün önceki hali: hedefte zaten olduğu için silinenler ve gün
    // başlıkları da geri gelebilsin
    const readDay = async (side: { expertId: number; date: string }) => {
      const calendar = await fetchIsgCalendar(
        side.date.slice(0, 7),
        side.expertId,
      );
      return {
        ...side,
        entries: calendar.entries.filter((item) => item.date === side.date),
        note: calendar.dayNotes.find((item) => item.date === side.date),
      };
    };
    const [source, target] = await Promise.all([readDay(from), readDay(to)]);
    const chosen = source.entries.filter((item) => entryIds.includes(item.id));
    const existed = (item: IsgEntry) =>
      target.entries.some((other) =>
        item.firmId
          ? other.firmId === item.firmId
          : !other.firmId && other.kind === item.kind,
      );
    const merged = chosen.filter(existed);
    const moved = chosen.filter((item) => !existed(item));
    const wholeDay = chosen.length === source.entries.length;

    const move = (
      a: { expertId: number; date: string },
      b: { expertId: number; date: string },
      list: IsgEntry[],
    ) =>
      moveIsgDay({
        fromExpertId: a.expertId,
        fromDate: a.date,
        toExpertId: b.expertId,
        toDate: b.date,
        entryIds: list.map(entryId),
      });
    const result = await move(from, to, chosen);
    const name =
      expert.experts.find((item) => item.id === to.expertId)?.name ?? "uzman";
    const count = result.moved + result.merged;
    // Aynı takvimde gün değişiyorsa uzman adı yazılmaz
    const place =
      from.expertId === to.expertId
        ? dayShort(to.date)
        : `${name} · ${dayShort(to.date)}`;
    rememberWithToast(
      {
        label: `${count} kayıt taşındı, ${place}`,
        months: monthsOf(
          from.expertId === expert.expertId ? from.date : to.date,
          to.expertId === expert.expertId ? to.date : from.date,
        ),
        undo: async () => {
          if (moved.length) {
            await move(to, from, moved);
            for (const item of moved)
              await updateIsgEntry(entryId(item), {
                sortOrder: Math.min(item.sortOrder, 1000),
              });
          }
          await restoreAll(merged);
          if (wholeDay && source.note)
            for (const side of [source, target])
              await saveIsgDayNote({
                expertId: side.expertId,
                date: side.date,
                text: side.note?.text ?? "",
                companion: side.note?.companion ?? "",
              });
        },
        redo: () => move(from, to, chosen),
      },
      `${count} kayıt ${place} gününe taşındı.`,
      result.merged
        ? `${result.merged} firma hedef günde zaten vardı; kaynaktan silindi.`
        : undefined,
    );
    load();
  };

  const moveOrWarn = async (...args: Parameters<typeof moveBetween>) => {
    try {
      await moveBetween(...args);
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
      load();
    }
  };

  const onDrop = (event: DragEvent, date: string) => {
    event.preventDefault();
    setDropTarget(null);
    const payload = readPayload(event);
    if (!payload || !expert.expertId) return;
    // Yandaki uzmanın takviminden gelen kayıt ya da gün
    if (payload.type === "day" && payload.expertId !== expert.expertId) {
      void moveOrWarn(
        { expertId: payload.expertId, date: payload.date },
        { expertId: expert.expertId, date },
        payload.entryIds,
      );
      return;
    }
    if (
      payload.type === "entry" &&
      payload.expertId &&
      payload.expertId !== expert.expertId &&
      payload.date
    ) {
      void moveOrWarn(
        { expertId: payload.expertId, date: payload.date },
        { expertId: expert.expertId, date },
        [payload.entryId],
      );
      return;
    }
    if (payload.type === "day") return;
    void addToDay(payload, date);
  };

  const replaceEntry = (entry: IsgEntry) =>
    updateData((current) => ({
      ...current,
      entries: current.entries.map((item) =>
        item.id === entry.id ? entry : item,
      ),
    }));

  const removeEntry = (id: number) =>
    updateData((current) => ({
      ...current,
      entries: current.entries.filter((item) => item.id !== id),
    }));

  /** Alttaki tablolara satır ekleme / silme */
  const checkNoteStep = (
    row: IsgCheckNote,
    added: boolean,
  ): IsgHistoryInput => {
    const owner = expertParam;
    const add = async () => {
      const created = await addIsgCheckNote({
        expertId: owner,
        month,
        category: row.category,
        text: row.text,
        firmId: row.firmId,
        note: row.note,
      });
      history.replaceId("note", row.id, created.id);
    };
    const remove = () => deleteIsgCheckNote(history.resolveId("note", row.id));
    return {
      label: `Tablo satırı ${added ? "eklendi" : "silindi"}, ${row.text}`,
      months: monthsOf(month),
      undo: added ? remove : add,
      redo: added ? add : remove,
    };
  };

  const addCheckNote = async (
    category: IsgCheckCategory,
    text: string,
    firmId: number | null,
    note: string | null = null,
  ) => {
    try {
      const created = await addIsgCheckNote({
        expertId: expertParam,
        month,
        category,
        text,
        firmId,
        note,
      });
      remember(checkNoteStep(created, true));
      setResult((current) =>
        current?.data
          ? {
              ...current,
              data: {
                ...current.data,
                checkNotes: [...current.data.checkNotes, created],
              },
            }
          : current,
      );
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
      throw err;
    }
  };

  const updateCheckNote = async (id: number, note: string | null) => {
    const before = data?.checkNotes.find((item) => item.id === id);
    try {
      const updated = await updateIsgCheckNote(id, note);
      if (before && before.note !== updated.note) {
        const write = (value: string | null) =>
          updateIsgCheckNote(history.resolveId("note", id), value);
        remember({
          label: `Açıklama değişti, ${updated.text}`,
          months: monthsOf(month),
          undo: () => write(before.note),
          redo: () => write(updated.note),
        });
      }
      updateData((current) => ({
        ...current,
        checkNotes: current.checkNotes.map((item) =>
          item.id === id ? updated : item,
        ),
      }));
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  const deleteCheckNote = async (id: number) => {
    const row = data?.checkNotes.find((item) => item.id === id);
    try {
      await deleteIsgCheckNote(id);
      if (row) remember(checkNoteStep(row, false));
      setResult((current) =>
        current?.data
          ? {
              ...current,
              data: {
                ...current.data,
                checkNotes: current.data.checkNotes.filter(
                  (note) => note.id !== id,
                ),
              },
            }
          : current,
      );
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  /** Gün başlığı: bölge ya da kiminle (yalnız değişen alan gönderilir) */
  const saveDay = async (
    date: string,
    field: "text" | "companion",
    value: string,
  ) => {
    const before = (field === "text" ? notes : companions).get(date) ?? "";
    if (before === value.trim()) return;
    const owner = expertParam;
    try {
      const note = await saveIsgDayNote({
        expertId: expertParam,
        date,
        [field]: value,
      });
      const write = (text: string) =>
        saveIsgDayNote({ expertId: owner, date, [field]: text });
      remember({
        label: `${field === "text" ? "Bölge" : "Kiminle"} değişti, ${dayShort(date)}`,
        months: monthsOf(date),
        undo: () => write(before),
        redo: () => write(value.trim()),
      });
      updateData((current) => {
        const others = current.dayNotes.filter((item) => item.date !== date);
        return {
          ...current,
          dayNotes: note.text || note.companion ? [...others, note] : others,
        };
      });
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  /** Silinip geri gelen kayıtların numarası değişmiştir; güncelleri gönderilir */
  const currentIds = (undo: IsgImportUndo): IsgImportUndo => ({
    ...undo,
    entryIds: undo.entryIds.map((id) => history.resolveId("entry", id)),
    checkNoteIds: undo.checkNoteIds.map((id) => history.resolveId("note", id)),
  });

  /** Toplu eklenen kayıtları siler; gidildi / gidilmedi işaretlenenler kalır */
  const undoBulk = async ({ kind, undo }: BulkUndo, inMonth = month) => {
    try {
      const { deleted } = await undoIsgImport({
        expertId: expertParam,
        month: inMonth,
        undo: currentIds(undo),
      });
      if (expert.expertId) {
        saveBulkUndo(expert.expertId, inMonth, null);
        history.dropBulk(expert.expertId, inMonth);
      }
      showToast({
        kind: "success",
        title: `${kind === "copy" ? "Kopyalama" : "Yükleme"} geri alındı, ${deleted} kayıt silindi.`,
      });
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    } finally {
      load();
    }
  };

  // Silinecek kayıt kalmadıysa düğme görünmez
  const bulkUndo =
    data && expert.expertId ? readBulkUndo(expert.expertId, month) : null;
  const bulkIds = new Set(bulkUndo?.undo.entryIds);
  const bulkLeft = entries.filter(
    (entry) => bulkIds.has(entry.id) && entry.status === "PLANNED",
  ).length;

  /** Kopyalama ve Excel yüklemesi de tek adımda geri alınır */
  const bulkStep = (
    last: BulkUndo,
    inMonth: string,
    label: string,
  ): IsgHistoryInput => {
    const owner = expertParam;
    const ownerId = expert.expertId;
    let undo = last.undo;
    return {
      label,
      bulk: true,
      months: monthsOf(inMonth),
      undo: async () => {
        await undoIsgImport({
          expertId: owner,
          month: inMonth,
          undo: currentIds(undo),
        });
        if (ownerId) saveBulkUndo(ownerId, inMonth, null);
      },
      redo:
        last.kind === "copy" && last.from
          ? async () => {
              const again = await copyIsgMonth({
                expertId: owner,
                month: inMonth,
                from: last.from!,
              });
              // Kopyanın üstünde sonradan yapılanlar da yeniden yapılabilsin
              if (again.undo.entryIds.length === undo.entryIds.length)
                undo.entryIds.forEach((id, index) =>
                  history.replaceId("entry", id, again.undo.entryIds[index]),
                );
              undo = again.undo;
              if (ownerId) saveBulkUndo(ownerId, inMonth, { ...last, undo });
            }
          : null,
    };
  };

  const askUndoBulk = () => {
    if (!bulkUndo) return;
    const copy = bulkUndo.kind === "copy";
    showToast({
      kind: "confirm",
      danger: true,
      title: `${copy ? `${monthTitle(bulkUndo.from ?? shiftMonth(month, -1))} planından kopyalanan` : "Excel'den yüklenen"} ${bulkLeft} kayıt silinsin mi?`,
      description:
        "Sonradan elle ekledikleriniz ve gidildi / gidilmedi işaretledikleriniz kalır.",
      actionLabel: "Geri al",
      onAction: () => void undoBulk(bulkUndo),
    });
  };

  /** Kopyalanan ayı açık olan aya ekler; o ayda olanlar kalır */
  const pasteMonth = async (from: string) => {
    const to = month;
    setCopying(true);
    try {
      const result = await copyIsgMonth({
        expertId: expertParam,
        month: to,
        from,
      });
      const last: BulkUndo = { kind: "copy", from, undo: result.undo };
      if (expert.expertId && result.copied)
        saveBulkUndo(expert.expertId, to, last);
      const details = [
        result.existing &&
          `${result.existing} kayıt o ayda zaten vardı, yeniden eklenmedi.`,
        result.skipped &&
          `${result.skipped} kayıt atlandı: o ayda 5. haftası olmayan günler.`,
        result.copied && "Her kayıt aynı haftanın aynı gününe geldi.",
      ].filter(Boolean);
      const title = `${monthTitle(from)} planından ${monthTitle(to)} ayına ${result.copied} kayıt kopyalandı.`;
      const description = details.join(" ") || undefined;
      if (result.copied)
        rememberWithToast(
          bulkStep(
            last,
            to,
            `${monthTitle(from)} → ${monthTitle(to)} kopyası, ${result.copied} kayıt`,
          ),
          title,
          description,
        );
      else showToast({ kind: "success", title, description });
      setMonthClip(null);
      load();
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    } finally {
      setCopying(false);
    }
  };

  /** Excel programı takvime yazıldı: özet ve geri alma */
  const onImported = (result: IsgImportResult) => {
    setImporting(false);
    load();
    const added = result.visits + result.dayWorks;
    const details = [
      result.createdFirms && `${result.createdFirms} yeni firma açıldı`,
      result.checks && `${result.checks} kontrol satırı eklendi`,
      result.shortNames &&
        `${result.shortNames} firmanın takvimdeki adı Excel'den alındı`,
      result.existing && `${result.existing} kayıt takvimde zaten vardı`,
      result.skipped && `${result.skipped} ziyaret atlandı`,
    ].filter(Boolean);
    const last: BulkUndo = { kind: "excel", undo: result.undo };
    if (expert.expertId && added) saveBulkUndo(expert.expertId, month, last);
    const changed =
      added + result.createdFirms + result.checks + result.shortNames > 0;
    const title = added
      ? `${result.visits} ziyaret ve ${result.dayWorks} gün işi takvime eklendi.`
      : result.shortNames
        ? "Firma adları Excel'deki gibi güncellendi."
        : "Eklenecek yeni kayıt yoktu.";
    const description = details.length ? `${details.join(", ")}.` : undefined;
    if (changed)
      rememberWithToast(
        bulkStep(last, month, `Excel yüklemesi, ${added} kayıt`),
        title,
        description,
      );
    else showToast({ kind: "success", title, description });
  };

  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const downloadExcel = async () => {
    setDownloading(true);
    try {
      await downloadIsgExcel(month, expertParam);
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    } finally {
      setDownloading(false);
    }
  };
  const downloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadIsgPdf(month, expertParam);
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    } finally {
      setDownloadingPdf(false);
    }
  };

  // Ctrl+Z geri al · Ctrl+Y / Ctrl+Shift+Z ileri al (yazı yazılırken değil)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const pressed = event.key.toLocaleLowerCase("en-US");
      const back = pressed === "z" && !event.shiftKey;
      const forward = pressed === "y" || (pressed === "z" && event.shiftKey);
      if (!back && !forward) return;
      const target = event.target as HTMLElement | null;
      const typing =
        !!target?.isContentEditable ||
        (!!target?.matches("input, textarea, select") &&
          // Takvimdeki boş "firma yaz" satırı: geri alınacak yazı yok
          !(
            target instanceof HTMLInputElement &&
            target.dataset.firmaSatiri !== undefined &&
            !target.value
          ));
      if (typing || document.querySelector('[role="dialog"], dialog[open]'))
        return;
      event.preventDefault();
      if (event.repeat) return;
      if (back) void history.undo();
      else void history.redo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Takvime yazarken önerilenler: uzmanın listesindeki firmalar
  const firmOptions = useMemo(
    () =>
      (data?.firms ?? [])
        .filter((firm) => firm.isListed && firm.status === "ACTIVE")
        .map(firmOption),
    [data],
  );

  const choices = useMemo(
    () => ({ physicians: physicianChoices, firms: firmOptions, expertParam }),
    [physicianChoices, firmOptions, expertParam],
  );

  const monthEmpty = !loading && entries.length === 0;
  // Kopyalanan ay yalnız kendi uzmanında geçerli; aynı aya yapıştırılmaz
  const activeClip = monthClip?.expertId === expert.expertId ? monthClip : null;
  const pasteFrom =
    activeClip && activeClip.month !== month ? activeClip : null;
  const selectedLabel =
    selected?.type === "firm"
      ? (firmById.get(selected.firmId)?.displayName ?? selected.name)
      : selected?.type === "kind"
        ? ISG_KIND_LABEL[selected.kind]
        : null;

  return (
    // Ekran tarayıcıdaki %80 görünümü gibi: daha çok gün ve firma sığar
    <ChoicesContext.Provider value={choices}>
      <div
        ref={scrollRef}
        className={cn(ISG_CALENDAR_ZOOM_CLASS, "flex flex-col gap-2")}
      >
        <Toaster toasts={toasts} onDismiss={dismissToast} />

        {/* Başlık: ay, uzman, kopyalama */}
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:rounded-xl sm:border sm:border-border sm:bg-card sm:px-4 sm:py-2">
          <div
            className="flex min-w-0 items-center gap-3"
            title="Sağdaki firmayı sürükleyip güne bırakın. Kayda tıklayınca gidildi / hekimle bilgisi girilir."
          >
            <h1 className="truncate text-lg font-semibold tracking-tight">
              Ziyaret Takvimi
              {!expert.isSelf && expert.expertName && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · {expert.expertName}
                </span>
              )}
            </h1>
            <div
              role="group"
              aria-label="Geri ve ileri alma"
              className="flex shrink-0 items-center gap-1"
            >
              <Button
                variant="outline"
                size="icon"
                aria-label="Geri al"
                title={
                  history.lastDone
                    ? `Geri al: ${history.lastDone.label} (Ctrl+Z)`
                    : "Geri alınacak işlem yok"
                }
                disabled={!history.lastDone || history.busy}
                onClick={() => void history.undo()}
              >
                <Undo2 aria-hidden />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="İleri al"
                title={
                  history.lastUndone
                    ? `İleri al: ${history.lastUndone.label} (Ctrl+Y)`
                    : "İleri alınacak işlem yok"
                }
                disabled={!history.lastUndone || history.busy}
                onClick={() => void history.redo()}
              >
                <Redo2 aria-hidden />
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {expert.canViewAll && (
              <ExpertPicker
                experts={expert.experts}
                expertId={expert.expertId}
                me={expert.me}
                onChange={expert.setExpertId}
                onAdd={expert.addExpert}
              />
            )}
            <div
              className="inline-flex rounded-lg border border-border p-0.5 text-sm"
              role="group"
              aria-label="Görünüm"
            >
              {(["month", "week"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={view === value}
                  onClick={() =>
                    value === "week" ? openWeekView() : setView("month")
                  }
                  className={cn(
                    "rounded-md px-2.5 py-1",
                    view === value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {value === "month" ? "Ay" : "Hafta"}
                </button>
              ))}
            </div>
            {!sidebarOpen && (
              <Button variant="outline" onClick={() => toggleSidebar(true)}>
                <Building2 aria-hidden />
                Firma listesi
              </Button>
            )}
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                aria-label={view === "week" ? "Önceki hafta" : "Önceki ay"}
                onClick={() => {
                  if (view === "week" && safeWeek > 0)
                    setWeekIndex(safeWeek - 1);
                  else {
                    setMonth(shiftMonth(month, -1));
                    if (view === "week") setWeekIndex(9); // önceki ayın son haftası
                  }
                }}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <span className="min-w-32 text-center text-sm font-medium capitalize">
                {view === "week" && weeks[safeWeek]
                  ? `${formatIsgDate(weeks[safeWeek][0]).slice(0, 5)} – ${formatIsgDate(weeks[safeWeek][5]).slice(0, 5)} ${monthTitle(month).split(" ")[0]}`
                  : monthTitle(month)}
              </span>
              <Button
                variant="outline"
                size="icon"
                aria-label={view === "week" ? "Sonraki hafta" : "Sonraki ay"}
                onClick={() => {
                  if (view === "week" && safeWeek < weeks.length - 1)
                    setWeekIndex(safeWeek + 1);
                  else {
                    setMonth(shiftMonth(month, 1));
                    setWeekIndex(0);
                  }
                }}
              >
                <ChevronRight aria-hidden />
              </Button>
              {month !== today.slice(0, 7) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setMonth(today.slice(0, 7))}
                >
                  Bu ay
                </Button>
              )}
            </div>
            {pasteFrom ? (
              <Button
                disabled={copying || loading}
                onClick={() => void pasteMonth(pasteFrom.month)}
                title={`${monthTitle(pasteFrom.month)} planını bu aya yapıştır`}
              >
                {copying ? (
                  <LoaderCircle className="animate-spin" aria-hidden />
                ) : (
                  <ClipboardPaste aria-hidden />
                )}
                Yapıştır
              </Button>
            ) : (
              <Button
                variant="outline"
                disabled={loading || monthEmpty || !expert.expertId}
                onClick={() =>
                  setMonthClip({
                    expertId: expert.expertId!,
                    month,
                    count: entries.length,
                  })
                }
                title={
                  monthEmpty
                    ? "Bu ay boş; kopyalamak için dolu bir ay açın"
                    : "Açık olan ayı kopyala"
                }
              >
                <Copy aria-hidden />
                Ay kopyala
              </Button>
            )}
            {/* Son işlem kopyalamaysa soldaki geri al düğmesi yeter */}
            {bulkLeft > 0 && !history.lastDone?.bulk && (
              <Button
                variant="outline"
                onClick={askUndoBulk}
                title={
                  bulkUndo?.kind === "copy"
                    ? "Başka aydan kopyalanan kayıtları sil"
                    : "Excel'den yüklenen kayıtları sil"
                }
              >
                <Undo2 aria-hidden />
                {bulkUndo?.kind === "copy"
                  ? "Kopyayı geri al"
                  : "Yüklemeyi geri al"}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setImporting(true)}
              disabled={!expert.expertId}
              title="Excel'de hazırlanmış aylık programı takvime aktar"
            >
              <FileUp aria-hidden />
              Excel&apos;den yükle
            </Button>
            {!monthEmpty && (
              <>
                <Button
                  variant="outline"
                  onClick={downloadExcel}
                  disabled={downloading}
                  title="Excel olarak indir"
                >
                  {downloading ? (
                    <LoaderCircle className="animate-spin" aria-hidden />
                  ) : (
                    <FileSpreadsheet aria-hidden />
                  )}
                  <span className="hidden xl:inline">Excel</span>
                </Button>
                <Button
                  variant="outline"
                  onClick={downloadPdf}
                  disabled={downloadingPdf}
                  title="PDF olarak indir"
                >
                  {downloadingPdf ? (
                    <LoaderCircle className="animate-spin" aria-hidden />
                  ) : (
                    <FileDown aria-hidden />
                  )}
                  <span className="hidden xl:inline">PDF</span>
                </Button>
              </>
            )}
          </div>
        </header>

        {importing && (
          <IsgImportPanel
            month={month}
            expertId={expertParam}
            onClose={() => setImporting(false)}
            onImported={onImported}
            onFiles={
              expert.canViewAll
                ? (files) => {
                    setImporting(false);
                    setBulkFiles(files);
                  }
                : undefined
            }
          />
        )}

        {bulkFiles && (
          <IsgImportBulk
            files={bulkFiles}
            month={month}
            experts={expert.experts}
            onSaved={(expertId, undo) =>
              saveBulkUndo(expertId, month, undo && { kind: "excel", undo })
            }
            onClose={() => {
              setBulkFiles(null);
              load();
            }}
          />
        )}

        {error && (
          <p className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
            <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
            {error}
          </p>
        )}

        {data && (
          <div className="grid gap-2 xl:grid-cols-2 xl:items-stretch [&>*]:min-w-0">
            <PlanBar
              plan={data.plan}
              month={month}
              isSelf={expert.isSelf}
              expertName={expert.expertName}
              hasVisits={entries.some((entry) => entry.kind === "VISIT")}
              onSubmit={() => setSubmitting(true)}
            />
            <Checks
              variant="summary"
              checks={checks}
              firmById={firmById}
              firms={firms}
              notes={data.checkNotes}
              onAddNote={addCheckNote}
              onDeleteNote={deleteCheckNote}
            />
          </div>
        )}

        {activeClip && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-500/40 bg-teal-50 px-3 py-2 text-sm dark:bg-teal-950"
          >
            <Copy className="size-4 shrink-0 text-teal-700" aria-hidden />
            <span className="min-w-0 flex-1">
              <b>{monthTitle(activeClip.month)} kopyalandı</b> (
              {activeClip.count} kayıt).{" "}
              {pasteFrom ? (
                <>
                  {monthTitle(month)} ayına eklemek için yukarıdaki{" "}
                  <b>Yapıştır</b>
                  &apos;a basın.
                  {entries.length > 0 &&
                    " Bu ayda olanlar silinmez, yalnız eksikler eklenir."}
                </>
              ) : (
                <>Oklarla istediğiniz aya geçin, orada Yapıştır&apos;a basın.</>
              )}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 border-teal-600 bg-white text-teal-800 hover:bg-teal-100"
              onClick={() => setMonthClip(null)}
              title="Vazgeç (Esc)"
            >
              <X aria-hidden />
              Vazgeç
            </Button>
          </div>
        )}

        {clip && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-500/40 bg-teal-50 px-3 py-2 text-sm dark:bg-teal-950">
            <Scissors className="size-4 shrink-0 text-teal-700" aria-hidden />
            <span className="min-w-0 flex-1">
              <b>Taşınacak:</b>{" "}
              {expert.canViewAll && `${clip.fromExpertName} · `}
              {fullDayTitle(clip.fromDate)} ({clip.labels.join(", ")}). Hedef
              günün <b>yapıştır</b> simgesine basın; kayıtlar oraya geçer, eski
              günden kalkar.
            </span>
            {/* Bırakma düğmesi: Esc ya da kopyalanan günün ✕ simgesi de bırakır */}
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 border-teal-600 bg-white text-teal-800 hover:bg-teal-100"
              onClick={() => saveClip(null)}
              title="Vazgeç (Esc)"
            >
              <X aria-hidden />
              Vazgeç
            </Button>
          </div>
        )}

        <ConfirmDialog
          open={!!(clip && pasteTo)}
          title="Buraya yapıştırılsın mı?"
          description={
            clip && pasteTo
              ? `${clip.labels.length} kayıt ${clip.fromExpertName} · ${fullDayTitle(clip.fromDate)} gününden silinip ${expert.expertName ?? "bu uzmanın"} · ${fullDayTitle(pasteTo)} gününe eklenecek.`
              : ""
          }
          confirmLabel="Yapıştır"
          onCancel={() => setPasteTo(null)}
          onConfirm={() => {
            if (!clip || !pasteTo || !expert.expertId) return;
            const from = { expertId: clip.fromExpertId, date: clip.fromDate };
            const to = { expertId: expert.expertId, date: pasteTo };
            setPasteTo(null);
            saveClip(null);
            void moveOrWarn(from, to, clip.entryIds);
          }}
        />

        {selected && (
          <div className="sticky top-2 z-20 flex items-center justify-between gap-2 rounded-xl border border-teal-500/40 bg-teal-50 px-3 py-2 text-sm shadow-sm dark:bg-teal-950">
            <span>
              <span className="font-medium">{selectedLabel}</span> seçildi.
              Eklemek istediğiniz güne dokunun.
            </span>
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
              <X aria-hidden />
              Bırak
            </Button>
          </div>
        )}

        <HighlightContext.Provider value={highlight}>
          <CompactContext.Provider value={view === "month"}>
            <div
              className={cn(
                "grid items-start gap-3",
                sidebarOpen && "lg:grid-cols-[minmax(0,1fr)_250px]",
              )}
            >
              {/* Takvim */}
              <section aria-label="Aylık takvim" className="order-2 lg:order-1">
                {!data && loading ? (
                  <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
                    <LoaderCircle className="size-4 animate-spin" aria-hidden />
                    Takvim yükleniyor…
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-border bg-card">
                    {visibleWeeks.map((week) => (
                      <div
                        key={week[0]}
                        className="grid border-b-2 border-border last:border-0 sm:grid-cols-3 xl:grid-cols-6"
                      >
                        {week.map((date) => {
                          const inMonth = date.startsWith(month);
                          if (!inMonth) {
                            return (
                              // Önceki / sonraki aya ait gün: tarih soluk yazılır, ekleme yapılmaz
                              <div
                                key={date}
                                title="Bu gün başka aya ait"
                                className="hidden bg-slate-50 sm:block sm:border-l sm:border-border sm:first:border-l-0 dark:bg-slate-900/40"
                              >
                                <div
                                  className={cn(
                                    "border-b border-slate-200 bg-slate-100/60 px-1 text-center text-[11.5px] leading-[18px] font-semibold text-slate-400 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-500",
                                    view === "week"
                                      ? "py-0.5 text-xs"
                                      : "pb-[33px]",
                                  )}
                                >
                                  {fullDayTitle(date)}
                                </div>
                              </div>
                            );
                          }
                          return (
                            <DayCell
                              key={date}
                              date={date}
                              isToday={date === today}
                              tall={view === "week"}
                              entries={entriesByDay.get(date) ?? []}
                              firmById={firmById}
                              flags={checks.flags}
                              counts={counts}
                              note={notes.get(date) ?? ""}
                              selecting={!!selected}
                              isDropTarget={dropTarget === date}
                              onDragOver={(event) => {
                                if (
                                  !event.dataTransfer.types.includes(DRAG_TYPE)
                                )
                                  return;
                                event.preventDefault();
                                if (dropTarget !== date) setDropTarget(date);
                              }}
                              onDragLeave={() =>
                                setDropTarget((current) =>
                                  current === date ? null : current,
                                )
                              }
                              onDrop={(event) => onDrop(event, date)}
                              onPick={() => {
                                if (selected) {
                                  void addToDay(selected, date);
                                  // Tek ekleme: seçim kapanır, yanlışlıkla başka güne eklenmez
                                  setSelected(null);
                                }
                              }}
                              onOpenEntry={setOpenEntry}
                              onOpenDay={(mode) => {
                                setDayMode(mode);
                                setOpenDay(date);
                              }}
                              companion={companions.get(date) ?? ""}
                              onSaveNote={(text) => saveDay(date, "text", text)}
                              onTypeFirm={(text, picked) =>
                                typeFirm(date, text, picked)
                              }
                              // Haftanın en dolu gününde de yazılacak bir boş satır kalsın
                              minRows={Math.max(
                                2,
                                ...week.map(
                                  (day) =>
                                    (entriesByDay.get(day)?.length ?? 0) + 1,
                                ),
                              )}
                              onCopy={
                                !clip &&
                                expert.expertId &&
                                (entriesByDay.get(date)?.length ?? 0) > 0
                                  ? (ids: number[]) => {
                                      const chosen = (
                                        entriesByDay.get(date) ?? []
                                      ).filter((entry) =>
                                        ids.includes(entry.id),
                                      );
                                      saveClip({
                                        fromExpertId: expert.expertId!,
                                        fromExpertName:
                                          expert.expertName ?? "Uzman",
                                        fromDate: date,
                                        entryIds: chosen.map(
                                          (entry) => entry.id,
                                        ),
                                        labels: chosen.map((entry) =>
                                          entryLabel(entry, firmById),
                                        ),
                                      });
                                    }
                                  : undefined
                              }
                              copied={
                                !!clip &&
                                clip.fromExpertId === expert.expertId &&
                                clip.fromDate === date
                              }
                              onRelease={() => saveClip(null)}
                              onPaste={
                                clip &&
                                !(
                                  clip.fromExpertId === expert.expertId &&
                                  clip.fromDate === date
                                )
                                  ? () => {
                                      if (
                                        clip.fromExpertId !== expert.expertId
                                      ) {
                                        setPasteTo(date);
                                        return;
                                      }
                                      saveClip(null);
                                      void moveOrWarn(
                                        {
                                          expertId: clip.fromExpertId,
                                          date: clip.fromDate,
                                        },
                                        { expertId: clip.fromExpertId, date },
                                        clip.entryIds,
                                      );
                                    }
                                  : undefined
                              }
                              onSaveCompanion={(text) =>
                                saveDay(date, "companion", text)
                              }
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
                <Legend />
              </section>

              {/* Sağda sabit firma listesi */}
              {sidebarOpen && (
                <FirmSidebar
                  onHide={() => toggleSidebar(false)}
                  firms={firms}
                  counts={counts}
                  firmFlags={checks.firmFlags}
                  selected={selected}
                  onSelect={setSelected}
                  expertParam={expert.expertId}
                  expertId={expert.expertId}
                  firmsHref={`/isg/firmalar?liste=${expert.isSelf ? "benim" : expert.expertId}`}
                  onFirmAdded={() => void load()}
                  onListed={(firmId, name, listed) => {
                    const id = remember(listStep(firmId, name, listed));
                    return () => void history.undoStep(id);
                  }}
                  onRenamed={(firm, shortName) =>
                    remember({
                      label: `Takvimdeki ad değişti, ${shortName ?? firm.name}`,
                      months: monthsOf(month),
                      undo: () =>
                        setIsgNickname(firm.id, firm.nickname, expertParam),
                      redo: () =>
                        setIsgNickname(firm.id, shortName, expertParam),
                    })
                  }
                  showToast={showToast}
                />
              )}
            </div>
          </CompactContext.Provider>
        </HighlightContext.Provider>

        {submitting && data && (
          <SubmitPlanPanel
            month={month}
            plan={data.plan}
            visitCount={
              entries.filter(
                (entry) => entry.kind === "VISIT" && entry.status !== "MISSED",
              ).length
            }
            firmCount={
              new Set(
                entries
                  .filter((entry) => entry.firmId)
                  .map((entry) => entry.firmId),
              ).size
            }
            missing={checks.missing}
            onClose={() => setSubmitting(false)}
            onSubmit={async (note) => {
              const plan = await submitIsgPlan({
                expertId: expertParam,
                month,
                note,
              });
              setResult((current) =>
                current?.data
                  ? { ...current, data: { ...current.data, plan } }
                  : current,
              );
              setSubmitting(false);
              showToast({
                kind: "success",
                title:
                  plan.submitCount > 1
                    ? "Güncel plan yöneticiye gönderildi."
                    : "Plan yöneticiye gönderildi.",
                description:
                  "Yöneticiniz bildirim alır ve planı Kokpit'te görür.",
              });
            }}
          />
        )}

        {data && (
          <Checks
            variant="tables"
            checks={checks}
            firmById={firmById}
            firms={firms}
            notes={data.checkNotes}
            onAddNote={addCheckNote}
            onDeleteNote={deleteCheckNote}
            onUpdateNote={updateCheckNote}
            resolveDrop={(payload) => {
              const firmId =
                payload.type === "firm"
                  ? payload.firmId
                  : payload.type === "entry"
                    ? (data.entries.find((item) => item.id === payload.entryId)
                        ?.firmId ?? null)
                    : null;
              if (!firmId) return null;
              const firm = firmById.get(firmId);
              const name =
                firm?.displayName ??
                (payload.type === "firm" ? payload.name : undefined);
              return name ? { text: name, firmId: firm ? firmId : null } : null;
            }}
          />
        )}

        {openEntry && (
          <EntryPanel
            entry={openEntry}
            firm={
              openEntry.firmId ? (firmById.get(openEntry.firmId) ?? null) : null
            }
            onClose={() => setOpenEntry(null)}
            onSaved={(entry) => {
              const changed = (
                [
                  "date",
                  "status",
                  "note",
                  "withPhysician",
                  "physicianName",
                ] as const
              ).some((field) => openEntry[field] !== entry[field]);
              if (changed)
                remember(
                  changedStep(
                    openEntry,
                    entry,
                    `${entryLabel(entry, firmById)} güncellendi, ${dayShort(entry.date)}`,
                  ),
                );
              replaceEntry(entry);
              setOpenEntry(null);
            }}
            onDeleted={(id) => {
              const label = entryLabel(openEntry, firmById);
              rememberWithToast(
                {
                  label: `${label} silindi, ${dayShort(openEntry.date)}`,
                  months: monthsOf(openEntry.date),
                  undo: () => restoreEntry(openEntry),
                  redo: () => deleteIsgEntry(entryId(openEntry)),
                },
                `${label} ${dayShort(openEntry.date)} gününden silindi.`,
              );
              removeEntry(id);
              setOpenEntry(null);
            }}
          />
        )}

        {openDay && data && (
          <DayPanel
            date={openDay}
            mode={dayMode}
            entries={entriesByDay.get(openDay) ?? []}
            firms={firms.filter(
              (firm) => firm.isListed && firm.status !== "ENDED",
            )}
            firmById={firmById}
            counts={counts}
            companion={companions.get(openDay) ?? ""}
            region={notes.get(openDay) ?? ""}
            onSaveCompanion={(text) => saveDay(openDay, "companion", text)}
            onSaveRegion={(text) => saveDay(openDay, "text", text)}
            onAdd={async (firmIds, kinds) => {
              const created: IsgEntry[] = [];
              for (const firmId of firmIds) {
                const entry = await addToDay(
                  { type: "firm", firmId },
                  openDay,
                  {
                    quiet: true,
                  },
                );
                if (entry) created.push(entry);
              }
              for (const kind of kinds) {
                const entry = await addToDay({ type: "kind", kind }, openDay, {
                  quiet: true,
                });
                if (entry) created.push(entry);
              }
              if (created.length)
                rememberWithToast(
                  addedStep(
                    created,
                    `${created.length} kayıt eklendi, ${dayShort(openDay)}`,
                  ),
                  `${dayShort(openDay)} gününe ${created.length} kayıt eklendi.`,
                );
              setOpenDay(null);
            }}
            move={
              expert.canViewAll && expert.expertId
                ? {
                    fromExpertId: expert.expertId,
                    fromExpertName: expert.expertName ?? "Uzman",
                    experts: expert.experts,
                    onMove: async (to, entryIds) => {
                      await moveBetween(
                        { expertId: expert.expertId!, date: openDay },
                        to,
                        entryIds,
                      );
                      setOpenDay(null);
                    },
                  }
                : null
            }
            onClose={() => setOpenDay(null)}
          />
        )}
      </div>
    </ChoicesContext.Provider>
  );
}

/* ---------- Güne ekleme paneli ---------- */

/**
 * Güne dokununca açılır (telefonda sürüklemenin yerine): önce gün, sonra
 * firmalar seçilir; kayıt yalnız "Ekle" düğmesiyle yapılır. Yönetici aynı
 * panelden günü başka bir uzmana taşıyabilir.
 */
function DayPanel({
  date,
  mode,
  entries,
  firms,
  firmById,
  counts,
  companion,
  region,
  onSaveCompanion,
  onSaveRegion,
  onAdd,
  move,
  onClose,
}: {
  date: string;
  /** header: yalnız kiminle / bölge (ve yöneticiye taşıma) */
  mode: "full" | "header";
  entries: IsgEntry[];
  firms: IsgCalendarFirm[];
  firmById: Map<number, IsgCalendarFirm>;
  counts: Map<number, { planned: number; done: number }>;
  companion: string;
  region: string;
  onSaveCompanion: (text: string) => void;
  onSaveRegion: (text: string) => void;
  onAdd: (
    firmIds: number[],
    kinds: Exclude<IsgEntryKind, "VISIT">[],
  ) => Promise<void>;
  move: {
    fromExpertId: number;
    fromExpertName: string;
    experts: { id: number; name: string }[];
    onMove: (
      to: { expertId: number; date: string },
      entryIds: number[],
    ) => Promise<void>;
  } | null;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [kinds, setKinds] = useState<Exclude<IsgEntryKind, "VISIT">[]>([]);
  const [saving, setSaving] = useState(false);
  const [companionText, setCompanionText] = useState(companion);
  const [regionText, setRegionText] = useState(region);
  const companionOptions = useCompanionOptions();

  const inDay = new Set(entries.map((entry) => entry.firmId).filter(Boolean));
  const kindsInDay = new Set(
    entries.filter((entry) => !entry.firmId).map((entry) => entry.kind),
  );
  const query = search.trim().toLocaleLowerCase("tr-TR");
  const shown = firms.filter(
    (firm) =>
      !query ||
      firm.displayName.toLocaleLowerCase("tr-TR").includes(query) ||
      firm.name.toLocaleLowerCase("tr-TR").includes(query),
  );
  const total = picked.length + kinds.length;

  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value)
      ? list.filter((item) => item !== value)
      : [...list, value];

  return (
    <SidePanel
      label={mode === "header" ? "Günü taşı" : "Güne ekle"}
      onClose={onClose}
    >
      <div className="flex min-h-full flex-col">
        <div className="flex flex-col gap-4 p-5">
          <div>
            <p className="text-xs text-muted-foreground">Ziyaret takvimi</p>
            <h2 className="text-lg font-semibold">{fullDayTitle(date)}</h2>
          </div>

          {mode === "full" && (
            <>
              {/* Gün başlığı: kiminle · bölge */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="gun-kiminle">Kiminle</Label>
                  <SuggestInput
                    id="gun-kiminle"
                    value={companionText}
                    onValueChange={setCompanionText}
                    options={companionOptions}
                    onPick={(option) => onSaveCompanion(option.label)}
                    onBlur={() => onSaveCompanion(companionText)}
                    placeholder="Bireysel ya da Dr. adı"
                    maxLength={60}
                    className={cn(SUGGEST_FIELD_CLASS, "pr-9")}
                    arrowClassName=""
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="gun-bolge">Bölge</Label>
                  <Input
                    id="gun-bolge"
                    value={regionText}
                    onChange={(event) => setRegionText(event.target.value)}
                    onBlur={() => onSaveRegion(regionText)}
                    placeholder="Esenyurt+Yakuplu"
                    maxLength={120}
                  />
                </div>
              </div>

              {entries.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <Label>Bu günde olanlar ({entries.length})</Label>
                  <ul className="flex flex-wrap gap-1.5 text-xs">
                    {entries.map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-md border border-border bg-muted/40 px-2 py-1"
                      >
                        {entry.firmId
                          ? (firmById.get(entry.firmId)?.displayName ?? "Firma")
                          : ISG_KIND_LABEL[entry.kind]}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Gün işi: ofis, eğitim, izin… */}
              <div className="flex flex-col gap-1.5">
                <Label>Gün işi</Label>
                <div className="flex flex-wrap gap-1.5">
                  {ISG_DAY_KINDS.map(({ kind, label }) => {
                    const on = kinds.includes(kind);
                    const already = kindsInDay.has(kind);
                    return (
                      <button
                        key={kind}
                        type="button"
                        disabled={already}
                        aria-pressed={on}
                        onClick={() => setKinds((list) => toggle(list, kind))}
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-xs",
                          on
                            ? "border-teal-600 bg-teal-50 font-medium text-teal-900 dark:bg-teal-950 dark:text-teal-100"
                            : "border-border text-muted-foreground hover:text-foreground",
                          already && "opacity-50",
                        )}
                      >
                        {label}
                        {already && " ✓"}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Firmalar: birden fazla seçilir */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="gun-firma-ara">Firmalar</Label>
                <Input
                  id="gun-firma-ara"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Firma ara"
                />
                <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
                  {shown.map((firm) => {
                    const already = inDay.has(firm.id);
                    const on = picked.includes(firm.id);
                    const count = counts.get(firm.id) ?? {
                      planned: 0,
                      done: 0,
                    };
                    return (
                      <li key={firm.id}>
                        <label
                          className={cn(
                            "flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm",
                            on && "bg-teal-50 dark:bg-teal-950",
                            already && "cursor-default opacity-50",
                          )}
                        >
                          <input
                            type="checkbox"
                            className="size-4 accent-teal-600"
                            checked={on || already}
                            disabled={already}
                            onChange={() =>
                              setPicked((list) => toggle(list, firm.id))
                            }
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">
                              {firm.displayName}
                            </span>
                            {firm.district && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {firm.district}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {already
                              ? "bu günde"
                              : `${count.planned}/${firm.monthlyVisits}`}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                  {shown.length === 0 && (
                    <li className="px-3 py-3 text-sm text-muted-foreground">
                      Firma bulunamadı.
                    </li>
                  )}
                </ul>
              </div>
            </>
          )}

          {move && entries.length > 0 && (
            <MoveDaySection
              defaultOpen={mode === "header"}
              date={date}
              entries={entries}
              firmById={firmById}
              move={move}
            />
          )}
        </div>

        {/* Kayıt yalnız bu düğmeyle yapılır */}
        <div className="sticky bottom-0 mt-auto flex gap-2 border-t border-border bg-background p-4">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="flex-1"
          >
            Kapat
          </Button>
          {mode === "full" && (
            <Button
              type="button"
              className="flex-[2]"
              disabled={total === 0 || saving}
              onClick={async () => {
                setSaving(true);
                await onAdd(picked, kinds);
                setSaving(false);
              }}
            >
              {saving ? (
                <LoaderCircle className="animate-spin" aria-hidden />
              ) : (
                <Plus aria-hidden />
              )}
              {total ? `${total} kaydı ekle` : "Firma seçin"}
            </Button>
          )}
        </div>
      </div>
    </SidePanel>
  );
}

/** Yönetici: günü (ya da seçili kayıtları) başka bir uzmana taşır */
function MoveDaySection({
  defaultOpen = false,
  date,
  entries,
  firmById,
  move,
}: {
  defaultOpen?: boolean;
  date: string;
  entries: IsgEntry[];
  firmById: Map<number, IsgCalendarFirm>;
  move: NonNullable<Parameters<typeof DayPanel>[0]["move"]>;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [toExpertId, setToExpertId] = useState<number | "">("");
  const [toDate, setToDate] = useState(date);
  const [chosen, setChosen] = useState<number[]>(
    entries.map((entry) => entry.id),
  );
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targets = move.experts.filter(
    (expert) => expert.id !== move.fromExpertId,
  );
  const toName = targets.find((expert) => expert.id === toExpertId)?.name ?? "";
  const label = (entry: IsgEntry) =>
    entry.firmId
      ? (firmById.get(entry.firmId)?.displayName ?? "Firma")
      : ISG_KIND_LABEL[entry.kind];

  // Hedef uzmanın o günü şu an ne içeriyor (başka sayfaya gitmeden görülür)
  const [target, setTarget] = useState<{
    key: string;
    labels: string[] | null;
  } | null>(null);
  const targetKey = toExpertId && toDate ? `${toExpertId}|${toDate}` : "";
  useEffect(() => {
    if (!targetKey) return;
    let cancelled = false;
    const [expertId, day] = targetKey.split("|");
    fetchIsgCalendar(day.slice(0, 7), Number(expertId))
      .then((data) => {
        if (cancelled) return;
        const names = new Map(
          data.firms.map((firm) => [firm.id, firm.displayName]),
        );
        setTarget({
          key: targetKey,
          labels: data.entries
            .filter((entry) => entry.date === day)
            .map((entry) =>
              entry.firmId
                ? (names.get(entry.firmId) ?? "Firma")
                : ISG_KIND_LABEL[entry.kind],
            ),
        });
      })
      .catch(() => !cancelled && setTarget({ key: targetKey, labels: null }));
    return () => {
      cancelled = true;
    };
  }, [targetKey]);
  const targetLabels = target?.key === targetKey ? target.labels : undefined;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-fit text-sm font-medium text-teal-700 hover:underline dark:text-teal-300"
      >
        Bu günü başka uzmana taşı…
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3">
      <p className="text-sm font-semibold">Günü başka uzmana taşı</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tasi-uzman">Hedef uzman</Label>
          <select
            id="tasi-uzman"
            value={toExpertId}
            onChange={(event) =>
              setToExpertId(
                event.target.value ? Number(event.target.value) : "",
              )
            }
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">Seçin</option>
            {targets.map((expert) => (
              <option key={expert.id} value={expert.id}>
                {expert.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tasi-tarih">Hedef gün</Label>
          <Input
            id="tasi-tarih"
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
          />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-background p-2.5">
          <p className="mb-1.5 text-xs font-semibold">
            Taşınacaklar · {move.fromExpertName} takviminden silinir
          </p>
          <ul className="flex flex-col gap-1 text-sm">
            {entries.map((entry) => (
              <li key={entry.id}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-teal-600"
                    checked={chosen.includes(entry.id)}
                    onChange={() =>
                      setChosen((list) =>
                        list.includes(entry.id)
                          ? list.filter((id) => id !== entry.id)
                          : [...list, entry.id],
                      )
                    }
                  />
                  {label(entry)}
                </label>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg border border-border bg-background p-2.5 text-sm">
          <p className="mb-1.5 text-xs font-semibold">
            {toName && toDate
              ? `${toName} · ${fullDayTitle(toDate)} (şu an)`
              : "Hedef gün"}
          </p>
          {!toName || !toDate ? (
            <p className="text-muted-foreground">Uzman ve gün seçin.</p>
          ) : targetLabels === undefined ? (
            <p className="text-muted-foreground">Yükleniyor…</p>
          ) : targetLabels === null ? (
            <p className="text-muted-foreground">Görüntülenemedi.</p>
          ) : targetLabels.length === 0 ? (
            <p className="text-muted-foreground">Bu gün boş.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {targetLabels.map((name, index) => (
                <li key={`${name}-${index}`}>{name}</li>
              ))}
            </ul>
          )}
          {targetLabels && toName && (
            <p className="mt-2 text-xs text-muted-foreground">
              Taşıdıktan sonra {targetLabels.length + chosen.length} kayıt
              olacak.
            </p>
          )}
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setOpen(false)}
        >
          Vazgeç
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!toExpertId || !toDate || chosen.length === 0 || busy}
          onClick={() => setConfirming(true)}
        >
          {toName
            ? `${chosen.length} kaydı taşı → ${toName}`
            : `${chosen.length} kaydı taşı`}
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Kayıtlar taşınsın mı?"
        description={`${chosen.length} kayıt ${move.fromExpertName} adlı uzmanın ${fullDayTitle(date)} gününden silinip ${toName} adlı uzmanın ${toDate ? fullDayTitle(toDate) : ""} gününe eklenecek. İki uzmana da bildirim gider.`}
        confirmLabel="Taşı"
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          setConfirming(false);
          setBusy(true);
          setError(null);
          try {
            await move.onMove(
              { expertId: Number(toExpertId), date: toDate },
              chosen,
            );
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      />
    </div>
  );
}

/* ---------- Gün hücresi ---------- */

function DayCell({
  tall,
  date,
  isToday,
  entries,
  firmById,
  flags,
  counts,
  note,
  selecting,
  isDropTarget,
  onDragOver,
  onDragLeave,
  onDrop,
  onPick,
  onOpenEntry,
  onOpenDay,
  minRows = 0,
  onCopy,
  copied = false,
  onPaste,
  onRelease,
  onSaveNote,
  onSaveCompanion,
  companion,
  onTypeFirm,
}: {
  /** Boş satıra yazılan firma adı (Excel'deki gibi) */
  onTypeFirm?: TypeFirm;
  date: string;
  isToday: boolean;
  /** Hafta görünümü: yüksek kutu */
  tall?: boolean;
  entries: IsgEntry[];
  firmById: Map<number, IsgCalendarFirm>;
  flags: Map<number, EntryFlag[]>;
  counts: Map<number, { planned: number; done: number }>;
  note: string;
  selecting: boolean;
  isDropTarget: boolean;
  onDragOver: (event: DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent) => void;
  onPick: () => void;
  onOpenEntry: (entry: IsgEntry) => void;
  /** full: telefonda güne dokununca ekleme paneli · header: kiminle / bölge */
  onOpenDay: (mode: "full" | "header") => void;
  onSaveNote: (text: string) => void;
  /** Yönetici: "Günü taşı" penceresi */
  /** Ay görünümü: haftadaki en dolu gün kadar satır (Excel ızgarası) */
  minRows?: number;
  /** Yönetici: günün seçilen kayıtlarını kopyalar (başka uzmanın gününe yapıştırılmak üzere) */
  onCopy?: (entryIds: number[]) => void;
  /** Bu gün kopyalandı, yapıştırılmayı bekliyor */
  copied?: boolean;
  /** Kopyalanan günde: kopyalamayı bırak */
  onRelease?: () => void;
  /** Kopyalanan gün buraya yapıştırılır */
  onPaste?: () => void;
  onSaveCompanion: (text: string) => void;
  /** Günün kiminle geçtiği: "Bireysel" ya da hekim adı */
  companion: string;
}) {
  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={() => {
        if (selecting) onPick();
        // Bilgisayarda sürükle-bırak var; panel yalnız dokunmatik ekranda açılır
        else if (window.matchMedia("(pointer: coarse)").matches)
          onOpenDay("full");
      }}
      className={cn(
        "flex flex-col border-b border-slate-300 last:border-b-0 sm:border-l dark:border-slate-600 sm:[&:nth-child(3n+1)]:border-l-0 xl:border-b-0 xl:[&:nth-child(3n+1)]:border-l xl:first:border-l-0",
        tall ? "min-h-[26rem] gap-1 p-2" : "min-h-16",
        isDropTarget &&
          "bg-teal-50 ring-2 ring-teal-500 ring-inset dark:bg-teal-950",
        selecting &&
          "cursor-copy hover:bg-teal-50/70 dark:hover:bg-teal-950/60",
      )}
    >
      {/* Excel'deki gün başlığı: tarih · kiminle · bölge */}
      <div
        className={cn(
          "group/head flex flex-col",
          !tall &&
            "border-b border-slate-200 bg-slate-100 text-center dark:border-slate-700 dark:bg-slate-800",
        )}
      >
        {/* Excel'deki gibi tam tarih: "8 Aralık 2026 Salı" */}
        <span
          title={isToday ? "Bugün" : undefined}
          className={cn(
            "group/date relative truncate px-1 font-semibold",
            (onCopy || onPaste || copied) && "pr-6",
            // Ay görünümü: tarih Kokpit lacivertinde bir bant
            !tall && "bg-[#0b3b4c] dark:bg-slate-950",
            !tall && "text-center",
            tall ? "py-0.5 text-xs" : "text-[11.5px] leading-[18px]",
            // Telefon: parmakla doğru güne basılabilsin diye satırlar yüksek
            "pointer-coarse:text-[17px] pointer-coarse:leading-[40px]",
            // Bugün: lacivert yerine teal bant (ay görünümü) / teal yazı (hafta)
            isToday
              ? tall
                ? "text-teal-700 dark:text-teal-300"
                : "bg-teal-700 text-white dark:bg-teal-800"
              : tall
                ? "text-slate-800 dark:text-slate-100"
                : "text-white",
            !tall && "mb-px",
          )}
        >
          {fullDayTitle(date)}
          {isToday && (
            <span className="ml-1 font-normal opacity-80">· Bugün</span>
          )}
          {/* Yönetici: tarihteki ▾ ile gün menüsü (kopyala / buraya yapıştır) */}
          {(onCopy || onPaste || copied) && (
            <DayMenu
              copied={copied}
              onCopy={onCopy}
              items={entries.map((entry) => ({
                id: entry.id,
                label: entryLabel(entry, firmById),
              }))}
              onPaste={onPaste}
              onRelease={onRelease}
              tall={!!tall}
            />
          )}
        </span>
        {/* Kiminle · bölge: koyu ve okunaklı; boşsa "+ Kiminle / bölge yaz" */}
        <DayInfo
          key={`${companion}|${note}`}
          date={date}
          companion={companion}
          region={note}
          onSaveCompanion={onSaveCompanion}
          onSaveRegion={onSaveNote}
        />
      </div>

      {/* İzin / tatil: bütün gün çalışılmıyor, kutu baştan sona işaretlenir */}
      {tall && entries.some((entry) => entry.kind === "LEAVE") && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            const leave = entries.find((entry) => entry.kind === "LEAVE");
            if (leave) onOpenEntry(leave);
          }}
          className="flex flex-1 items-center justify-center gap-1.5 bg-[repeating-linear-gradient(135deg,#f1f5f9_0,#f1f5f9_6px,#e2e8f0_6px,#e2e8f0_12px)] py-2 text-[12px] font-bold tracking-wide text-slate-800 dark:bg-none dark:bg-slate-800 dark:text-slate-100"
        >
          <Palmtree className="size-4" aria-hidden />
          İZİN / TATİL
        </button>
      )}
      <ul className={cn("flex flex-col", tall && "gap-1")}>
        {entries
          .filter((entry) => !tall || entry.kind !== "LEAVE")
          .map((entry) => (
            <li key={entry.id}>
              <EntryChip
                entry={entry}
                marks={flags.get(entry.id)}
                times={
                  entry.firmId ? (counts.get(entry.firmId)?.planned ?? 0) : 0
                }
                firm={entry.firmId ? firmById.get(entry.firmId) : undefined}
                onOpen={() => onOpenEntry(entry)}
                disabled={selecting}
              />
            </li>
          ))}
        {!tall &&
          Array.from(
            { length: Math.max(0, minRows - entries.length) },
            (_, index) =>
              index === 0 && onTypeFirm && !selecting ? (
                <li
                  key="yaz"
                  className="h-[17px] border-b border-slate-200 dark:border-slate-700 pointer-coarse:h-10"
                >
                  <TypeFirmRow entries={entries} onSubmit={onTypeFirm} />
                </li>
              ) : (
                <li
                  key={`bos-${index}`}
                  aria-hidden
                  className="h-[17px] border-b border-slate-200 dark:border-slate-700 pointer-coarse:hidden"
                />
              ),
          )}
      </ul>
      {tall && onTypeFirm && !selecting && (
        <div className="mt-1 h-6 rounded border border-dashed border-slate-300 dark:border-slate-600">
          <TypeFirmRow entries={entries} onSubmit={onTypeFirm} />
        </div>
      )}
    </div>
  );
}

const OTHER_FIRMS = "Listenizde olmayanlar";

/** Aynı kısa adlı iki firma unvanından ve ilçesinden ayırt edilir */
const firmOption = (firm: {
  id: number;
  name: string;
  displayName: string;
  district: string | null;
}): SuggestOption => ({
  id: firm.id,
  label: firm.displayName,
  hint: firm.name !== firm.displayName ? firm.name : undefined,
  side: firm.district ?? undefined,
});

/** picked: öneriden seçilen firma; yoksa yazılan adla yeni firma açılır */
type TypeFirm = (
  text: string,
  picked?: { firmId: number; name: string; foreign?: boolean },
) => Promise<void>;

/**
 * Günün ilk boş satırı: tıklayınca yazılır (Excel'deki gibi). Önce listemdeki,
 * sonra öteki OSGB firmaları önerilir. Hiçbirinde olmayan ad ancak "yeni firma
 * aç" satırı seçilirse açılır; yazıp bırakmak kayıt açmaz.
 */
function TypeFirmRow({
  entries,
  onSubmit,
}: {
  /** O günün kayıtları: aynı firma ikinci kez seçilemez */
  entries: IsgEntry[];
  onSubmit: TypeFirm;
}) {
  const { firms, expertParam } = useContext(ChoicesContext);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const query = text.trim();
  const [pool, setPool] = useState<{
    query: string;
    firms: IsgFirmSearchResult[];
  } | null>(null);

  useEffect(() => {
    if (query.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchIsgFirms(query, expertParam)
        .then((found) => !cancelled && setPool({ query, firms: found }))
        .catch(() => !cancelled && setPool({ query, firms: [] }));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, expertParam]);

  const inDay = new Set(entries.map((entry) => entry.firmId));
  const mine = new Set(firms.map((firm) => firm.id));
  const others = (pool?.firms ?? []).filter((firm) => !mine.has(firm.id));
  const options: SuggestOption[] = [
    ...firms,
    ...others.map((firm) => ({ ...firmOption(firm), group: OTHER_FIRMS })),
  ].map((option) =>
    inDay.has(Number(option.id))
      ? { ...option, blocked: "bu günde var" }
      : option,
  );

  const submit = async (value: string, picked?: SuggestOption) => {
    if (saving) return;
    setSaving(true);
    try {
      await onSubmit(
        value,
        picked && {
          firmId: Number(picked.id),
          name: picked.label,
          foreign: others.some(
            (firm) => firm.id === picked.id && firm.expertId !== null,
          ),
        },
      );
      setText("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SuggestInput
      data-firma-satiri=""
      wrapperClassName="h-full"
      options={options}
      minChars={2}
      limit={6}
      busy={query.length >= 2 && pool?.query !== query}
      onPick={(option) => void submit(option.label, option)}
      onCreate={(value) => void submit(value)}
      createLabel="adıyla yeni firma aç"
      value={text}
      disabled={saving}
      aria-label="Firma yaz"
      title="Firma adından en az iki harf yazıp listeden seçin."
      placeholder="+ firma ekle"
      onClick={(event) => event.stopPropagation()}
      onValueChange={(value) => setText(value.toLocaleUpperCase("tr-TR"))}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setText("");
          event.currentTarget.blur();
        }
      }}
      onBlur={() => !saving && setText("")}
      className="block h-full w-full cursor-text bg-transparent px-1 text-center text-[12px] leading-4 font-medium text-slate-900 outline-none placeholder:text-transparent placeholder:normal-case pointer-coarse:pointer-events-none pointer-coarse:text-[16px] pointer-coarse:placeholder:text-slate-400 hover:placeholder:text-slate-400 focus:bg-teal-50 focus:placeholder:text-slate-400 disabled:opacity-60 dark:text-slate-100 dark:focus:bg-teal-950"
    />
  );
}

/** "2026-12-08" → "8 Aralık 2026 Salı" */
function fullDayTitle(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
    timeZone: "UTC",
  });
}

/** "Bireysel" mi? (büyük/küçük harf fark etmez) */
function isSolo(value: string) {
  return value.trim().toLocaleLowerCase("tr-TR") === "bireysel";
}

/**
 * Tarih bandının sağında görünen taşı / yapıştır simgesi.
 * Taşınacak gün beklerken diğer günlerde yapıştır simgesi çıkar.
 */
function DayMenu({
  copied,
  onCopy,
  onPaste,
  tall,
  items,
  onRelease,
}: {
  /** Kopyalanan günde: kopyalamayı bırak */
  onRelease?: () => void;
  copied: boolean;
  onCopy?: (entryIds: number[]) => void;
  onPaste?: () => void;
  tall: boolean;
  /** Günün kayıtları: kopyalarken firma firma seçilir */
  items: { id: number; label: string }[];
}) {
  // Kopyalanacak kayıtları seçme listesi (gün bandının altında açılır)
  const [picker, setPicker] = useState<{
    top?: number;
    bottom?: number;
    right: number;
  } | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const label = onPaste
    ? "Taşınacakları buraya yapıştır"
    : copied
      ? "Taşınacak gün. Vazgeçmek için basın"
      : "Günü taşı: firmaları seçin";
  const Icon = onPaste ? ClipboardPaste : copied ? X : Scissors;
  const close = () => setPicker(null);
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={(event) => {
          event.stopPropagation();
          if (onPaste) onPaste();
          else if (copied) onRelease?.();
          else if (onCopy && items.length === 1) onCopy([items[0].id]);
          else if (onCopy) {
            const rect = event.currentTarget.getBoundingClientRect();
            const zoom = isgCalendarZoom();
            setChosen(new Set(items.map((item) => item.id)));
            setPicker({
              // Liste ölçekli çizildiği için konum da ölçeğe bölünür. Gün ekranın
              // altındaysa yukarı doğru açılır, ekranın dışında kalmaz.
              ...(rect.bottom > window.innerHeight * 0.55
                ? { bottom: (window.innerHeight - rect.top + 2) / zoom }
                : { top: (rect.bottom + 2) / zoom }),
              right: Math.max(8, (window.innerWidth - rect.right) / zoom),
            });
          }
        }}
        className={cn(
          "absolute top-0 right-0 flex h-full items-center px-1.5",
          onPaste
            ? "bg-teal-500 text-white hover:bg-teal-400"
            : copied
              ? "bg-teal-700 text-white"
              : "text-white/85 hover:bg-white/20 hover:text-white",
          tall && !onPaste && !copied && "text-slate-600 hover:bg-slate-200",
        )}
      >
        <Icon className="size-3.5" aria-hidden />
      </button>
      {picker &&
        createPortal(
          // Liste günün içinden açılır; dokunuş güne de gidip gün penceresini açmasın
          <div
            style={{ zoom: isgCalendarZoom() }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="fixed inset-0 z-40" onClick={close} aria-hidden />
            <div
              role="dialog"
              aria-label="Taşınacak firmalar"
              style={picker}
              className="fixed z-50 flex w-52 flex-col gap-0.5 rounded-md border border-border bg-card p-1.5 text-[12px] text-foreground shadow-lg max-md:w-64 max-md:p-2.5"
              onKeyDown={(event) => event.key === "Escape" && close()}
            >
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[12px] font-semibold">Taşınacaklar</span>
                <button
                  type="button"
                  className="text-[12px] text-muted-foreground hover:text-foreground hover:underline pointer-coarse:py-2 max-md:text-sm"
                  onClick={() =>
                    setChosen(
                      chosen.size === items.length
                        ? new Set()
                        : new Set(items.map((item) => item.id)),
                    )
                  }
                >
                  {chosen.size === items.length ? "Hiçbiri" : "Tümü"}
                </button>
              </div>
              <ul className="flex max-h-[min(13rem,30dvh)] flex-col overflow-y-auto">
                {items.map((item) => (
                  <li key={item.id}>
                    <label className="flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-[12px] leading-4 hover:bg-muted pointer-coarse:py-2.5 max-md:text-sm">
                      <input
                        type="checkbox"
                        className="size-3.5 shrink-0 accent-teal-700"
                        checked={chosen.has(item.id)}
                        onChange={() => {
                          const next = new Set(chosen);
                          if (next.has(item.id)) next.delete(item.id);
                          else next.add(item.id);
                          setChosen(next);
                        }}
                      />
                      <span className="truncate">{item.label}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex gap-1 pt-1">
                <Button
                  type="button"
                  size="sm"
                  className="h-6 flex-1 px-2 text-[12px] pointer-coarse:h-10 max-md:text-sm"
                  disabled={chosen.size === 0}
                  onClick={() => {
                    onCopy?.(
                      items
                        .filter((item) => chosen.has(item.id))
                        .map((item) => item.id),
                    );
                    close();
                  }}
                >
                  Taşı ({chosen.size})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[12px] pointer-coarse:h-10 max-md:text-sm"
                  onClick={close}
                >
                  Vazgeç
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Takvimdeki kaydın görünen adı (kopyalama listesi ve bildirimler) */
function entryLabel(entry: IsgEntry, firmById: Map<number, IsgCalendarFirm>) {
  return entry.firmId
    ? (firmById.get(entry.firmId)?.displayName ?? "Firma")
    : ISG_KIND_LABEL[entry.kind];
}

/** Gün başlığının kiminle / bölge şeridi */
function DayInfo({
  date,
  companion,
  region,
  onSaveCompanion,
  onSaveRegion,
}: {
  date: string;
  companion: string;
  region: string;
  onSaveCompanion: (text: string) => void;
  onSaveRegion: (text: string) => void;
}) {
  return (
    // Telefonda kutulara yazılmaz: dokununca gün paneli açılır, orada yazılır
    <div
      className={cn(
        "flex flex-col bg-slate-100 py-px dark:bg-slate-800 pointer-coarse:pointer-events-none",
        !companion && !region && "pointer-coarse:hidden",
      )}
    >
      <CompanionInput
        date={date}
        initial={companion}
        onSave={onSaveCompanion}
      />
      <RegionInput date={date} initial={region} onSave={onSaveRegion} />
    </div>
  );
}

/** Günün bölge notu: yazılır, kutudan çıkınca kaydedilir */
function RegionInput({
  date,
  initial,
  onSave,
}: {
  date: string;
  initial: string;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <input
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => onSave(text)}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      onClick={(event) => event.stopPropagation()}
      maxLength={120}
      placeholder="Bölge"
      title={text || "Bölge"}
      aria-label={`${formatIsgDate(date)} bölge notu`}
      className={cn(
        "h-[15px] w-full min-w-0 rounded-sm bg-transparent px-1 text-center text-[11.5px] font-bold text-slate-900 uppercase outline-none placeholder:font-normal placeholder:normal-case placeholder:text-slate-400 hover:bg-white focus:bg-white dark:text-slate-100",
      )}
    />
  );
}

/** Kokpit'teki hekimler ("Dr. Ali KÖSE"): "Kiminle" ve hekim alanlarındaki liste */
const ChoicesContext = createContext<{
  physicians: string[];
  /** Takvime yazarken önerilen firmalar (uzmanın listesi) */
  firms: SuggestOption[];
  /** Başka uzmanın takvimi açıksa o uzman */
  expertParam: number | null;
}>({ physicians: [], firms: [], expertParam: null });

/** "Kiminle" önerileri: Bireysel ve hekimler; listede olmayan ad elle yazılır */
function useCompanionOptions(): SuggestOption[] {
  const { physicians } = useContext(ChoicesContext);
  return useMemo(
    () => [
      { id: "bireysel", label: "Bireysel" },
      ...physicians.map((name) => ({
        id: name,
        label: name,
        group: "Hekimler",
      })),
    ],
    [physicians],
  );
}

/**
 * Günün kiminle geçtiği: "Bireysel" ya da hekim adı. Hekimli gün teal
 * etiketle görünür (kırmızı iptal firmalara ayrıldığı için).
 */
function CompanionInput({
  date,
  initial,
  onSave,
  autoFocus = false,
}: {
  date: string;
  initial: string;
  onSave: (text: string) => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(initial);
  const filled = text.trim() !== "";
  const doctor = filled && !isSolo(text);
  const options = useCompanionOptions();
  return (
    <span className="group/kim relative flex">
      <SuggestInput
        value={text}
        autoFocus={autoFocus}
        options={options}
        onValueChange={setText}
        onPick={(option) => onSave(option.label)}
        arrowClassName="w-4 rounded-sm text-slate-500 opacity-0 group-focus-within/kim:opacity-100 group-hover/kim:opacity-100 hover:bg-white hover:text-slate-900"
        onBlur={() => onSave(text)}
        onKeyDown={(event) =>
          event.key === "Enter" && event.currentTarget.blur()
        }
        onClick={(event) => event.stopPropagation()}
        maxLength={60}
        placeholder="Kiminle"
        title="Bireysel ya da hekim adı"
        aria-label={`${formatIsgDate(date)} kiminle`}
        className={cn(
          "h-[15px] w-full min-w-0 rounded-sm px-1 text-center text-[11.5px] font-bold uppercase outline-none placeholder:font-normal placeholder:normal-case placeholder:text-slate-400 focus:bg-white",
          "bg-transparent hover:bg-white",
          doctor
            ? "text-teal-800 dark:text-teal-300"
            : "text-slate-700 dark:text-slate-300",
        )}
      />
    </span>
  );
}

/** Gün işlerinin simgesi */
const KIND_ICON: Partial<Record<IsgEntryKind, typeof Building2>> = {
  OFFICE: Building2,
  HOME_OFFICE: House,
  TRAINING: GraduationCap,
  LEAVE: Palmtree,
};
function KindIcon({ kind }: { kind: IsgEntryKind }) {
  const Icon = KIND_ICON[kind];
  return Icon ? <Icon className="mt-px size-3.5 shrink-0" aria-hidden /> : null;
}

function EntryChip({
  entry,
  firm,
  marks = [],
  times,
  onOpen,
  disabled,
}: {
  entry: IsgEntry;
  firm: IsgCalendarFirm | undefined;
  /** Kontrol işaretleri, en önemlisi başta: hücre onun rengini alır */
  marks?: EntryFlag[];
  /** Firmanın bu ay kaç kez yazıldığı */
  times: number;
  onOpen: () => void;
  disabled: boolean;
}) {
  const isVisit = entry.kind === "VISIT";
  const label = isVisit
    ? (firm?.displayName ?? "Firma")
    : entry.note
      ? `${ISG_KIND_LABEL[entry.kind]}: ${entry.note}`
      : ISG_KIND_LABEL[entry.kind];
  const highlight = useContext(HighlightContext);
  const compact = useContext(CompactContext);
  const [flag] = marks;
  const repeated = isVisit && times > 1 && entry.status !== "MISSED";
  const flagText = marks
    .map((mark) =>
      mark === "FOREIGN" && firm?.expertName
        ? `${FLAG_INFO[mark].hint} (${firm.expertName})`
        : FLAG_INFO[mark].hint,
    )
    .join(" · ");

  return (
    <button
      type="button"
      draggable
      onDragStart={(event) =>
        setPayload(event, { type: "entry", entryId: entry.id })
      }
      onClick={(event) => {
        if (disabled) return;
        event.stopPropagation();
        onOpen();
      }}
      title={[
        label,
        ISG_STATUS_LABEL[entry.status],
        entry.withPhysician
          ? `Hekimle${entry.physicianName ? `: ${entry.physicianName}` : ""}`
          : isVisit
            ? "Bireysel"
            : null,
        entry.note && isVisit ? entry.note : null,
        firm && firm.name !== label ? firm.name : null,
        flagText,
      ]
        .filter(Boolean)
        .join(" · ")}
      className={cn(
        "group flex w-full cursor-grab items-start gap-1 text-left active:cursor-grabbing",
        compact
          ? // Ay görünümü: Excel hücresi gibi — tek satır, ortalı, renk hücrenin tamamında
            cn(
              "h-[17px] items-center justify-center rounded-none border-0 border-b border-b-slate-300 px-1 text-center text-[12px] leading-4 whitespace-nowrap text-slate-900 dark:border-b-slate-600 dark:text-slate-100",
              "pointer-coarse:h-11 pointer-coarse:text-[17px] pointer-coarse:leading-6",
              !isVisit &&
                // Gri "burada olmayan"ın rengi; gün işleri onunla karışmasın
                "bg-cyan-100 font-semibold tracking-wide text-cyan-900 uppercase dark:bg-cyan-950 dark:text-cyan-100",
              isVisit &&
                entry.status === "PLANNED" &&
                (flag ? FLAG_INFO[flag].fill : "hover:bg-slate-50"),
              highlight && isVisit && !flag && "opacity-45",
              isVisit &&
                entry.status === "DONE" &&
                "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
              isVisit &&
                entry.status === "MISSED" &&
                "bg-slate-100 text-slate-500 line-through dark:bg-slate-800 dark:text-slate-400",
            )
          : cn(
              "rounded-md border px-1.5 py-1 text-[13px] leading-snug",
              !isVisit &&
                "border-cyan-300 bg-cyan-50 font-semibold text-cyan-900 uppercase dark:bg-cyan-950 dark:text-cyan-100",
              isVisit &&
                entry.status === "PLANNED" &&
                (flag && highlight
                  ? FLAG_INFO[flag].tint
                  : "border-border bg-background hover:border-teal-500/60"),
              // Vurgu açıkken sorunsuz ziyaretler geri planda kalır
              highlight && isVisit && !flag && "opacity-45",
              isVisit &&
                entry.status === "DONE" &&
                "border-emerald-500/40 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
              isVisit &&
                entry.status === "MISSED" &&
                "border-slate-300 bg-slate-100 text-slate-500 line-through dark:bg-slate-800 dark:text-slate-400",
              // Excel'deki renkler: sol şeritte kontrol işareti
              flag && (highlight ? "border-l-[5px]" : "border-l-[3px]"),
              flag && FLAG_INFO[flag].stripe,
            ),
      )}
    >
      {entry.status === "DONE" && (
        <Check className="mt-px size-3 shrink-0" strokeWidth={3} aria-hidden />
      )}
      {!isVisit && !compact && KIND_ICON[entry.kind] && (
        <KindIcon kind={entry.kind} />
      )}
      <span
        className={cn(
          "min-w-0",
          compact ? "truncate" : "flex-1 break-words",
          compact && repeated && "flex-1",
        )}
      >
        {label}
      </span>
      {entry.withPhysician && (
        <span className="shrink-0 rounded bg-teal-100 px-1 text-[10px] leading-[14px] font-semibold text-teal-800 no-underline dark:bg-teal-900 dark:text-teal-100">
          DR
        </span>
      )}
      {repeated && (
        <span
          className="shrink-0 rounded bg-white/80 px-1 text-[10px] leading-[14px] font-semibold text-slate-800 ring-1 ring-black/5 dark:bg-slate-900/80 dark:text-slate-100"
          title={`Bu ay ${times} kez yazılmış`}
        >
          {times} kez
        </span>
      )}
    </button>
  );
}

/* ---------- Sağdaki firma listesi ---------- */

function FirmSidebar({
  onHide,
  expertId,
  firms,
  counts,
  firmFlags,
  selected,
  onSelect,
  expertParam,
  firmsHref,
  onFirmAdded,
  onListed,
  onRenamed,
  showToast,
}: {
  firms: IsgCalendarFirm[];
  counts: Map<number, { planned: number; done: number }>;
  /** Firmanın bu ayki kontrol işareti: listede aynı renkle gösterilir */
  firmFlags: Map<number, EntryFlag[]>;
  selected: Payload | null;
  onSelect: (payload: Payload | null) => void;
  expertParam: number | null;
  onHide: () => void;
  /** Takvimi açılan uzman: aramada onun firmaları tekrar gösterilmez */
  expertId: number | null;
  firmsHref: string;
  onFirmAdded: () => void;
  /** Listeye eklendi / çıkarıldı: geçmişe yazılır, geri alma işlevi döner */
  onListed: (firmId: number, name: string, listed: boolean) => () => void;
  onRenamed: (firm: IsgCalendarFirm, shortName: string | null) => void;
  showToast: ReturnType<typeof useToasts>["showToast"];
}) {
  const highlight = useContext(HighlightContext);
  const [search, setSearch] = useState("");
  // Kısa adı düzenlenen firma (kalem simgesi)
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(
    null,
  );
  // Onay bekleyen ekleme: listedeki firma ya da yazılan adla yeni firma
  const [asking, setAsking] = useState<IsgFirmSearchResult | "new" | null>(
    null,
  );
  const [adding, setAdding] = useState(false);
  const [pool, setPool] = useState<{
    query: string;
    firms: IsgFirmSearchResult[];
  } | null>(null);

  // Aranan ad listede yoksa bütün OSGB firmalarında da ara (kısa bekleme ile)
  const poolQuery = search.trim();
  useEffect(() => {
    if (poolQuery.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchIsgFirms(poolQuery, expertId)
        .then(
          (found) => !cancelled && setPool({ query: poolQuery, firms: found }),
        )
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [poolQuery, expertId]);
  const poolFirms =
    poolQuery.length >= 2 && pool?.query === poolQuery ? pool.firms : [];

  const own = firms.filter((firm) => firm.isListed && firm.status === "ACTIVE");
  const q = search.trim().toLocaleLowerCase("tr-TR");
  const visible = own.filter(
    (firm) =>
      !q ||
      `${firm.displayName} ${firm.name} ${firm.district ?? ""}`
        .toLocaleLowerCase("tr-TR")
        .includes(q),
  );
  const missingCount = own.filter(
    (firm) => (counts.get(firm.id)?.planned ?? 0) < firm.monthlyVisits,
  ).length;

  const saveShortName = async (id: number, text: string) => {
    try {
      const shortName = text.trim() || null;
      const firm = firms.find((item) => item.id === id);
      await setIsgNickname(id, shortName, expertParam);
      if (firm && firm.nickname !== shortName) onRenamed(firm, shortName);
      setEditing(null);
      onFirmAdded();
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  /** Firmayı takvimdeki uzmanın listesine ekler; ataması değişmez */
  const addToList = async (firm: IsgFirmSearchResult) => {
    try {
      await listIsgFirm(firm.id, expertParam);
      setSearch("");
      showToast({
        kind: "success",
        title: `${firm.displayName} listeye eklendi.`,
        description: firm.expertName
          ? `Atalı uzmanı ${firm.expertName} olarak kalır.`
          : undefined,
        actionLabel: "Geri al",
        onAction: onListed(firm.id, firm.displayName, true),
      });
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    } finally {
      onFirmAdded();
    }
  };

  /** Yalnız listeden çıkarır; atama ve takvimdeki ziyaretler değişmez */
  const [removing, setRemoving] = useState<IsgCalendarFirm | null>(null);
  const removeFirm = async (firm: IsgCalendarFirm) => {
    try {
      await unlistIsgFirm(firm.id, expertParam);
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
      return;
    } finally {
      onFirmAdded();
    }
    if (selected?.type === "firm" && selected.firmId === firm.id)
      onSelect(null);
    showToast({
      kind: "success",
      title: `${firm.displayName} listeden çıkarıldı.`,
      description: firm.isOwn
        ? "Ataması değişmedi. Aramayla bulup yeniden ekleyebilirsiniz."
        : undefined,
      actionLabel: "Geri al",
      onAction: onListed(firm.id, firm.displayName, false),
    });
  };

  /** Aranan firma hiçbir yerde yoksa: yazılan adla yeni firma, takvimdeki uzmana */
  const addFirm = async () => {
    const name = search.trim();
    if (name.length < 2) return;
    setAdding(true);
    try {
      // Takvimdeki uzmanın listesine girer; atama ayrı yapılır
      const result = await createIsgFirms({
        expertId: expertParam,
        names: [name],
        list: true,
      });
      if (result.firmIds[0]) onListed(result.firmIds[0], name, true);
      if (result.claimed)
        showToast({
          kind: "success",
          title: "Firma listede vardı; listenize eklendi.",
        });
      setSearch("");
      onFirmAdded();
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    } finally {
      setAdding(false);
    }
  };

  const isSelected = (payload: Payload) =>
    selected?.type === payload.type &&
    (payload.type === "firm"
      ? selected.type === "firm" && selected.firmId === payload.firmId
      : payload.type === "kind" &&
        selected.type === "kind" &&
        selected.kind === payload.kind);

  const toggle = (payload: Payload) =>
    onSelect(isSelected(payload) ? null : payload);

  return (
    <aside
      aria-label="Firma listem"
      className="order-1 flex max-h-80 flex-col overflow-hidden rounded-2xl border border-border bg-card lg:sticky lg:top-4 lg:order-2 lg:max-h-[calc(100dvh-6rem)]"
    >
      <FirmMatches
        expertId={expertParam}
        reloadKey={firms}
        onMerged={onFirmAdded}
        showToast={showToast}
      />
      <div className="flex flex-col gap-1.5 border-b border-border p-2">
        <div className="flex items-center justify-between gap-2">
          <h2
            className="text-sm font-semibold"
            title="Firmaların yanındaki sayı: bu ay planlanan / gereken ziyaret"
          >
            Firma listem{" "}
            <span className="font-normal text-muted-foreground">
              ({own.length})
            </span>
          </h2>
          <span className="flex items-center gap-2">
            <Link
              href={firmsHref}
              className="text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              Düzenle
            </Link>
            <button
              type="button"
              onClick={onHide}
              className="text-xs text-muted-foreground hover:text-foreground hover:underline"
              title="Takvim bütün genişliği kullansın"
            >
              Gizle
            </button>
          </span>
        </div>
        {missingCount > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {missingCount} firmanın bu ay planı eksik.
          </p>
        )}
        <label className="flex h-8 items-center gap-2 rounded-lg border border-input bg-background px-2 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
          <Search
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="sr-only">Firma ara</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Firma ara"
            className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-xs"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {ISG_DAY_KINDS.map(({ kind, label }) => (
            <button
              key={kind}
              type="button"
              draggable
              onDragStart={(event) => setPayload(event, { type: "kind", kind })}
              onClick={() => toggle({ type: "kind", kind })}
              className={cn(
                "cursor-grab rounded-md border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground italic hover:text-foreground",
                isSelected({ type: "kind", kind }) &&
                  "border-teal-600 bg-teal-50 text-teal-900 not-italic dark:bg-teal-950 dark:text-teal-100",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {visible.map((firm) => {
          const count = counts.get(firm.id) ?? { planned: 0, done: 0 };
          const complete = count.planned >= firm.monthlyVisits;
          const active = isSelected({ type: "firm", firmId: firm.id });
          const marks = firmFlags.get(firm.id) ?? [];
          const [flag] = marks;
          return (
            <li key={firm.id} className="group/firm relative">
              {editing?.id === firm.id ? (
                <form
                  className="flex items-center gap-1 px-1.5 py-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveShortName(firm.id, editing.text);
                  }}
                >
                  <Input
                    autoFocus
                    value={editing.text}
                    onChange={(event) =>
                      setEditing({ id: firm.id, text: event.target.value })
                    }
                    onKeyDown={(event) =>
                      event.key === "Escape" && setEditing(null)
                    }
                    maxLength={60}
                    placeholder={firm.displayName}
                    aria-label="Kısa ad"
                    className="h-7 text-xs"
                  />
                  <Button
                    type="submit"
                    size="icon-sm"
                    aria-label="Kısa adı kaydet"
                  >
                    <Check aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Vazgeç"
                    onClick={() => setEditing(null)}
                  >
                    <X aria-hidden />
                  </Button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    draggable
                    onDragStart={(event) =>
                      setPayload(event, { type: "firm", firmId: firm.id })
                    }
                    onClick={() => toggle({ type: "firm", firmId: firm.id })}
                    className={cn(
                      "group flex min-h-8 w-full cursor-grab items-center gap-1.5 rounded-md py-1 pr-9 pl-1.5 text-left pointer-coarse:pr-17 text-sm hover:bg-muted active:cursor-grabbing",
                      flag &&
                        highlight &&
                        !active &&
                        cn(
                          "mb-0.5 border border-l-[5px]",
                          FLAG_INFO[flag].tint,
                          FLAG_INFO[flag].stripe,
                        ),
                      active &&
                        "bg-teal-50 ring-1 ring-teal-600 dark:bg-teal-950",
                    )}
                  >
                    <GripVertical
                      className="size-3.5 shrink-0 text-muted-foreground/50 group-hover:text-muted-foreground"
                      aria-hidden
                    />
                    <span
                      className="min-w-0 flex-1"
                      title={[
                        firm.name,
                        firm.district,
                        ...marks.map((mark) => FLAG_INFO[mark].title),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    >
                      <span className="flex items-center gap-1.5 truncate text-xs font-medium">
                        {flag && !highlight && (
                          <span
                            className={cn(
                              "size-2 shrink-0 rounded-full",
                              FLAG_INFO[flag].dot,
                            )}
                            aria-hidden
                          />
                        )}
                        <span className="truncate">{firm.displayName}</span>
                      </span>
                      {/* Kısa adın altında resmi unvan ve ilçe */}
                      {(firm.name !== firm.displayName ||
                        firm.district ||
                        !firm.isOwn) && (
                        <span className="block truncate text-[10px] leading-tight text-muted-foreground">
                          {[
                            // Atalı uzmanı başka biriyse adı yazar
                            !firm.isOwn
                              ? firm.expertName
                                ? `atalı: ${firm.expertName}`
                                : "atanmamış"
                              : null,
                            firm.name !== firm.displayName ? firm.name : null,
                            firm.district,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </span>
                    {firm.monthlyVisits === 0 && count.planned > 0 && (
                      <span
                        title={`Bu ay planlanan ${count.planned}, gidilen ${count.done}`}
                        className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground tabular-nums"
                      >
                        {count.planned}
                      </span>
                    )}
                    {firm.monthlyVisits > 0 && (
                      <span
                        title={`Bu ay planlanan ${count.planned}, gereken ${firm.monthlyVisits}, gidilen ${count.done}`}
                        className={cn(
                          "shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                          complete
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100"
                            : "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100",
                        )}
                      >
                        {count.planned}/{firm.monthlyVisits}
                      </span>
                    )}
                  </button>
                  {/* Çarpı hep aynı yerde ve büyük; kalem üzerine gelince (telefonda hep) */}
                  <span className="absolute inset-y-0 right-0 flex items-center">
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({
                          id: firm.id,
                          text: firm.shortName ?? firm.displayName,
                        })
                      }
                      title="Kısa adı değiştir (yalnız bu takvimde görünür)"
                      aria-label={`${firm.displayName} kısa adını değiştir`}
                      className="flex size-8 items-center justify-center rounded-md bg-card text-muted-foreground opacity-0 shadow-sm group-hover/firm:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:bg-transparent pointer-coarse:opacity-100 pointer-coarse:shadow-none"
                    >
                      <Pencil className="size-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRemoving(firm)}
                      title="Listemden çıkar"
                      aria-label={`${firm.displayName} listeden çıkar`}
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground/60 hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950"
                    >
                      <X className="size-[18px]" aria-hidden />
                    </button>
                  </span>
                </>
              )}
            </li>
          );
        })}
        {own.length === 0 && (
          <li className="px-2 py-6 text-center text-xs text-muted-foreground">
            Henüz firma yok. Yukarıdaki kutuya firma adını yazıp bulun ya da{" "}
            <Link href={firmsHref} className="underline">
              Firmalar
            </Link>{" "}
            sayfasından ekleyin.
          </li>
        )}
        {own.length > 0 && visible.length === 0 && poolFirms.length === 0 && (
          <li className="px-2 py-6 text-center text-xs text-muted-foreground">
            Aramaya uyan firma yok.
          </li>
        )}
        {poolFirms.length > 0 && (
          <li className="mt-2 border-t border-border px-1.5 pt-2 pb-1 text-[11px] font-semibold text-muted-foreground uppercase">
            Diğer OSGB firmaları
            <span className="block font-normal normal-case">
              Takvime konabilir ya da + ile listeye eklenir. Ataması değişmez.
            </span>
          </li>
        )}
        {poolFirms.map((firm) => {
          const free = !firm.expertId;
          const payload: Payload = {
            type: "firm",
            firmId: firm.id,
            name: firm.displayName,
            foreign: !free,
          };
          return (
            <li key={`pool-${firm.id}`} className="flex items-center gap-1">
              <button
                type="button"
                draggable
                onDragStart={(event) => setPayload(event, payload)}
                onClick={() => toggle(payload)}
                title={
                  free
                    ? "Atanmamış firma"
                    : `Atalı uzmanı ${firm.expertName}; ataması değişmez.`
                }
                className={cn(
                  "group flex min-w-0 flex-1 cursor-grab items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-left text-sm hover:bg-muted active:cursor-grabbing",
                  !free && "border-l-4 border-l-sky-600",
                  isSelected(payload) &&
                    "bg-teal-50 ring-1 ring-teal-600 dark:bg-teal-950",
                )}
              >
                <GripVertical
                  className="size-3.5 shrink-0 text-muted-foreground/50"
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">
                    {firm.displayName}
                  </span>
                  <span className="block truncate text-[10px] leading-tight text-muted-foreground">
                    {[
                      firm.name !== firm.displayName ? firm.name : null,
                      firm.district,
                      free ? "atanmamış" : `atalı: ${firm.expertName}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                onClick={() => setAsking(firm)}
                title="Listeye ekle"
                aria-label={`${firm.displayName} listeye ekle`}
              >
                <Plus className="text-teal-600" aria-hidden />
              </Button>
            </li>
          );
        })}
      </ul>

      {poolQuery.length >= 2 && pool?.query === poolQuery && (
        <div className="border-t border-border p-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-auto w-full justify-start py-1.5 text-left text-xs whitespace-normal text-muted-foreground"
            disabled={adding}
            onClick={() => setAsking("new")}
          >
            {adding ? (
              <LoaderCircle className="animate-spin" aria-hidden />
            ) : (
              <Plus aria-hidden />
            )}
            <span>
              Aradığınız firma listede yok mu?{" "}
              <strong className="text-foreground">“{poolQuery}”</strong> adıyla
              yeni firma ekleyin.
            </span>
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={asking !== null}
        title={
          asking === "new"
            ? `“${poolQuery}” adıyla yeni firma açılsın mı?`
            : `${asking?.displayName ?? "Firma"} listeye eklensin mi?`
        }
        description={
          asking === "new"
            ? "Aradığınız firma yukarıdaki sonuçlarda varsa onu seçin; aynı firma iki kez açılmasın."
            : asking?.expertName
              ? `${asking.name} · Atalı uzmanı ${asking.expertName} olarak kalır.`
              : `${asking?.name ?? ""} · Atama yapılmaz, yalnız listede görünür.`
        }
        confirmLabel={asking === "new" ? "Yeni firma aç" : "Listeye ekle"}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          if (asking === "new") void addFirm();
          else if (asking) void addToList(asking);
          setAsking(null);
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        title={`${removing?.displayName ?? "Firma"} listenizden çıkarılsın mı?`}
        description={
          removing && counts.get(removing.id)?.planned
            ? "Takvimdeki ziyaretleri silinmez, ataması değişmez. İsterseniz aramayla yeniden ekleyebilirsiniz."
            : "Ataması değişmez. İsterseniz aramayla yeniden ekleyebilirsiniz."
        }
        confirmLabel="Listeden çıkar"
        destructive
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) void removeFirm(removing);
          setRemoving(null);
        }}
      />
    </aside>
  );
}

/* ---------- Eşleşme önerileri ---------- */

/**
 * Haftalık Kokpit aktarımında gelen firma, uzmanın kendi eklediği firmaya
 * benziyorsa uzmana sorulur. "Aynı firma": kayıtlar birleşir, uzmanın yazdığı
 * ad kendi takviminde kalır. "Farklı firma": bir daha sorulmaz.
 */
function FirmMatches({
  expertId,
  reloadKey,
  onMerged,
  showToast,
}: {
  expertId: number | null;
  /** Değişince öneriler yeniden okunur (takvim yenilendiğinde) */
  reloadKey: unknown;
  onMerged: () => void;
  showToast: ReturnType<typeof useToasts>["showToast"];
}) {
  const [matches, setMatches] = useState<IsgFirmMatch[]>([]);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchIsgFirmMatches(expertId)
      .then((rows) => !cancelled && setMatches(rows))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [expertId, reloadKey]);

  if (matches.length === 0) return null;

  const answer = async (match: IsgFirmMatch, same: boolean) => {
    setBusy(match.id);
    try {
      await answerIsgFirmMatch(match.id, same);
      setMatches((rows) =>
        rows.filter((row) =>
          same ? row.firm.id !== match.firm.id : row.id !== match.id,
        ),
      );
      showToast({
        kind: "success",
        title: same
          ? `${match.firm.displayName} Kokpit kaydıyla eşleşti.`
          : "Farklı firma olarak kaydedildi.",
        description: same ? "Takviminizdeki adı aynı kalır." : undefined,
      });
      if (same) onMerged();
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex max-h-60 flex-col gap-2 overflow-y-auto border-b border-amber-200 bg-amber-50 p-2">
      <p className="text-xs font-semibold text-amber-900">
        Eşleşme önerisi ({matches.length})
      </p>
      {matches.map((match) => (
        <div
          key={match.id}
          className="flex flex-col gap-1.5 rounded-lg border border-amber-200 bg-white p-2 text-xs"
        >
          <p className="leading-snug text-slate-700">
            Eklediğiniz{" "}
            <strong className="text-slate-900">{match.firm.displayName}</strong>
            , Kokpit&apos;e şu adla gelmiş olabilir:
          </p>
          <p className="leading-snug font-semibold text-slate-900">
            {match.official.name}
            {match.official.district && (
              <span className="font-normal text-slate-500">
                {" "}
                · {match.official.district}
              </span>
            )}
          </p>
          <div className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              className="h-7 flex-1 text-xs"
              disabled={busy === match.id}
              onClick={() => void answer(match, true)}
            >
              Aynı firma
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 flex-1 text-xs"
              disabled={busy === match.id}
              onClick={() => void answer(match, false)}
            >
              Farklı firma
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Kontroller ---------- */

/** Excel'deki kontrol tabloları, aynı başlık ve sırayla */
const CHECK_TABLES: {
  category: IsgCheckCategory;
  title: string;
  /** Çipteki kısa ad */
  short: string;
  dot: string;
  /** Takvimdeki kartın sol şeridiyle aynı renk */
  stripe: string;
  /** Tablo başlığının üst çizgisi ve zemini */
  head: string;
  /** Kayıt sayısı rozeti */
  pill: string;
  /** Firma adı hücresi: solda takvimdeki renk, zemin aynı rengin açığı */
  nameClass?: string;
  flag?: EntryFlag;
}[] = [
  {
    category: "MUKERRER",
    short: "Mükerrer",
    title: "MÜKERRER YAZILANLAR",
    dot: "bg-[#ffee4a]",
    stripe: "border-l-[#ffee4a]",
    head: "border-t-[#ffee4a]",
    pill: "bg-[#ffee4a] text-yellow-950",
    nameClass: "border-l-[#ffee4a] bg-yellow-50 dark:bg-yellow-950/40",
    flag: "EXTRA",
  },
  {
    category: "OP_OLAN_BURADA_OLMAYAN",
    short: "Burada olmayan",
    title: "OP. OLAN BURADA OLMAYAN FİRMALAR",
    dot: "bg-slate-400",
    stripe: "border-l-slate-400",
    head: "border-t-slate-400",
    pill: "bg-slate-400 text-slate-950",
  },
  {
    category: "OP_BULUNAMAYAN",
    short: "Bulunamayan",
    title: "OP. BULUNAMAYAN FİRMALAR",
    dot: "bg-orange-400",
    stripe: "border-l-orange-400",
    head: "border-t-orange-400",
    pill: "bg-orange-400 text-slate-950",
    nameClass: "border-l-orange-400 bg-orange-50 dark:bg-orange-950/40",
    flag: "UNREGISTERED",
  },
  {
    category: "OP_FARKLI_UZMANDA",
    short: "Farklı uzmanda",
    title: "OP. FARKLI UZMANDA OLAN FİRMALAR",
    dot: "bg-sky-400",
    stripe: "border-l-sky-400",
    head: "border-t-sky-400",
    pill: "bg-sky-400 text-slate-950",
    nameClass: "border-l-sky-400 bg-sky-50 dark:bg-sky-950/40",
    flag: "FOREIGN",
  },
  {
    category: "GIDEN_VE_ATALI",
    short: "Giden ve atalı",
    title: "GİDEN VE ATALI UZMAN",
    dot: "bg-violet-400",
    stripe: "border-l-violet-400",
    head: "border-t-violet-400",
    pill: "bg-violet-400 text-slate-950",
    nameClass: "border-l-violet-400 bg-violet-50 dark:bg-violet-950/40",
  },
  {
    category: "IPTAL",
    short: "İptal",
    title: "İPTAL FİRMALAR",
    dot: "bg-red-400",
    stripe: "border-l-red-400",
    head: "border-t-red-400",
    pill: "bg-red-400 text-slate-950",
    nameClass: "border-l-red-400 bg-red-50 dark:bg-red-950/40",
    flag: "ENDED",
  },
];

type CheckRow = {
  key: string;
  /** Excel'deki birinci sütun: firma */
  text: string;
  /** İkinci sütun: açıklama */
  note?: string | null;
  auto: boolean;
  noteId?: number;
};

/**
 * Kontrol tabloları. Her tabloda iki tür satır var: sistemin takvimden
 * kendisi bulduğu ("otomatik") ve uzmanın elle yazdığı (firma ya da not).
 * "summary" takvimin üstündeki tek satır; tıklanınca alttaki tablolara iner.
 */
function Checks({
  variant,
  checks,
  firmById,
  firms,
  notes,
  onAddNote,
  onDeleteNote,
  onUpdateNote,
  resolveDrop,
}: {
  /** summary: üstte sayılı çipler · tables: altta tablolar */
  variant: "summary" | "tables";
  checks: {
    missing: { firm: IsgCalendarFirm; planned: number }[];
    flagged: Record<EntryFlag, IsgEntry[]>;
  };
  firmById: Map<number, IsgCalendarFirm>;
  firms: IsgCalendarFirm[];
  notes: IsgCheckNote[];
  onAddNote?: (
    category: IsgCheckCategory,
    text: string,
    firmId: number | null,
    note?: string | null,
  ) => Promise<void>;
  onUpdateNote?: (id: number, note: string | null) => Promise<void>;
  onDeleteNote?: (id: number) => Promise<void>;
  resolveDrop?: (
    payload: Payload,
  ) => { text: string; firmId: number | null } | null;
}) {
  const day = (entry: IsgEntry) => formatIsgDate(entry.date).slice(0, 5);

  const rowsFor = (category: IsgCheckCategory): CheckRow[] => {
    // Yalnız mükerrer otomatik gelir; diğer tablolara uzman elle ekler
    let auto: CheckRow[] = [];
    if (category === "MUKERRER") {
      const byFirm = new Map<number, IsgEntry[]>();
      for (const entry of checks.flagged.EXTRA) {
        byFirm.set(entry.firmId!, [
          ...(byFirm.get(entry.firmId!) ?? []),
          entry,
        ]);
      }
      auto = [...byFirm.entries()].map(([firmId, list]) => ({
        key: `x${firmId}`,
        text: firmById.get(firmId)?.displayName ?? "Firma",
        note: list
          .sort((x, y) => x.date.localeCompare(y.date))
          .map(day)
          .join(", "),
        auto: true,
      }));
    }
    const manual = notes
      .filter((note) => note.category === category)
      .map((note) => ({
        key: `n${note.id}`,
        text: note.text,
        note: note.note,
        auto: false,
        noteId: note.id,
      }));
    return [...auto, ...manual];
  };

  const tables = CHECK_TABLES.map((table) => ({
    ...table,
    rows: rowsFor(table.category),
  }));
  if (variant === "tables") {
    // Excel'deki gibi takvimin altında, başlıkları Excel'le aynı tablolar
    return (
      <section
        id="kontrol-tablolari"
        aria-label="Kontrol tabloları"
        className="grid scroll-mt-4 gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        {tables.map((table) => (
          <CheckTable
            key={table.category}
            title={table.title}
            stripe={table.stripe}
            head={table.head}
            pill={table.pill}
            // Excel'de bu tablo boyasız: firmalar takvimde yok, rengi de yok
            nameClass={table.nameClass}
            rows={table.rows}
            firms={firms}
            onAdd={
              onAddNote
                ? (text, firmId, note) =>
                    onAddNote(table.category, text, firmId, note)
                : undefined
            }
            onDelete={onDeleteNote}
            onUpdate={onUpdateNote}
            resolveDrop={resolveDrop}
          />
        ))}
      </section>
    );
  }

  // Üstte özet: sayılı çipler; basınca alttaki tabloya iner
  return (
    <div className="flex h-full flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-sm">
      <span className="mr-1 inline-flex items-center gap-1.5 font-medium">
        <CircleAlert className="size-4 shrink-0 text-amber-600" aria-hidden />
        Kontroller
      </span>
      {tables.map((table) => (
        <button
          key={table.category}
          type="button"
          title={table.title}
          onClick={() =>
            document
              .getElementById("kontrol-tablolari")
              ?.scrollIntoView({ behavior: "smooth" })
          }
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs",
            table.rows.length
              ? "border-border bg-background font-medium text-foreground hover:border-foreground/30"
              : "border-transparent text-muted-foreground hover:bg-muted",
          )}
        >
          <span
            className={cn(
              "size-2 rounded-full",
              table.rows.length ? table.dot : "bg-muted-foreground/30",
            )}
            aria-hidden
          />
          {table.short}
          <span className="tabular-nums">{table.rows.length}</span>
        </button>
      ))}
    </div>
  );
}

/** Tek kontrol tablosu: satırlar + "+ Ekle" (listeden firma ya da serbest not) */
function CheckTable({
  title,
  head,
  pill,
  nameClass = "border-l-slate-400 bg-slate-50 dark:bg-slate-800",
  rows,
  firms,
  onAdd,
  onDelete,
  onUpdate,
  resolveDrop,
}: {
  title: string;
  stripe: string;
  head: string;
  pill: string;
  nameClass?: string;
  rows: CheckRow[];
  firms: IsgCalendarFirm[];
  onAdd?: (
    text: string,
    firmId: number | null,
    note: string | null,
  ) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
  onUpdate?: (id: number, note: string | null) => Promise<void>;
  /** Sürüklenen firma / takvim kaydı → tabloya yazılacak firma */
  resolveDrop?: (
    payload: Payload,
  ) => { text: string; firmId: number | null } | null;
}) {
  const [over, setOver] = useState(false);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Silinmek üzere onay bekleyen satır
  const [confirming, setConfirming] = useState<number | null>(null);
  const options = useMemo(() => firms.map(firmOption), [firms]);
  // Öneriden seçilen firma; ad değiştirilirse bağ kalkar
  const [picked, setPicked] = useState<SuggestOption | null>(null);

  const submit = async () => {
    const value = text.trim();
    if (!value || !onAdd) return;
    // Yazılan, takvimdeki bir firmanın adıysa firmaya bağlanır
    const lower = value.toLocaleLowerCase("tr-TR");
    const firm = firms.find((item) =>
      picked?.label === value
        ? item.id === picked.id
        : item.displayName.toLocaleLowerCase("tr-TR") === lower ||
          item.name.toLocaleLowerCase("tr-TR") === lower,
    );
    setBusy(true);
    try {
      await onAdd(value, firm?.id ?? null, note.trim() || null);
      setText("");
      setNote("");
      setAdding(false);
    } finally {
      setBusy(false);
    }
  };

  // Sağdaki listeden firma ya da takvimden kayıt sürüklenip bırakılabilir
  const drop = async (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const payload = readPayload(event);
    const item = payload && resolveDrop?.(payload);
    if (!item || !onAdd) return;
    if (rows.some((row) => !row.auto && row.text === item.text)) return;
    setBusy(true);
    try {
      await onAdd(item.text, item.firmId, null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      onDragOver={(event) => {
        if (!onAdd || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        if (!over) setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node))
          setOver(false);
      }}
      onDrop={(event) => void drop(event)}
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border border-t-[3px] border-border bg-card shadow-xs",
        head,
        over && "bg-teal-50 ring-2 ring-teal-500 dark:bg-teal-950",
      )}
    >
      <h3 className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2 text-[11px] font-semibold tracking-wide text-foreground">
        {title}
        <span
          className={cn(
            "min-w-6 rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums",
            rows.length ? pill : "bg-muted text-muted-foreground",
          )}
        >
          {rows.length}
        </span>
      </h3>

      {/* Excel'deki gibi iki sütun: firma | açıklama */}
      {/* 6 satırdan fazlası (yedincisi yarım görünür) tablonun içinde kayar, sayısı başlıkta */}
      <div className="max-h-[188px] shrink-0 overflow-y-auto [scrollbar-width:thin]">
        <table className="w-full table-fixed border-collapse text-[12.5px]">
          <colgroup>
            <col className="w-[45%]" />
            <col />
            <col className="w-7" />
          </colgroup>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                className="group/row border-b border-slate-200 dark:border-slate-700"
              >
                <td
                  className={cn(
                    "border-r border-l-4 border-r-slate-200 px-2 py-1 align-top font-semibold text-slate-900 uppercase dark:border-r-slate-700 dark:text-slate-100",
                    nameClass,
                  )}
                >
                  <span className="block truncate" title={row.text}>
                    {row.text}
                  </span>
                </td>
                <td className="px-1 py-0.5 align-top text-slate-800 dark:text-slate-200">
                  {row.auto || !row.noteId || !onUpdate ? (
                    <span className="block px-1 py-0.5">{row.note}</span>
                  ) : (
                    <NoteInput
                      key={row.note ?? ""}
                      initial={row.note ?? ""}
                      label={`${row.text} açıklaması`}
                      onSave={(value) => onUpdate(row.noteId!, value || null)}
                    />
                  )}
                </td>
                <td className="px-0.5 py-1 text-center align-top">
                  {!row.auto && row.noteId && onDelete && (
                    <button
                      type="button"
                      onClick={() => setConfirming(row.noteId!)}
                      aria-label={`${row.text} satırını sil`}
                      title="Sil"
                      className="rounded p-0.5 text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:text-destructive focus-visible:opacity-100"
                    >
                      <X className="size-3" aria-hidden />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="px-3 py-2 text-[13px] text-muted-foreground">Yok</p>
        )}
      </div>

      {confirming !== null && (
        <div className="flex items-center justify-end gap-1 border-b border-border bg-red-50 px-2 py-1 text-xs dark:bg-red-950">
          <span className="mr-auto">
            {rows.find((row) => row.noteId === confirming)?.text} silinsin mi?
          </span>
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onDelete?.(confirming);
              } finally {
                setBusy(false);
                setConfirming(null);
              }
            }}
            className="rounded bg-destructive px-1.5 py-0.5 font-medium text-white hover:bg-destructive/90 disabled:opacity-60"
          >
            Sil
          </button>
          <button
            type="button"
            onClick={() => setConfirming(null)}
            className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Vazgeç
          </button>
        </div>
      )}

      <div className="p-2">
        {onAdd &&
          (adding ? (
            <form
              className="grid grid-cols-[45%_1fr_auto] gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <SuggestInput
                autoFocus
                value={text}
                onValueChange={setText}
                options={options}
                onPick={setPicked}
                minChars={2}
                limit={6}
                onKeyDown={(event) =>
                  event.key === "Escape" && setAdding(false)
                }
                maxLength={300}
                placeholder="Firma"
                aria-label={`${title}: firma`}
                className={cn(SUGGEST_FIELD_CLASS, "h-7 text-xs md:text-xs")}
              />
              <Input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                onKeyDown={(event) =>
                  event.key === "Escape" && setAdding(false)
                }
                maxLength={300}
                placeholder="Açıklama (isteğe bağlı)"
                aria-label={`${title}: açıklama`}
                className="h-7 text-xs"
              />
              <Button
                type="submit"
                size="icon-sm"
                disabled={busy || !text.trim()}
                aria-label="Ekle"
              >
                {busy ? (
                  <LoaderCircle className="animate-spin" aria-hidden />
                ) : (
                  <Check aria-hidden />
                )}
              </Button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex w-fit items-center gap-1 px-1 text-xs text-teal-700 hover:underline dark:text-teal-300"
            >
              <Plus className="size-3" aria-hidden />
              Ekle
            </button>
          ))}
      </div>
    </section>
  );
}

/** Kontrol satırının açıklaması: yazılır, kutudan çıkınca kaydedilir */
function NoteInput({
  initial,
  label,
  onSave,
}: {
  initial: string;
  label: string;
  onSave: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <input
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => value.trim() !== initial && onSave(value.trim())}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      maxLength={300}
      placeholder="Açıklama yaz"
      aria-label={label}
      className="w-full rounded-sm bg-transparent px-1 py-0.5 outline-none placeholder:text-slate-400 hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-teal-500 dark:hover:bg-slate-800"
    />
  );
}

function Legend() {
  const items = [
    { label: "Planlandı", className: "border-border bg-background" },
    {
      label: "Gidildi",
      className: "border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950",
    },
    {
      label: "Gidilmedi",
      className: "border-slate-300 bg-slate-100 dark:bg-slate-800",
    },
    {
      label: "Ofis, eğitim…",
      className: "border-cyan-300 bg-cyan-100 dark:bg-cyan-950",
    },
  ];
  return (
    <ul className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "inline-block h-3 w-5 rounded border",
              item.className,
            )}
            aria-hidden
          />
          {item.label}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5">
        <span className="rounded bg-sky-100 px-1 text-[10px] font-semibold text-sky-800 dark:bg-sky-900 dark:text-sky-100">
          DR
        </span>
        Hekimle gidildi
      </li>
      {FLAG_ORDER.map((flag) => (
        <li key={flag} className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "inline-block h-3 w-1.5 rounded-sm",
              FLAG_INFO[flag].dot,
            )}
            aria-hidden
          />
          {FLAG_INFO[flag].short}
        </li>
      ))}
    </ul>
  );
}

/* ---------- Kayıt ayrıntısı: durum, hekim, not, tarih ---------- */

function EntryPanel({
  entry,
  firm,
  onClose,
  onSaved,
  onDeleted,
}: {
  entry: IsgEntry;
  firm: IsgCalendarFirm | null;
  onClose: () => void;
  onSaved: (entry: IsgEntry) => void;
  onDeleted: (id: number) => void;
}) {
  const isVisit = entry.kind === "VISIT";
  const [status, setStatus] = useState<IsgEntryStatus>(entry.status);
  const [withPhysician, setWithPhysician] = useState(entry.withPhysician);
  const [physicianName, setPhysicianName] = useState(
    entry.physicianName ?? firm?.physicianName ?? "",
  );
  const { physicians } = useContext(ChoicesContext);
  // Hekim listede yoksa adı elle yazılır
  const [typing, setTyping] = useState(false);
  const [note, setNote] = useState(entry.note ?? "");
  const [date, setDate] = useState(entry.date);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await updateIsgEntry(entry.id, {
        status,
        note,
        ...(date !== entry.date ? { date } : {}),
        ...(isVisit
          ? {
              withPhysician,
              physicianName: withPhysician ? physicianName : null,
            }
          : {}),
      });
      onSaved(updated);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await deleteIsgEntry(entry.id);
      onDeleted(entry.id);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <SidePanel label="Takvim kaydı" onClose={onClose}>
      <form
        className="flex flex-col gap-5 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!saving) void save();
        }}
      >
        <div>
          <p className="text-xs text-muted-foreground">
            {ISG_KIND_LABEL[entry.kind]}
          </p>
          <h2 className="text-lg font-semibold">
            {isVisit
              ? (firm?.displayName ?? "Firma")
              : ISG_KIND_LABEL[entry.kind]}
          </h2>
          {firm && (firm.district || firm.name !== firm.displayName) && (
            <p className="text-sm text-muted-foreground">
              {[
                firm.district,
                firm.name !== firm.displayName ? firm.name : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>

        {isVisit && (
          <div className="flex flex-col gap-1.5">
            <Label>Durum</Label>
            <div className="grid grid-cols-3 gap-1.5">
              {(["PLANNED", "DONE", "MISSED"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setStatus(value)}
                  className={cn(
                    "rounded-lg border px-2 py-2 text-sm",
                    status === value
                      ? value === "DONE"
                        ? "border-emerald-600 bg-emerald-50 font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
                        : value === "MISSED"
                          ? "border-red-600 bg-red-50 font-medium text-red-900 dark:bg-red-950 dark:text-red-100"
                          : "border-teal-600 bg-teal-50 font-medium dark:bg-teal-950"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {ISG_STATUS_LABEL[value]}
                </button>
              ))}
            </div>
          </div>
        )}

        {isVisit && (
          <div className="flex flex-col gap-2">
            <Label>Kiminle</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { value: false, label: "Bireysel" },
                { value: true, label: "Hekimle" },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  onClick={() => setWithPhysician(option.value)}
                  className={cn(
                    "rounded-lg border px-2 py-2 text-sm",
                    withPhysician === option.value
                      ? "border-teal-600 bg-teal-50 font-medium dark:bg-teal-950"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {withPhysician && (
              <div className="relative">
                <Stethoscope
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                {typing ? (
                  <Input
                    autoFocus
                    value={physicianName}
                    onChange={(event) => setPhysicianName(event.target.value)}
                    maxLength={120}
                    placeholder="İşyeri hekiminin adı"
                    aria-label="İşyeri hekiminin adı"
                    className={cn(ISG_INPUT_CLASS, "pl-8")}
                  />
                ) : (
                  <select
                    value={physicianName}
                    onChange={(event) => {
                      if (event.target.value === "elle") {
                        setPhysicianName("");
                        setTyping(true);
                      } else setPhysicianName(event.target.value);
                    }}
                    aria-label="İşyeri hekimi"
                    className={cn(ISG_SELECT_CLASS, "pl-8")}
                  >
                    <option value="">Hekim seçin…</option>
                    {physicianName && !physicians.includes(physicianName) && (
                      <option value={physicianName}>{physicianName}</option>
                    )}
                    {physicians.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    <option value="elle">Listede yok, adını yaz…</option>
                  </select>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="isg-entry-date">Tarih</Label>
          <Input
            id="isg-entry-date"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className={cn(ISG_INPUT_CLASS, "w-44")}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="isg-entry-note">{isVisit ? "Not" : "Açıklama"}</Label>
          <Input
            id="isg-entry-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={300}
            placeholder={
              isVisit ? "Örn. tatbikat yapıldı" : "Örn. yangın eğitimi"
            }
            className={ISG_INPUT_CLASS}
          />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="destructive"
            disabled={saving}
            onClick={() => setConfirmDelete(true)}
          >
            Takvimden çıkar
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={saving || !date}>
              {saving && <LoaderCircle className="animate-spin" aria-hidden />}
              Kaydet
            </Button>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={confirmDelete}
        title="Takvimden çıkarılsın mı?"
        description="Kayıt bu günden silinir. Firma listenizde kalır."
        confirmLabel="Çıkar"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void remove();
        }}
      />
    </SidePanel>
  );
}

/* ---------- Plan gönderimi ---------- */

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}

/** Takvimin üstünde: bu ayın planı yöneticiye gönderildi mi */
function PlanBar({
  plan,
  month,
  isSelf,
  expertName,
  hasVisits,
  onSubmit,
}: {
  plan: IsgPlan | null;
  month: string;
  isSelf: boolean;
  expertName: string | null;
  hasVisits: boolean;
  onSubmit: () => void;
}) {
  const title = monthTitle(month);
  const who = isSelf ? "" : `${expertName ?? "Uzman"} · `;

  if (!plan) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm">
        <span className="flex items-center gap-2 text-muted-foreground">
          <span
            className="size-2 shrink-0 rounded-full bg-slate-400"
            aria-hidden
          />
          {who}
          <span className="capitalize">{title}</span> planı henüz yöneticiye
          gönderilmedi.
        </span>
        {isSelf && (
          <Button
            size="sm"
            onClick={onSubmit}
            disabled={!hasVisits}
            title={hasVisits ? undefined : "Önce firmaları günlere yerleştirin"}
          >
            <Send aria-hidden />
            Yöneticiye gönder
          </Button>
        )}
      </div>
    );
  }

  if (plan.changedAfterSubmit) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/60">
        <span className="flex items-center gap-2">
          <span
            className="size-2 shrink-0 rounded-full bg-amber-500"
            aria-hidden
          />
          {who}Plan {formatDateTime(plan.submittedAt)} tarihinde gönderildi;
          sonra takvimde değişiklik yapıldı.
        </span>
        {isSelf && (
          <Button size="sm" onClick={onSubmit}>
            <Send aria-hidden />
            Güncel planı gönder
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-emerald-500/40 bg-emerald-50 px-3 py-2 text-sm dark:bg-emerald-950/60">
      <Check className="size-4 shrink-0 text-emerald-600" aria-hidden />
      <span>
        {who}
        <span className="capitalize">{title}</span> planı{" "}
        {formatDateTime(plan.submittedAt)} tarihinde yöneticiye gönderildi
        {plan.submitCount > 1 ? ` (${plan.submitCount}. gönderim)` : ""}.
      </span>
      {plan.note && (
        <span className="text-muted-foreground">Not: {plan.note}</span>
      )}
    </div>
  );
}

function SubmitPlanPanel({
  month,
  plan,
  visitCount,
  firmCount,
  missing,
  onClose,
  onSubmit,
}: {
  month: string;
  plan: IsgPlan | null;
  visitCount: number;
  firmCount: number;
  missing: { firm: IsgCalendarFirm; planned: number }[];
  onClose: () => void;
  onSubmit: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState(plan?.note ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await onSubmit(note);
    } catch (err) {
      setError(errorMessage(err));
      setSending(false);
    }
  };

  return (
    <SidePanel label="Planı yöneticiye gönder" onClose={onClose}>
      <form
        className="flex flex-col gap-5 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!sending) void send();
        }}
      >
        <div>
          <h2 className="text-lg font-semibold">
            {plan ? "Güncel planı gönder" : "Planı yöneticiye gönder"}
          </h2>
          <p className="text-sm text-muted-foreground">
            <span className="capitalize">{monthTitle(month)}</span> ziyaret
            planınız İSG yöneticisine iletilir. Excel hazırlayıp e-postayla
            göndermenize gerek yok.
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border px-3 py-2">
            <dt className="text-xs text-muted-foreground">Planlanan ziyaret</dt>
            <dd className="text-xl font-semibold tabular-nums">{visitCount}</dd>
          </div>
          <div className="rounded-xl border border-border px-3 py-2">
            <dt className="text-xs text-muted-foreground">Firma</dt>
            <dd className="text-xl font-semibold tabular-nums">{firmCount}</dd>
          </div>
        </dl>

        {missing.length > 0 && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/60">
            <p className="font-medium">{missing.length} firmanın planı eksik</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {missing
                .slice(0, 8)
                .map(
                  ({ firm, planned }) =>
                    `${firm.displayName} (${planned}/${firm.monthlyVisits})`,
                )
                .join(", ")}
              {missing.length > 8 ? ` ve ${missing.length - 8} firma daha` : ""}
            </p>
            <p className="mt-1 text-xs">
              Yine de gönderebilirsiniz; yönetici bu firmaları eksik olarak
              görür.
            </p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="isg-plan-note">Yöneticiye not (isteğe bağlı)</Label>
          <textarea
            id="isg-plan-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Örn. 22–26 Aralık izinliyim, o haftanın ziyaretleri Ocak başına kaydı."
            className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={sending}>
            {sending ? (
              <LoaderCircle className="animate-spin" aria-hidden />
            ) : (
              <Send aria-hidden />
            )}
            Gönder
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
