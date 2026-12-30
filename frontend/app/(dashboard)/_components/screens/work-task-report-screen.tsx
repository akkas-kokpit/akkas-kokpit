"use client";

import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Circle,
  CircleAlert,
  CircleCheck,
  CirclePlay,
  CircleX,
  Eye,
  Flame,
  GripVertical,
  Inbox,
  LayoutGrid,
  ListTodo,
  Search,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { isOpenTask, todayIstanbul } from "@/lib/projects";
import { personName } from "@/lib/requests";
import { cn } from "@/lib/utils";
import {
  fetchWorkTaskBoard,
  updateWorkTask,
  workTaskPath,
  WORK_TASKS_PATH,
  type WorkTaskBoard,
  type WorkTaskBoardColumn,
  type WorkTaskBoardTask,
} from "@/lib/work-tasks";

/* ---------- Ay yardımcıları ---------- */

function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year!, index! - 1 + delta, 1)).toISOString().slice(0, 7);
}

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
}

/** "2026-12-03T…" → gün farkı (İstanbul günü) */
function daysSince(iso: string, today: string): number {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 864e5);
}

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" }).format(
    new Date(iso),
  );
}

/* ---------- Görünüm süzgeci ---------- */

type View = "open" | "overdue" | "todo" | "progress" | "review" | "done" | "cancelled" | "all";

const VIEWS: { value: View; label: string; icon: LucideIcon; tone: string }[] = [
  { value: "open", label: "Açık", icon: ListTodo, tone: "text-sky-600 dark:text-sky-400" },
  { value: "overdue", label: "Geciken", icon: CircleAlert, tone: "text-red-600 dark:text-red-400" },
  { value: "todo", label: "Yapılacak", icon: Circle, tone: "text-slate-500 dark:text-slate-400" },
  { value: "progress", label: "Devam eden", icon: CirclePlay, tone: "text-amber-600 dark:text-amber-400" },
  { value: "review", label: "İncelemede", icon: Eye, tone: "text-violet-600 dark:text-violet-400" },
  { value: "done", label: "Tamamlanan", icon: CircleCheck, tone: "text-emerald-600 dark:text-emerald-400" },
  { value: "cancelled", label: "İptal", icon: CircleX, tone: "text-slate-400" },
  { value: "all", label: "Tümü", icon: LayoutGrid, tone: "text-primary dark:text-foreground" },
]

function inView(task: WorkTaskBoardTask, view: View): boolean {
  switch (view) {
    case "open":
      return isOpenTask(task.status);
    case "overdue":
      return task.isOverdue;
    case "todo":
      return task.status === "TODO";
    case "progress":
      return task.status === "IN_PROGRESS";
    case "review":
      return task.status === "IN_REVIEW";
    case "done":
      return task.status === "DONE";
    case "cancelled":
      return task.status === "CANCELLED";
    case "all":
      return true;
  }
}

/** Sütundaki sıra: geciken önce, sonra son tarih (yoksa sonda), kapananlar en sonda */
function sortTasks(tasks: WorkTaskBoardTask[]): WorkTaskBoardTask[] {
  const rank = (task: WorkTaskBoardTask) => (task.isOverdue ? 0 : isOpenTask(task.status) ? 1 : 2);
  return [...tasks].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") ||
      a.id - b.id,
  );
}

/**
 * Görev Dashboard: kişi panosu. Sütun başlıklarında kişiler, altında
 * kişinin işleri. Açık bir kart başka kişinin sütununa sürüklenince görev o
 * kişiye aktarılır (yalnızca izleyenin görev atayabildiği kişilere).
 * Ekip yöneticisi yalnız kendi ekiplerini, "Bütün görevleri yönet" izni
 * olan herkesi görür. Tamamlanan ve iptal edilenler seçilen aya göredir.
 */
