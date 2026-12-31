"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Check,
  Copy,
  FileDown,
  FileSpreadsheet,
  FileUp,
  Redo2,
  Send,
  StickyNote,
  Undo2,
  X,
} from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  addKvkFirmsToList,
  downloadKvkCalendar,
  fetchKvkCalendar,
  KVK_PLANS_CHANGED_EVENT,
  markKvkPlanSeen,
  readKvkExcel,
  KVK_CELL_STATUS_LABEL,
  removeKvkFirmFromList,
  renameKvkListedFirm,
  saveKvkCells,
  submitKvkPlan,
  searchKvkCalendarFirms,
  type KvkCalendar,
  type KvkCalendarFirm,
  type KvkCell,
} from "@/lib/kvk-calendar";
import { cn } from "@/lib/utils";

import { ISG_CALENDAR_ZOOM_CLASS } from "../isg/isg-shared";
import { SuggestInput, type SuggestOption } from "../isg/isg-suggest-input";
import { KvkCellPanel, KvkExcelPanel } from "./kvk-calendar-panels";
import { KvkDayMenu } from "./kvk-day-menu";
import { KvkExpertPicker, planDay, planState } from "./kvk-expert-picker";
import {
  KVK_DAY_WORKS,
  KVK_FIRM_DRAG_TYPE,
  KvkFirmList,
} from "./kvk-firm-list";
import { errorText } from "./kvk-shared";

const DAY = 86_400_000;
const DAY_WORK_NAMES = new Set(
  KVK_DAY_WORKS.map((work) => work.label.toLocaleLowerCase("tr-TR")),
);
const LEGEND = [
  { label: "Gidildi", color: "bg-emerald-300" },
  { label: "Gidilmedi", color: "bg-slate-300" },
  { label: "Ofis, eğitim, izin", color: "bg-cyan-300" },
  { label: "Listede: bu ay ziyareti yok", color: "bg-amber-300" },
];
const DRAG_TYPE = "application/x-kvk-cell";
/** Excel'deki gibi: haftada en az dört satır, dolunca altına bir boş satır */
const MIN_ROWS = 4;
const MAX_ROWS = 30;

const SIDEBAR_KEY = "kvk-takvim-firma-listesi";

/** Geri alınabilen bir işlem: hücrelerin önceki ve sonraki hali */
type Step = { id: number; label: string; before: KvkCell[]; after: KvkCell[] };
const HISTORY_LIMIT = 50;

const lower = (text: string) => text.trim().toLocaleLowerCase("tr-TR");

/** Yeni yazılan hücre; yazısı boşsa hücre silinir */
const fresh = (
  expertId: number,
  date: string,
  row: number,
  text: string,
): KvkCell => ({
  expertId,
  date,
  row,
  text,
  status: "PLANNED",
  note: null,
});
const sameCell = (a: KvkCell, b: KvkCell) =>
  a.text === b.text && a.status === b.status && a.note === b.note;

/** Günlere boş satırlardan başlayarak ekler; o günde zaten olan eklenmez */
function fillDays(
  expertId: number,
  existing: KvkCell[],
  items: {
    date: string;
    text: string;
    status?: KvkCell["status"];
    note?: string | null;
    /** Excel'deki yazımı; takvimde o yazımla duruyorsa da eklenmez */
    original?: string;
  }[],
) {
  const rows = new Map<string, Set<number>>();
  const names = new Set<string>();
  const nameOf = (item: { date: string; text: string }) =>
    `${item.date}|${lower(item.text)}`;
  for (const cell of existing) {
    rows.set(cell.date, (rows.get(cell.date) ?? new Set()).add(cell.row));
    names.add(nameOf(cell));
  }
  const added: KvkCell[] = [];
  /** Eklenenlerin items içindeki sırası */
  const taken: number[] = [];
  items.forEach((item, index) => {
    const used = rows.get(item.date) ?? new Set<number>();
    let row = 0;
    while (used.has(row)) row += 1;
    if (
      names.has(nameOf(item)) ||
      (item.original &&
        names.has(nameOf({ date: item.date, text: item.original }))) ||
      row >= MAX_ROWS
    )
      return;
    rows.set(item.date, used.add(row));
    names.add(nameOf(item));
    taken.push(index);
    added.push({
      ...fresh(expertId, item.date, row, item.text),
      status: item.status ?? "PLANNED",
      note: item.note ?? null,
    });
  });
  return { added, taken };
}

const keyOf = (date: string, row: number) => `${date}|${row}`;

function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + delta, 1))
    .toISOString()
    .slice(0, 7);
}

/** Ayın haftaları, Pazartesi–Cuma. Ay ortada başlasa da hafta tam görünür */
function monthWeeks(month: string): string[][] {
  const [year, index] = month.split("-").map(Number);
  const first = Date.UTC(year, index - 1, 1);
  const last = Date.UTC(year, index, 0);
  const monday = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY;
  const weeks: string[][] = [];
  for (let start = monday; start <= last; start += 7 * DAY) {
    const week = Array.from({ length: 5 }, (_, day) =>
      new Date(start + day * DAY).toISOString().slice(0, 10),
    );
    // Ayın 1'i hafta sonuysa ilk hafta tamamen geçen aydadır
    if (week.some((date) => date.startsWith(month))) weeks.push(week);
  }
  return weeks;
}

/** Aynı haftanın aynı günü: 2. salı → hedef ayın 2. salısı (yoksa null) */
function sameWeekday(date: string, month: string): string | null {
  const source = new Date(`${date}T00:00:00Z`);
  const nth = Math.floor((source.getUTCDate() - 1) / 7);
  const first = new Date(`${month}-01T00:00:00Z`);
  const offset = (source.getUTCDay() - first.getUTCDay() + 7) % 7;
  const target = new Date(first.getTime() + (offset + nth * 7) * DAY)
    .toISOString()
    .slice(0, 10);
  return target.startsWith(month) ? target : null;
}