export function WorkTaskReportScreen() {
  const [month, setMonth] = useState(() => todayIstanbul().slice(0, 7));
  const [teamKey, setTeamKey] = useState("all");
  const [view, setView] = useState<View>("open");
  const [query, setQuery] = useState("");
  const [board, setBoard] = useState<WorkTaskBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<WorkTaskBoardTask | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const { toasts, showToast, dismissToast } = useToasts();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setBoard(await fetchWorkTaskBoard({ month, teamId: teamKey === "all" ? undefined : Number(teamKey) }));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rapor yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, [month, teamKey]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const today = board?.today ?? todayIstanbul();
  const thisMonth = todayIstanbul().slice(0, 7);
  const q = query.trim().toLocaleLowerCase("tr-TR");

  const columns = useMemo(
    () =>
      (board?.columns ?? []).map((column) => ({
        column,
        tasks: sortTasks(
          column.tasks.filter(
            (task) =>
              inView(task, view) &&
              (!q || `${task.code} ${task.title}`.toLocaleLowerCase("tr-TR").includes(q)),
          ),
        ),
      })),
    [board, view, q],
  );

  const teamOptions = [
    { value: "all", label: board?.scope === "managed" ? "Ekiplerim" : "Tümü" },
    ...(board?.teams ?? []).map((team) => ({ value: String(team.id), label: team.name })),
  ];

  /** Kartı başka kişiye aktarır (önce ekranda taşır, hata olursa geri alır) */
  async function moveTo(task: WorkTaskBoardTask, target: WorkTaskBoardColumn) {
    if (!board || task.assigneeId === target.person.id) return;
    const previous = board;

    setBoard({
      ...board,
      columns: board.columns.map((column) =>
        column.person.id === task.assigneeId
          ? { ...column, tasks: column.tasks.filter((item) => item.id !== task.id) }
          : column.person.id === target.person.id
            ? { ...column, tasks: [...column.tasks, { ...task, assigneeId: target.person.id }] }
            : column,
      ),
    });

    try {
      await updateWorkTask(task.id, { assigneeId: target.person.id });
      showToast({
        kind: "success",
        title: task.request
          ? `${task.code} ${personName(target.person)} kişisine aktarıldı; talep ${task.request.number} de yönlendirildi.`
          : `${task.code} ${personName(target.person)} kişisine aktarıldı.`,
      });
      void load(); // sayaçlar ve sıra
    } catch (err) {
      setBoard(previous);
      showToast({ kind: "error", title: err instanceof Error ? err.message : "Görev aktarılamadı." });
    }
  }

  /** Ekranda görünenleri (ekip, durum, ay, arama süzgeçleriyle) Excel'e aktarır */
  async function exportExcel() {
    if (!board) return;
    setExporting(true);
    try {
      const team = teamOptions.find((option) => option.value === teamKey)?.label ?? "Tümü";
      const viewLabel = VIEWS.find((option) => option.value === view)?.label ?? "";
      const filterText = [
        monthLabel(month),
        `Ekip: ${team}`,
        `Görünüm: ${viewLabel}`,
        query.trim() ? `Arama: “${query.trim()}”` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const { downloadWorkTaskBoardExcel } = await import("./work-tasks/work-task-board-excel");
      await downloadWorkTaskBoardExcel(columns, `Görev Dashboard - ${monthLabel(month)}`, filterText);
    } catch (err) {
      showToast({ kind: "error", title: err instanceof Error ? err.message : "Excel indirilemedi." });
    } finally {
      setExporting(false);
    }
  }

  function canDropOn(column: WorkTaskBoardColumn): boolean {
    return Boolean(dragging && column.canReceive && column.person.id !== dragging.assigneeId);
  }

  const summary = board?.summary;
  const viewCount = (value: View): number | null => {
    if (!summary) return null;
    switch (value) {
      case "open":
        return summary.open;
      case "overdue":
        return summary.overdue;
      case "todo":
        return summary.todo;
      case "progress":
        return summary.inProgress;
      case "review":
        return summary.inReview;
      case "done":
        return summary.done;
      case "cancelled":
        return summary.cancelled;
      case "all":
        return summary.open + summary.done + summary.cancelled;
    }
  };

  // Masaüstünde ekran %80 ölçekte (7 kişi tek bakışta sığsın); telefonda normal boyut
  return (
    <div className="flex flex-col gap-3 sm:[zoom:0.8]">
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {/* 1. satır: başlık, ay seçimi */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground sm:grid">
            <UsersRound className="size-[18px]" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="text-base leading-tight font-semibold tracking-tight sm:text-lg">Görev Dashboard</h1>
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <span className="hidden sm:inline">Ekiplerin işleri, kişi kişi ·</span>
              <Link href={WORK_TASKS_PATH} className="inline-flex items-center gap-1 hover:text-foreground">
                <ArrowLeft className="size-3.5" aria-hidden />
                Görevlerim
              </Link>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            className="mr-1 h-9 px-3"
            disabled={!board || columns.length === 0 || exporting}
            onClick={() => void exportExcel()}
            title="Ekranda görünen görevleri ve kişi özetini Excel'e aktarır"
          >
            <Download aria-hidden />
            <span className="hidden sm:inline">{exporting ? "Hazırlanıyor…" : "Excel'e aktar"}</span>
          </Button>
          {month !== thisMonth && (
            <Button type="button" variant="ghost" onClick={() => setMonth(thisMonth)} className="h-8 px-2.5">
              Bu ay
            </Button>
          )}
          <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1">
            <button
              type="button"
              aria-label="Önceki ay"
              onClick={() => setMonth((value) => shiftMonth(value, -1))}
              className="grid size-7 place-items-center rounded-lg bg-secondary/60 text-muted-foreground hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <span
              className="inline-flex min-w-28 items-center justify-center gap-1.5 px-1 text-sm font-semibold capitalize"
              title="Tamamlanan ve iptal edilen işler bu aya göre gösterilir"
            >
              <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
              {monthLabel(month)}
            </span>
            <button
              type="button"
              aria-label="Sonraki ay"
              onClick={() => setMonth((value) => shiftMonth(value, 1))}
              disabled={month >= thisMonth}
              className="grid size-7 place-items-center rounded-lg bg-secondary/60 text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </header>

      {/* 2. satır: ekipler */}
      {teamOptions.length > 2 && (
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Ekip">
          <span className="mr-1 inline-flex items-center gap-1 text-[10.5px] font-semibold tracking-wider text-subtle uppercase">
            <UsersRound className="size-3" aria-hidden />
            Ekip
          </span>
          {teamOptions.map((option) => {
            const on = option.value === teamKey;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setTeamKey(option.value)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground/80 hover:border-primary/40",
                )}
              >
                {option.value === "all" ? (
                  <LayoutGrid className={cn("size-3.5", on ? "" : "text-subtle")} aria-hidden />
                ) : (
                  <UsersRound className={cn("size-3.5", on ? "" : "text-subtle")} aria-hidden />
                )}
                {option.label}
              </button>
            );
          })}
        </div>
      )}

      {/* 3. satır: durum kartları (süzgeç) ve arama */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-[repeat(8,minmax(0,1fr))_minmax(10rem,1.2fr)]">
        {VIEWS.map((option) => {
          const on = option.value === view;
          const Icon = option.icon;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => setView(option.value)}
              className={cn(
                "flex items-center gap-1.5 rounded-xl border bg-card px-2 py-1.5 text-left transition-colors",
                on ? "border-primary bg-secondary/50 ring-1 ring-primary" : "border-border hover:border-primary/40",
              )}
            >
              <span className={cn("grid size-6 shrink-0 place-items-center rounded-lg", on ? "bg-card" : "bg-secondary/60")}>
                <Icon className={cn("size-4", option.tone)} aria-hidden />
              </span>
              <span className="min-w-0">
                <span
                  className={cn(
                    "block text-[15px] leading-none font-bold tabular-nums",
                    option.value === "overdue" && (viewCount(option.value) ?? 0) > 0 && "text-red-600 dark:text-red-400",
                  )}
                >
                  {viewCount(option.value) ?? "–"}
                </span>
                <span className="mt-0.5 block truncate text-[10.5px] text-muted-foreground">{option.label}</span>
              </span>
            </button>
          );
        })}
        <label className="col-span-2 flex h-10 min-w-0 items-center gap-2 rounded-xl border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-ring/40 sm:col-span-4 xl:col-span-1 xl:h-auto">
          <Search className="size-4 shrink-0 text-subtle" aria-hidden />
          <span className="sr-only">Görev ara</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Görev ara…"
            className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle sm:text-sm"
          />
          {loading && board && <span className="shrink-0 text-[10px] text-muted-foreground">Yenileniyor…</span>}
        </label>
      </div>

      {error && (
        <p className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
          {error}
        </p>
      )}

      {!board ? (
        <p className="py-10 text-sm text-muted-foreground">{loading ? "Yükleniyor…" : ""}</p>
      ) : columns.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Bu ekipte kimse yok.
        </p>
      ) : (
        <>
          <div className="max-h-[calc(100dvh-15rem)] overflow-auto [scrollbar-width:thin] sm:max-h-[calc((100dvh-14rem)/0.8)]">
            <div className="flex w-max min-w-full items-start gap-2">
              {columns.map(({ column, tasks }) => {
                const droppable = canDropOn(column);
                return (
                  <section
                    key={column.person.id}
                    aria-label={personName(column.person)}
                    onDragOver={(event: DragEvent<HTMLElement>) => {
                      if (!droppable) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      if (dropTarget !== column.person.id) setDropTarget(column.person.id);
                    }}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDropTarget(null);
                      if (dragging && droppable) void moveTo(dragging, column);
                      setDragging(null);
                    }}
                    className={cn(
                      "flex w-46 min-w-46 flex-1 flex-col self-stretch overflow-hidden rounded-xl border border-border bg-secondary/25 transition-colors",
                      dragging && !droppable && column.person.id !== dragging.assigneeId && "opacity-50",
                      dropTarget === column.person.id && "border-primary bg-primary/5 ring-1 ring-primary",
                    )}
                  >
                    <ColumnHeader column={column} />

                    <ol className="flex min-h-16 flex-1 flex-col gap-1.5 p-1.5">
                      {tasks.length === 0 ? (
                        <li className="px-1 py-3 text-center text-[11px] text-muted-foreground/60">
                          {droppable ? "Buraya bırakın" : "İş yok"}
                        </li>
                      ) : (
                        tasks.map((task) => (
                          <li key={task.id}>
                            <BoardCard
                              task={task}
                              today={today}
                              dragging={dragging?.id === task.id}
                              onDragStart={(event) => {
                                event.dataTransfer.effectAllowed = "move";
                                event.dataTransfer.setData("text/plain", task.code);
                                setDragging(task);
                              }}
                              onDragEnd={() => {
                                setDragging(null);
                                setDropTarget(null);
                              }}
                            />
                          </li>
                        ))
                      )}
                    </ol>
                  </section>
                );
              })}
            </div>
          </div>
          <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-muted-foreground">
            {(Object.keys(STATUS_META) as WorkTaskBoardTask["status"][])
              .filter((status) => status !== "CANCELLED")
              .map((status) => (
                <li key={status} className="inline-flex items-center gap-1">
                  <span aria-hidden className={cn("size-2 rounded-full", STATUS_META[status].dot)} />
                  {STATUS_META[status].label}
                </li>
              ))}
            <li className="inline-flex items-center gap-1">
              <span aria-hidden className="size-2 rounded-full bg-red-500" />
              Gecikti
            </li>
            <li className="inline-flex items-center gap-1">
              <Flame className="size-3 text-red-500" aria-hidden />
              Acil
            </li>
            <li className="inline-flex items-center gap-1">
              <GripVertical className="size-3" aria-hidden />
              Kartı başka kişinin sütununa sürükleyerek aktarabilirsiniz
            </li>
          </ul>
        </>
      )}
    </div>
  );
}

const STATUS_META: Record<
  WorkTaskBoardTask["status"],
  { label: string; edge: string; text: string; dot: string; icon: LucideIcon }
> = {
  TODO: {
    label: "Yapılacak",
    edge: "border-l-slate-400",
    text: "text-slate-500 dark:text-slate-400",
    dot: "bg-slate-400",
    icon: Circle,
  },
  IN_PROGRESS: {
    label: "Devam ediyor",
    edge: "border-l-amber-500",
    text: "text-amber-600 dark:text-amber-400",
    dot: "bg-amber-500",
    icon: CirclePlay,
  },
  IN_REVIEW: {
    label: "İncelemede",
    edge: "border-l-violet-500",
    text: "text-violet-600 dark:text-violet-400",
    dot: "bg-violet-500",
    icon: Eye,
  },
  DONE: {
    label: "Tamamlandı",
    edge: "border-l-emerald-500",
    text: "text-emerald-600 dark:text-emerald-400",
    dot: "bg-emerald-500",
    icon: CircleCheck,
  },
  CANCELLED: {
    label: "İptal",
    edge: "border-l-slate-300 dark:border-l-slate-600",
    text: "text-slate-400",
    dot: "bg-slate-300",
    icon: CircleX,
  },
};

const PRIORITY_TEXT: Record<WorkTaskBoardTask["priority"], string> = {
  LOW: "Düşük",
  NORMAL: "Normal",
  HIGH: "Yüksek",
  URGENT: "Acil",
};