const monthTitle = (month: string) =>
  format(`${month}-01`, { month: "long", year: "numeric" });

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("tr-TR", {
    ...options,
    timeZone: "UTC",
  });

const dayShort = (date: string) =>
  format(date, { day: "numeric", month: "long" });

const dayTitle = (date: string) =>
  `${format(date, { day: "numeric", month: "long", year: "numeric" })} ${format(date, { weekday: "long" })}`;

/**
 * Akkaş KVK → Takvim. Uzmanın kendi programı, Excel'deki düzeniyle:
 * beş gün yan yana, tarih satırının altında hücreler. Hücreye tıklanıp yazılır
 * (Kokpit'teki bütün firmalar aranır, listede olmayan da yazılabilir), dolu hücre başka
 * hücreye sürüklenir, Excel'den kopyalanan hücreler olduğu gibi yapıştırılır.
 * Sağdaki "Firma listem"den firma güne sürüklenir (telefonda dokun, güne dokun).
 */
export function KvkCalendarScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { toasts, showToast, dismissToast } = useToasts();

  const monthParam = params.get("ay") ?? "";
  const thisMonth = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
  })
    .format(new Date())
    .slice(0, 7);
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(monthParam)
    ? monthParam
    : thisMonth;

  /** Yetkili kişinin seçtiği uzman */
  const uzman = Number(params.get("uzman")) || null;
  /** Ekrandaki bilginin hangi ay ve uzmana ait olduğu */
  const view = `${month}|${uzman ?? ""}`;
  const [data, setData] = useState<(KvkCalendar & { view: string }) | null>(
    null,
  );
  const [sending, setSending] = useState<"ask" | "busy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  /** Listeden seçilen firma: dokunulan güne yazılır */
  const [selected, setSelected] = useState<KvkCalendarFirm | null>(null);
  // Sayfa yenilenince boşalır
  const [past, setPast] = useState<Step[]>([]);
  const [future, setFuture] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const nextStep = useRef(0);
  /** Süren kayıt ve başlayan kayıt sayısı: takvim kayıt bitmeden okunmaz */
  const pendingSave = useRef<Promise<unknown>>(Promise.resolve());
  const saveCount = useRef(0);
  /** Kopyalanan ay: başka aya geçince "Yapıştır" ile oraya eklenir */
  const [clip, setClip] = useState<{
    expertId: number;
    month: string;
    cells: KvkCell[];
  } | null>(null);
  /** Kopyalanan ya da taşınacak gün; başka aya geçince de durur */
  const [dayClip, setDayClip] = useState<{
    expertId: number;
    date: string;
    cells: KvkCell[];
    move: boolean;
  } | null>(null);
  /** Tıklanan dolu hücre: gidildi, not, gün */
  const [opened, setOpened] = useState<KvkCell | null>(null);
  const [importing, setImporting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [listOpen, setListOpen] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_KEY) !== "kapali";
    } catch {
      return true;
    }
  });
  const toggleList = (open: boolean) => {
    setListOpen(open);
    try {
      window.localStorage.setItem(SIDEBAR_KEY, open ? "acik" : "kapali");
    } catch {
      // Hatırlanmazsa liste açık gelir
    }
  };

  useEffect(() => {
    let cancelled = false;
    let started = 0;
    pendingSave.current
      .then(() => {
        started = saveCount.current;
        return fetchKvkCalendar(month, uzman);
      })
      .then((calendar) => {
        if (cancelled) return;
        // Okurken yeni kayıt başladıysa gelen bilgi eskidir
        if (started !== saveCount.current) {
          setVersion((value) => value + 1);
          return;
        }
        setData({ ...calendar, view: `${month}|${uzman ?? ""}` });
        if (calendar.userId !== calendar.me && calendar.plan)
          void markKvkPlanSeen(calendar.userId, month)
            .then(() =>
              window.dispatchEvent(new Event(KVK_PLANS_CHANGED_EVENT)),
            )
            .catch(() => undefined);
        setError(null);
      })
      .catch((reason) => !cancelled && setError(errorText(reason)));
    return () => {
      cancelled = true;
    };
  }, [month, uzman, version]);

  const stale = data?.view !== view;
  /** Takvimi açık olan kişi: yazılan her şey ona yazılır */
  const owner = data?.userId ?? 0;
  const isOwn = owner === data?.me;
  /** Açık olan plan artık görüldü */
  const newPlans = (data?.newPlans ?? []).filter(
    (plan) => plan.expertId !== owner || plan.month !== data?.month,
  );
  const nameOf = (id: number) =>
    data?.experts?.find((expert) => expert.id === id)?.name ?? "";

  const go = (ay: string) => {
    const query = new URLSearchParams(params);
    query.set("ay", ay);
    setEditing(null);
    router.replace(`${pathname}?${query}`, { scroll: false });
  };

  const chooseExpert = (id: number, ay = month) => {
    const query = new URLSearchParams(params);
    query.set("uzman", String(id));
    query.set("ay", ay);
    setEditing(null);
    setSelected(null);
    router.replace(`${pathname}?${query}`, { scroll: false });
  };

  const cellAt = useMemo(
    () =>
      new Map(data?.cells.map((cell) => [keyOf(cell.date, cell.row), cell])),
    [data],
  );
  /** Listedeki firmanın bu ay kaç güne yazıldığı (ada göre) */
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const cell of data?.cells ?? []) {
      if (!cell.date.startsWith(month) || cell.status === "MISSED") continue;
      const name = lower(cell.text);
      result.set(name, (result.get(name) ?? 0) + 1);
    }
    return result;
  }, [data, month]);
  const weeks = useMemo(() => monthWeeks(month), [month]);

  /** Ekran hemen güncellenir; kaydedilemezse sunucudaki hali yeniden okunur */
  const send = async (cells: KvkCell[], before: KvkCell[]) => {
    setData((current) => {
      if (!current) return current;
      const shown = cells.filter((cell) => cell.expertId === current.userId);
      const touched = new Set(shown.map((cell) => keyOf(cell.date, cell.row)));
      return {
        ...current,
        cells: [
          ...current.cells.filter(
            (cell) => !touched.has(keyOf(cell.date, cell.row)),
          ),
          ...shown.filter((cell) => cell.text),
        ],
      };
    });
    try {
      saveCount.current += 1;
      // Kayıtlar sırayla gider: geri al, önceki kaydı geçemez
      const saving = pendingSave.current.then(() =>
        saveKvkCells(
          cells.map((cell, index) => ({ ...cell, was: before[index].text })),
        ),
      );
      pendingSave.current = saving.catch(() => undefined);
      await saving;
      // Gönderilmiş planda günlere yazılan değişti (gidildi işareti ve not sayılmaz)
      const touched = cells.some(
        (cell, index) =>
          cell.expertId === data?.me &&
          cell.date.startsWith(month) &&
          before[index].text !== cell.text,
      );
      if (touched)
        setData(
          (current) =>
            (current?.plan &&
              current.userId === current.me && {
                ...current,
                plan: { ...current.plan, changed: true },
              }) ||
            current,
        );
      return true;
    } catch (reason) {
      showToast({
        kind: "error",
        title: "Kaydedilemedi",
        description: errorText(reason),
      });
      setVersion((value) => value + 1);
      return false;
    }
  };

  /** toast: bildirimde "Geri al" ile gösterilir; hepsi geçmişe yazılır */
  const save = async (
    changes: KvkCell[],
    label: string,
    toast = true,
    /** Açık olmayan aydaki ya da uzmandaki hücrelerin şimdiki hali */
    known: KvkCell[] = [],
  ) => {
    const whole = (cell: KvkCell) =>
      `${cell.expertId}|${keyOf(cell.date, cell.row)}`;
    const now = new Map(
      [...known, ...(data?.cells ?? [])].map((cell) => [whole(cell), cell]),
    );
    const before = (cell: KvkCell) =>
      now.get(whole(cell)) ?? fresh(cell.expertId, cell.date, cell.row, "");
    const changed = changes.filter((cell) => !sameCell(cell, before(cell)));
    if (changed.length === 0) return;
    const step: Step = {
      id: ++nextStep.current,
      label,
      after: changed,
      before: changed.map(before),
    };
    if (!(await send(step.after, step.before))) return;
    setPast((steps) => [...steps, step].slice(-HISTORY_LIMIT));
    setFuture([]);
    if (toast)
      showToast({
        kind: "success",
        title: label,
        actionLabel: "Geri al",
        onAction: () => void revert(step),
      });
  };

  /** İşlem başka ayda ya da uzmandaysa orası açılır, sonuç görünsün */
  const showMonthOf = (cells: KvkCell[]) => {
    if (
      cells.some(
        (cell) => cell.expertId === owner && weeks.flat().includes(cell.date),
      )
    )
      return;
    const [first] = cells;
    if (first.expertId === owner) go(first.date.slice(0, 7));
    else chooseExpert(first.expertId, first.date.slice(0, 7));
  };
  const revert = async (step: Step) => {
    if (!(await send(step.before, step.after))) return;
    setPast((steps) => steps.filter((item) => item.id !== step.id));
    setFuture((steps) => [
      ...steps.filter((item) => item.id !== step.id),
      step,
    ]);
  };
  const lastDone = past.at(-1);
  const lastUndone = future.at(-1);
  const undo = async () => {
    if (!lastDone || busy) return;
    setBusy(true);
    setEditing(null);
    showMonthOf(lastDone.before);
    await revert(lastDone);
    setBusy(false);
  };
  const redo = async () => {
    if (!lastUndone || busy) return;
    setBusy(true);
    setEditing(null);
    showMonthOf(lastUndone.after);
    if (await send(lastUndone.after, lastUndone.before)) {
      setFuture((steps) => steps.filter((item) => item.id !== lastUndone.id));
      setPast((steps) => [...steps, lastUndone]);
    }
    setBusy(false);
  };

  // Esc: kopyalanan / taşınacak günden vazgeç
  useEffect(() => {
    if (!dayClip) return;
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !(event.target as HTMLElement | null)?.matches?.("input, textarea")
      )
        setDayClip(null);
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [dayClip]);

  // Ctrl+Z geri al · Ctrl+Y / Ctrl+Shift+Z ileri al (yazı yazılırken değil)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const pressed = event.key.toLocaleLowerCase("en-US");
      const back = pressed === "z" && !event.shiftKey;
      const forward = pressed === "y" || (pressed === "z" && event.shiftKey);
      if (!back && !forward) return;
      if (
        (event.target as HTMLElement | null)?.matches?.("input, textarea") ||
        document.querySelector("dialog[open]")
      )
        return;
      event.preventDefault();
      if (event.repeat) return;
      void (back ? undo() : redo());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const write = (date: string, row: number, text: string) => {
    if (text)
      void save([fresh(owner, date, row, text)], `${text} yazıldı`, false);
  };

  /** Listeden gelen firma: hücre doluysa o günün ilk boş satırına yazılır */
  const place = (label: string, date: string, row: number) => {
    const day = format(date, { day: "numeric", month: "long" });
    const used = new Set(
      data?.cells.filter((cell) => cell.date === date).map((cell) => cell.row),
    );
    const same = data?.cells.some(
      (cell) => cell.date === date && lower(cell.text) === lower(label),
    );
    const free = used.has(row)
      ? Array.from({ length: MAX_ROWS }, (_, index) => index).find(
          (index) => !used.has(index),
        )
      : row;
    if (same || free === undefined) {
      showToast({
        kind: "error",
        title: same ? `${label} ${day} gününde zaten var.` : `${day} dolu.`,
      });
      return;
    }
    void save([fresh(owner, date, free, label)], `${label} eklendi: ${day}`);
  };

  const setListed = async (firm: KvkCalendarFirm, listed: boolean) => {
    try {
      if (listed)
        await addKvkFirmsToList(owner, [
          { id: firm.id, shortName: firm.shortName ?? null },
        ]);
      else await removeKvkFirmFromList(owner, firm.id);
      setData(
        (current) =>
          current && {
            ...current,
            firms: listed
              ? [
                  ...current.firms.filter((item) => item.id !== firm.id),
                  firm,
                ].sort((a, b) =>
                  a.label.localeCompare(b.label, "tr", { numeric: true }),
                )
              : current.firms.filter((item) => item.id !== firm.id),
          },
      );
      if (!listed && selected?.id === firm.id) setSelected(null);
      return true;
    } catch (reason) {
      showToast({
        kind: "error",
        title: listed ? "Firma eklenemedi" : "Firma çıkarılamadı",
        description: errorText(reason),
      });
      return false;
    }
  };
  const changeList = async (firm: KvkCalendarFirm, listed: boolean) => {
    if (await setListed(firm, listed))
      showToast({
        kind: "success",
        title: `${firm.label} ${listed ? "listeye eklendi" : "listeden çıkarıldı"}.`,
        actionLabel: "Geri al",
        onAction: () => void setListed(firm, !listed),
      });
  };

  /** Ad yalnız bu takvimde değişir; yazılmış günler de yeni adı alır */
  const rename = async (firm: KvkCalendarFirm, shortName: string | null) => {
    try {
      const { firm: renamed } = await renameKvkListedFirm(
        owner,
        firm.id,
        shortName,
      );
      // Eski ada dönen adımlar takvimi karıştırır
      setPast([]);
      setFuture([]);
      setClip(null);
      setDayClip(null);
      setVersion((value) => value + 1);
      showToast({
        kind: "success",
        title: `${firm.label} takviminizde ${renamed.label} oldu.`,
      });
      return true;
    } catch (reason) {
      showToast({
        kind: "error",
        title: "Ad değiştirilemedi",
        description: errorText(reason),
      });
      return false;
    }
  };

  /** Dolu hücreye bırakılınca iki hücre yer değiştirir */
  const move = (from: string, to: string) => {
    if (from === to) return;
    const source = cellAt.get(from);
    if (!source) return;
    const place = (key: string, cell?: KvkCell): KvkCell => {
      const [date, row] = key.split("|");
      return { ...(cell ?? fresh(owner, date, 0, "")), date, row: Number(row) };
    };
    void save(
      [place(from, cellAt.get(to)), place(to, source)],
      `${source.text} taşındı: ${dayShort(to.split("|")[0])}`,
    );
  };

  /** Excel'den birden çok hücre: sağa doğru günlere, aşağı doğru satırlara */
  const paste = (
    event: ClipboardEvent,
    week: string[],
    column: number,
    row: number,
  ) => {
    const raw = event.clipboardData.getData("text/plain").replace(/\r/g, "");
    const lines = raw.replace(/\n$/, "").split("\n");
    if (lines.length === 1 && !lines[0].includes("\t")) return;
    event.preventDefault();
    setEditing(null);
    const cells = lines.flatMap((line, down) =>
      line.split("\t").flatMap((value, right) => {
        const text = value.trim().replace(/\s+/g, " ").slice(0, 120);
        const date = week[column + right];
        // Boş hücre, takvimde yazılı olanı silmez
        // Aynı firma zaten yazılıysa gidildi bilgisi ve notu kalır
        return text &&
          date &&
          row + down < MAX_ROWS &&
          cellAt.get(keyOf(date, row + down))?.text !== text
          ? [fresh(owner, date, row + down, text)]
          : [];
      }),
    );
    void save(cells, `${cells.length} hücre yapıştırıldı`);
  };

  const monthCells = (data?.cells ?? []).filter((cell) =>
    cell.date.startsWith(month),
  );
  /** Ofis, izin gibi gün işleri ziyaret sayılmaz */
  const visits = monthCells.filter(
    (cell) => !DAY_WORK_NAMES.has(lower(cell.text)),
  );

  /** Kopyalanan ayı açık aya ekler; bu ayda yazılı olanlar kalır */
  const pasteMonth = () => {
    if (!clip) return;
    const items = clip.cells.flatMap((cell) => {
      const date = sameWeekday(cell.date, month);
      return date ? [{ date, text: cell.text }] : [];
    });
    const noDay = clip.cells.length - items.length;
    const { added } = fillDays(owner, monthCells, items);
    if (added.length)
      void save(
        added,
        `${monthTitle(clip.month)} planından ${added.length} kayıt kopyalandı${noDay ? `, ${noDay} kayıt atlandı (bu ayda 5. haftası yok)` : ""}`,
      );
    else showToast({ kind: "success", title: "Eklenecek yeni kayıt yoktu." });
    setClip(null);
  };

  const cellsOf = (date: string) =>
    (data?.cells ?? [])
      .filter((cell) => cell.date === date)
      .sort((a, b) => a.row - b.row);

  /** Kopyada kayıtlar "planlandı" gelir; taşımada gidildi bilgisi ve notu korunur */
  const pasteDay = (date: string) => {
    if (!dayClip) return;
    const { cells, move: moving, expertId: from } = dayClip;
    const target = `${from !== owner ? `${nameOf(owner)}, ` : ""}${dayShort(date)}`;
    const { added, taken } = fillDays(
      owner,
      cellsOf(date),
      cells.map((cell) =>
        moving ? { ...cell, date } : { date, text: cell.text },
      ),
    );
    if (added.length) {
      // Yapıştırınca biter; hepsi zaten varsa başka gün seçilebilsin diye durur
      setDayClip(null);
      const sources = taken.map((index) => cells[index]);
      void save(
        moving
          ? [
              ...sources.map((cell) => fresh(from, cell.date, cell.row, "")),
              ...added,
            ]
          : added,
        `${added.length} kayıt ${target} gününe ${moving ? "taşındı" : "kopyalandı"}`,
        true,
        sources,
      );
    } else
      showToast({
        kind: "error",
        title: `Seçilenler ${target} gününde zaten var.`,
      });
  };

  /** Penceredeki değişiklik; gün değiştiyse o günün boş satırına geçer */
  const saveOpened = (cell: KvkCell, next: KvkCell) => {
    setOpened(null);
    if (next.date === cell.date) {
      void save([next], `${next.text} güncellendi: ${dayShort(cell.date)}`);
      return;
    }
    const { added } = fillDays(owner, cellsOf(next.date), [next]);
    if (!added.length) {
      showToast({
        kind: "error",
        title: `${next.text} ${dayShort(next.date)} gününde zaten var.`,
      });
      return;
    }
    void save(
      [fresh(owner, cell.date, cell.row, ""), ...added],
      `${next.text} taşındı: ${dayShort(next.date)}`,
    );
  };

  const download = async (type: "xlsx" | "pdf") => {
    setDownloading(true);
    try {
      await downloadKvkCalendar(type, month, data?.userId ?? null);
    } catch (reason) {
      showToast({
        kind: "error",
        title: "İndirilemedi",
        description: errorText(reason),
      });
    }
    setDownloading(false);
  };

  const submitPlan = async () => {
    setSending("busy");
    try {
      await pendingSave.current;
      const { plan } = await submitKvkPlan(month);
      setData((current) => current && { ...current, plan });
      showToast({
        kind: "success",
        title: `${monthTitle(month)} planı gönderildi.`,
        description: data?.viewers.length
          ? `Gönderilen: ${data.viewers.join(", ")}`
          : "Takvimleri görme izni kimsede olmadığı için şu an kimse göremez.",
      });
    } catch (reason) {
      showToast({
        kind: "error",
        title: "Plan gönderilemedi",
        description: errorText(reason),
      });
    }
    setSending(null);
  };

  if (data?.experts && isOwn)
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-2 py-16 text-center text-sm text-muted-foreground">
        <p className="text-base font-medium text-foreground">
          Takvim kullanan uzman yok
        </p>
        <p>
          Yetkilendirme&apos;den uzmanlara &quot;Kendi KVK takvimini
          kullan&quot; izni verin.
        </p>
        <p>
          &quot;Bütün KVK takvimlerini gör ve düzenle&quot; izni de olan kişi ve
          Admin yönetici sayılır, uzman listesinde çıkmaz.
        </p>
      </div>
    );

  if (!data) {
    return (
      <p className="py-16 text-center text-sm text-muted-foreground">
        {error ?? "Yükleniyor…"}
      </p>
    );
  }

  return (
    <div className={cn(ISG_CALENDAR_ZOOM_CLASS, "flex flex-col gap-2")}>
      <Toaster toasts={toasts} onDismiss={dismissToast} />
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight">Takvim</h1>
          {data.experts && (
            <KvkExpertPicker
              experts={data.experts}
              expertId={
                data.experts.some((expert) => expert.id === uzman)
                  ? uzman!
                  : data.userId
              }
              monthTitle={monthTitle(data.month)}
              onChange={(id) => chooseExpert(id)}
            />
          )}
          <div
            role="group"
            aria-label="Geri ve ileri alma"
            className="flex items-center gap-1"
          >
            <Button
              variant="outline"
              size="icon"
              aria-label="Geri al"
              title={
                lastDone
                  ? `Geri al: ${lastDone.label} (Ctrl+Z)`
                  : "Geri alınacak işlem yok"
              }
              disabled={!lastDone || busy}
              onClick={() => void undo()}
            >
              <Undo2 aria-hidden />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="İleri al"
              title={
                lastUndone
                  ? `İleri al: ${lastUndone.label} (Ctrl+Y)`
                  : "İleri alınacak işlem yok"
              }
              disabled={!lastUndone || busy}
              onClick={() => void redo()}
            >
              <Redo2 aria-hidden />
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!listOpen && (
            <Button variant="outline" onClick={() => toggleList(true)}>
              <Building2 aria-hidden />
              Firma listesi
            </Button>
          )}
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label="Önceki ay"
              onClick={() => go(shiftMonth(month, -1))}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <span className="min-w-32 text-center text-sm font-medium">
              {monthTitle(month)}
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label="Sonraki ay"
              onClick={() => go(shiftMonth(month, 1))}
            >
              <ChevronRight aria-hidden />
            </Button>
            {month !== thisMonth && (
              <Button variant="ghost" size="sm" onClick={() => go(thisMonth)}>
                Bu ay
              </Button>
            )}
          </div>
          {clip && (clip.month !== month || clip.expertId !== owner) ? (
            <Button
              disabled={stale}
              onClick={pasteMonth}
              title={`${monthTitle(clip.month)} planını bu aya yapıştır`}
            >
              <ClipboardPaste aria-hidden />
              Yapıştır
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={stale || monthCells.length === 0}
              onClick={() => {
                setClip({ expertId: owner, month, cells: monthCells });
                showToast({
                  kind: "success",
                  title: `${monthTitle(month)} kopyalandı.`,
                  description: "İstediğiniz aya geçip Yapıştır'a basın.",
                });
              }}
              title={
                monthCells.length === 0
                  ? "Bu ay boş; kopyalamak için dolu bir ay açın"
                  : "Açık olan ayı kopyala"
              }
            >
              <Copy aria-hidden />
              Ay kopyala
            </Button>
          )}
          <Button
            variant="outline"
            title="Excel'de hazırlanmış programı takvime aktar"
            onClick={() => setImporting(true)}
          >
            <FileUp aria-hidden />
            Excel&apos;den yükle
          </Button>
          <Button
            variant="outline"
            title="Açık ayı Excel olarak indir"
            disabled={downloading}
            onClick={() => void download("xlsx")}
          >
            <FileSpreadsheet aria-hidden />
            Excel
          </Button>
          <Button
            variant="outline"
            title="Açık ayı PDF olarak indir"
            disabled={downloading}
            onClick={() => void download("pdf")}
          >
            <FileDown aria-hidden />
            PDF
          </Button>
        </div>
      </header>

      {newPlans.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-500/40 bg-teal-50 px-4 py-2 text-sm dark:bg-teal-950">
          <span className="font-semibold">Yeni gelen planlar:</span>
          {newPlans.map((plan) => (
            <Button
              key={`${plan.expertId}|${plan.month}`}
              variant="outline"
              size="sm"
              onClick={() => chooseExpert(plan.expertId, plan.month)}
            >
              {plan.name} · {monthTitle(plan.month)}
            </Button>
          ))}
        </div>
      )}

      {/* Bu ayın planı gönderildi mi */}
      {!stale && (monthCells.length > 0 || data.plan || !isOwn) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-2 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <span
              className={cn(
                "size-2.5 shrink-0 rounded-full",
                planState(data.plan).dot,
              )}
              aria-hidden
            />
            {monthTitle(month)} planı{" "}
            {data.plan
              ? `${planDay(data.plan.submittedAt)} günü gönderildi${data.plan.changed ? ", sonra değiştirildi" : ""}.`
              : "gönderilmedi."}
          </span>
          <span className="text-muted-foreground tabular-nums">
            {visits.length} ziyaret ·{" "}
            {visits.filter((cell) => cell.status === "DONE").length} gidildi ·{" "}
            {visits.filter((cell) => cell.status === "MISSED").length} gidilmedi
          </span>
          {!isOwn && (
            <span className="text-muted-foreground">
              {nameOf(owner)} adına düzenliyorsunuz.
            </span>
          )}
          {isOwn && (!data.plan || data.plan.changed) && (
            <Button
              className="ml-auto"
              disabled={visits.length === 0 || sending !== null}
              onClick={() => setSending("ask")}
            >
              <Send aria-hidden />
              {data.plan ? "Güncel planı gönder" : "Planı gönder"}
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={sending === "ask"}
        title={`${monthTitle(month)} planı gönderilsin mi?`}
        description={
          data.viewers.length
            ? `${visits.length} ziyaret. Gidecek kişiler: ${data.viewers.join(", ")}. Gönderdikten sonra da değiştirebilirsiniz.`
            : `${visits.length} ziyaret. Şu an takvimleri görme izni kimsede yok, planı kimse göremez. Yetkilendirme'den "Bütün KVK takvimlerini gör ve düzenle" izni verilmeli.`
        }
        confirmLabel="Gönder"
        onConfirm={() => void submitPlan()}
        onCancel={() => setSending(null)}
      />

      {error && (
        <p role="alert" className="px-1 text-sm text-destructive">
          {error}
        </p>
      )}

      {opened && (
        <KvkCellPanel
          cell={opened}
          title={dayTitle(opened.date)}
          days={weeks.flat().map((date) => ({ date, label: dayTitle(date) }))}
          onClose={() => setOpened(null)}
          onSave={(next) => saveOpened(opened, next)}
          onDelete={() => {
            setOpened(null);
            void save(
              [fresh(owner, opened.date, opened.row, "")],
              `${opened.text} takvimden çıkarıldı: ${dayShort(opened.date)}`,
            );
          }}
        />
      )}
      {importing && (
        <KvkExcelPanel
          onClose={() => setImporting(false)}
          read={(file) => readKvkExcel(owner, file)}
          listed={data.firms}
          countNew={(items, cells) =>
            fillDays(owner, cells, items).added.length
          }
          onConfirm={async (items, firms, cells) => {
            const { added } = fillDays(owner, cells, items);
            if (firms.length) {
              await addKvkFirmsToList(owner, firms);
              setVersion((value) => value + 1);
            }
            setImporting(false);
            if (!added.length) {
              showToast({
                kind: "success",
                title: "Eklenecek yeni kayıt yoktu.",
              });
              return;
            }
            showMonthOf(added);
            void save(
              added,
              `Excel'den ${added.length} kayıt eklendi`,
              true,
              cells,
            );
          }}
        />
      )}

      {dayClip && (
        <div className="sticky top-2 z-20 flex items-center justify-between gap-2 rounded-xl border border-teal-500/40 bg-teal-50 px-3 py-2 text-sm shadow-sm dark:bg-teal-950">
          <span className="min-w-0">
            <b>{dayClip.move ? "Taşınacak" : "Kopyalandı"}:</b>{" "}
            {data.experts && `${nameOf(dayClip.expertId)}, `}
            {dayTitle(dayClip.date)} (
            {dayClip.cells.map((cell) => cell.text).join(", ")}). Hedef günün
            tarihindeki <b>yapıştır</b> simgesine basın.{" "}
            {data.experts && "Üstten başka uzman da seçebilirsiniz."}
          </span>
          <Button variant="outline" size="sm" onClick={() => setDayClip(null)}>
            <X aria-hidden />
            Vazgeç
          </Button>
        </div>
      )}

      {selected && (
        <div className="sticky top-2 z-20 flex items-center justify-between gap-2 rounded-xl border border-teal-500/40 bg-teal-50 px-3 py-2 text-sm shadow-sm dark:bg-teal-950">
          <span>
            <b>{selected.label}</b> seçildi. Eklemek istediğiniz güne dokunun.
          </span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
            <X aria-hidden />
            Bırak
          </Button>
        </div>
      )}

      <div
        className={cn(
          "grid items-start gap-3 [&>*]:min-w-0",
          listOpen && "lg:grid-cols-[minmax(0,1fr)_270px]",
        )}
      >
        <div
          // Yeni ayın kayıtları gelmeden yazılmasın: dolu hücrenin üstüne yazılabilir
          inert={stale}
          className="order-2 overflow-x-auto rounded-xl border border-slate-400 bg-card lg:order-1 dark:border-slate-600"
        >
          <table
            key={month}
            className="w-full min-w-[800px] table-fixed border-collapse text-[15px] md:text-[14px] md:leading-[20px]"
          >
            {weeks.map((week) => {
              const used = Math.max(
                0,
                ...data.cells
                  .filter((cell) => week.includes(cell.date))
                  .map((cell) => cell.row + 1),
              );
              const rows = Math.min(MAX_ROWS, Math.max(MIN_ROWS, used + 1));
              return (
                <tbody key={week[0]}>
                  <tr>
                    {week.map((date) => (
                      <th
                        key={date}
                        scope="col"
                        className={cn(
                          "relative h-9 truncate border border-slate-400 px-7 md:h-[21px] text-center text-[13.5px] font-semibold text-white dark:border-slate-600",
                          date === data.today ? "bg-teal-700" : "bg-[#0b3b4c]",
                        )}
                      >
                        {dayTitle(date)}
                        <KvkDayMenu
                          cells={cellsOf(date)}
                          source={
                            dayClip?.date === date && dayClip.expertId === owner
                          }
                          onTake={(cells, move) =>
                            setDayClip({ expertId: owner, date, cells, move })
                          }
                          onPaste={dayClip ? () => pasteDay(date) : undefined}
                          onRelease={() => setDayClip(null)}
                        />
                      </th>
                    ))}
                  </tr>
                  {Array.from({ length: rows }, (_, row) => (
                    <tr key={row}>
                      {week.map((date, column) => {
                        const key = keyOf(date, row);
                        const cell = cellAt.get(key);
                        const text = cell?.text ?? "";
                        const dayWork = DAY_WORK_NAMES.has(lower(text));
                        // Ay içinde birden çok yazılan firma (Akkaş İSG'deki gibi)
                        const times =
                          cell &&
                          !dayWork &&
                          cell.status !== "MISSED" &&
                          date.startsWith(month)
                            ? (counts.get(lower(text)) ?? 0)
                            : 0;
                        return (
                          <td
                            key={date}
                            onDragOver={(event) => {
                              const { types } = event.dataTransfer;
                              if (
                                !types.includes(DRAG_TYPE) &&
                                !types.includes(KVK_FIRM_DRAG_TYPE)
                              )
                                return;
                              event.preventDefault();
                              setDropTarget(key);
                            }}
                            onDragLeave={() => setDropTarget(null)}
                            onDrop={(event) => {
                              event.preventDefault();
                              setDropTarget(null);
                              const firm =
                                event.dataTransfer.getData(KVK_FIRM_DRAG_TYPE);
                              if (firm) place(firm, date, row);
                              else
                                move(
                                  event.dataTransfer.getData(DRAG_TYPE),
                                  key,
                                );
                            }}
                            className={cn(
                              "h-10 border border-slate-300 p-0 md:h-[21px] dark:border-slate-600",
                              dropTarget === key &&
                                "bg-teal-50 ring-2 ring-teal-500 ring-inset dark:bg-teal-950",
                            )}
                          >
                            {editing === key ? (
                              <CellInput
                                label={dayTitle(date)}
                                text={text}
                                mine={data.firms}
                                onPaste={(event) =>
                                  paste(event, week, column, row)
                                }
                                onDone={(value, next) => {
                                  setEditing(
                                    next && row + 1 < MAX_ROWS
                                      ? keyOf(date, row + 1)
                                      : null,
                                  );
                                  if (value !== null) write(date, row, value);
                                }}
                              />
                            ) : (
                              <button
                                type="button"
                                draggable={!!text}
                                onDragStart={(event) => {
                                  event.dataTransfer.setData(DRAG_TYPE, key);
                                  event.dataTransfer.effectAllowed = "move";
                                }}
                                aria-label={`${dayTitle(date)}, ${row + 1}. satır${text ? `: ${text}` : ", boş"}`}
                                title={
                                  cell &&
                                  [
                                    text,
                                    cell.status !== "PLANNED" &&
                                      KVK_CELL_STATUS_LABEL[cell.status],
                                    cell.note,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")
                                }
                                onClick={() => {
                                  if (!selected) {
                                    if (cell) setOpened(cell);
                                    else setEditing(key);
                                    return;
                                  }
                                  // Tek ekleme: seçim kapanır, yanlışlıkla başka güne eklenmez
                                  place(selected.label, date, row);
                                  setSelected(null);
                                }}
                                onFocus={(event) => {
                                  // Tab ile gelince de yazılabilsin
                                  if (
                                    !selected &&
                                    !cell &&
                                    event.currentTarget.matches(
                                      ":focus-visible",
                                    )
                                  )
                                    setEditing(key);
                                }}
                                className={cn(
                                  "flex h-10 w-full items-center gap-1 px-2 text-left hover:bg-slate-50 md:h-[21px] dark:hover:bg-slate-800",
                                  cell ? "cursor-pointer" : "cursor-text",
                                  dayWork &&
                                    "bg-cyan-100 font-semibold text-cyan-900 hover:bg-cyan-200 dark:bg-cyan-950 dark:text-cyan-100",
                                  cell?.status === "DONE" &&
                                    "bg-emerald-100 text-emerald-900 hover:bg-emerald-200 dark:bg-emerald-900 dark:text-emerald-100",
                                  cell?.status === "MISSED" &&
                                    "bg-slate-100 text-slate-500 line-through dark:bg-slate-800 dark:text-slate-400",
                                )}
                              >
                                <span className="truncate">{text}</span>
                                {cell?.note && (
                                  <StickyNote
                                    className="size-3.5 shrink-0 text-amber-600"
                                    aria-label="Notu var"
                                  />
                                )}
                                {times > 1 && (
                                  <span
                                    className="ml-auto shrink-0 rounded bg-slate-100 px-1 text-[12px] leading-4 md:text-[11px] md:leading-[15px] font-semibold text-slate-800 ring-1 ring-black/5 dark:bg-slate-900/80 dark:text-slate-100"
                                    title={`Bu ay ${times} kez yazılmış`}
                                  >
                                    {times} kez
                                  </span>
                                )}
                                {cell?.status === "DONE" && (
                                  <Check
                                    className={cn(
                                      "size-4 shrink-0",
                                      times <= 1 && "ml-auto",
                                    )}
                                    aria-label="Gidildi"
                                  />
                                )}
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 px-3 py-2 text-[13.5px] text-muted-foreground">
            {LEGEND.map(({ label, color }) => (
              <li key={label} className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "size-3.5 rounded-sm ring-1 ring-black/10",
                    color,
                  )}
                  aria-hidden
                />
                {label}
              </li>
            ))}
          </ul>
        </div>
        {listOpen && (
          <KvkFirmList
            title={isOwn ? "Firma listem" : "Firma listesi"}
            firms={data.firms}
            countOf={(firm) => counts.get(lower(firm.label)) ?? 0}
            selectedId={selected?.id ?? null}
            onSelect={setSelected}
            onChange={(firm, listed) => void changeList(firm, listed)}
            onRename={rename}
            onHide={() => toggleList(false)}
          />
        )}
      </div>
    </div>
  );
}

/** Yazılan hücre: Enter kaydedip alt satıra geçer, Esc vazgeçer, dışarı tıklama kaydeder */
function CellInput({
  label,
  text,
  mine,
  onPaste,
  onDone,
}: {
  label: string;
  text: string;
  /** Uzmanın listesi: aramada önce gelir */
  mine: KvkCalendarFirm[];
  onPaste: (event: ClipboardEvent) => void;
  /** null: değişiklik yok · next: alt satıra geç */
  onDone: (value: string | null, next: boolean) => void;
}) {
  const [value, setValue] = useState(text);
  const query = value.trim();
  const wanted = query.length > 1 && query !== text ? query : "";
  const [found, setFound] = useState<{
    query: string;
    firms: KvkCalendarFirm[];
  }>({ query: "", firms: [] });

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchKvkCalendarFirms(wanted)
        .catch(() => [])
        .then((firms) => !cancelled && setFound({ query: wanted, firms }));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wanted]);

  const own = new Set(mine.map((firm) => firm.id));
  const options: SuggestOption[] = [
    ...mine,
    ...(wanted ? found.firms : []).filter((firm) => !own.has(firm.id)),
  ].map((firm) => ({
    id: firm.id,
    label: firm.label,
    hint: firm.name,
    side: firm.district ?? undefined,
    group: own.has(firm.id) ? "Listem" : "Diğer firmalar",
  }));

  // Hücre kapanırken gelen blur ikinci kez kaydetmesin
  const done = useRef(false);
  const finish = (result: string | null, next = false) => {
    if (done.current) return;
    done.current = true;
    onDone(result === null ? null : result.trim().replace(/\s+/g, " "), next);
  };
  return (
    <SuggestInput
      autoFocus
      aria-label={label}
      maxLength={120}
      value={value}
      onValueChange={setValue}
      options={options}
      busy={!!wanted && found.query !== wanted}
      minChars={2}
      limit={8}
      onPick={(option) => finish(option.label, true)}
      onPaste={(event) => {
        onPaste(event);
        if (event.defaultPrevented) done.current = true;
      }}
      onBlur={() => finish(value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(value, true);
        } else if (event.key === "Escape") finish(null);
      }}
      className="h-10 w-full bg-background px-2 text-[15px] md:h-[21px] md:text-[14px] outline-none ring-2 ring-teal-600 ring-inset"
    />
  );
}