function dueShort(date: string): string {
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toLocaleUpperCase("tr-TR"))
    .join("");
}

/**
 * Sütun başlığı: kişi, ekip, bu ayın tamamlanma oranı, işlerin durumlara
 * göre dağılımı (ince çubuk) ve açık / geciken sayıları.
 */
function ColumnHeader({ column }: { column: WorkTaskBoardColumn }) {
  const name = personName(column.person);
  const { counts } = column;
  const total = counts.open + counts.done;
  const percent = total > 0 ? Math.round((counts.done / total) * 100) : 0;
  const parts = [
    { value: counts.todo, className: STATUS_META.TODO.dot },
    { value: counts.inProgress, className: STATUS_META.IN_PROGRESS.dot },
    { value: counts.inReview, className: STATUS_META.IN_REVIEW.dot },
    { value: counts.done, className: STATUS_META.DONE.dot },
  ].filter((part) => part.value > 0);

  return (
    <header
      className="sticky top-0 z-10 flex flex-col gap-1.5 border-b border-border bg-card px-2.5 py-2"
      title={`${name}${column.teams.length > 0 ? ` · ${column.teams.join(", ")}` : ""}`}
    >
      <div className="flex items-center gap-2">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-bold text-primary dark:text-foreground">
          {initials(name)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs leading-tight font-semibold">{name}</span>
          <span className="block truncate text-[10px] leading-tight text-subtle">{column.teams[0] ?? "Ekipsiz"}</span>
        </span>
        <span title="Bu ay tamamlanan oranı" className="shrink-0 text-[10px] font-semibold text-subtle tabular-nums">
          %{percent}
        </span>
      </div>
      <div className="flex h-[3px] gap-px overflow-hidden rounded-full bg-secondary" aria-hidden>
        {parts.map((part, index) => (
          <span key={index} className={part.className} style={{ flex: part.value }} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1 text-[10px] font-semibold tabular-nums">
        <span className="rounded-full bg-secondary px-1.5 py-px text-foreground/75">{counts.open} açık</span>
        {counts.overdue > 0 && (
          <span className="rounded-full bg-red-500/10 px-1.5 py-px text-red-700 dark:text-red-300">
            {counts.overdue} geciken
          </span>
        )}
        {counts.cancelled > 0 && (
          <span className="rounded-full px-1 py-px font-medium text-subtle">{counts.cancelled} iptal</span>
        )}
      </div>
    </header>
  );
}

/**
 * Panodaki kart: başlık, altında durum (renkli ikonla) ve son tarih.
 * Gecikme kırmızımsı zeminden anlaşılır; ayrıntılar üzerine gelince görünür.
 */
function BoardCard({
  task,
  today,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  task: WorkTaskBoardTask;
  today: string;
  dragging: boolean;
  onDragStart: (event: DragEvent<HTMLAnchorElement>) => void;
  onDragEnd: () => void;
}) {
  const open = isOpenTask(task.status);
  const age = daysSince(task.createdAt, today);
  const meta = STATUS_META[task.status];
  const StatusIcon = meta.icon;

  const tooltip = [
    `${task.code} · ${task.title}`,
    `Durum: ${meta.label} · Öncelik: ${PRIORITY_TEXT[task.priority]}`,
    task.dueDate ? `Son tarih: ${dueShort(task.dueDate)}${task.isOverdue ? " (gecikti)" : ""}` : "Son tarih yok",
    open ? (age <= 0 ? "Bugün açıldı" : `${age} gündür açık`) : task.closedAt ? `Kapandı: ${shortDate(task.closedAt)}` : null,
    `Atayan: ${personName(task.createdBy)}`,
    task.request
      ? `Yazılım talebinden: ${task.request.number}${task.canMove ? " (aktarınca talep de o kişiye yönlendirilir)" : ""}`
      : null,
    task.canMove ? "Başka kişiye aktarmak için sürükleyin" : null,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <Link
      href={workTaskPath(task.id)}
      draggable={task.canMove}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title={tooltip}
      className={cn(
        "flex flex-col gap-1 rounded-lg border border-l-[3px] border-border px-2 py-1.5 shadow-xs transition-colors hover:border-primary/30",
        task.isOverdue ? "border-l-red-500 bg-red-50 dark:bg-red-500/10" : cn(meta.edge, "bg-card"),
        task.canMove && "cursor-grab active:cursor-grabbing",
        dragging && "opacity-40",
        !open && "opacity-65",
      )}
    >
      <span
        className={cn(
          "flex min-w-0 items-center gap-1 text-[11.5px] leading-tight",
          task.status === "CANCELLED" && "line-through",
        )}
      >
        {task.priority === "URGENT" && open && <Flame className="size-3 shrink-0 text-red-500" aria-label="Acil" />}
        {task.request && <Inbox className="size-3 shrink-0 text-subtle" aria-label="Yazılım talebinden" />}
        <span className="truncate">{task.title}</span>
      </span>
      <span className="flex items-center gap-1.5 text-[10px] leading-none whitespace-nowrap tabular-nums">
        <span className={cn("inline-flex items-center gap-1 font-medium", meta.text)}>
          <StatusIcon className="size-3" aria-hidden />
          {meta.label}
        </span>
        {open && task.dueDate ? (
          <span
            className={cn(
              "ml-auto inline-flex items-center gap-1",
              task.isOverdue ? "font-bold text-red-600 dark:text-red-400" : "text-subtle",
            )}
          >
            <CalendarDays className="size-3" aria-hidden />
            {dueShort(task.dueDate)}
          </span>
        ) : !open && task.closedAt ? (
          <span className="ml-auto text-subtle">{shortDate(task.closedAt)}</span>
        ) : null}
      </span>
    </Link>
  );
}
