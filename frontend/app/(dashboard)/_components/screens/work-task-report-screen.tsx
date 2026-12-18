"use client";

import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Search,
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

import { Segmented } from "./reports-screen";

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

const VIEWS: { value: View; label: string }[] = [
  { value: "open", label: "Açık" },
  { value: "overdue", label: "Geciken" },
  { value: "todo", label: "Yapılacak" },
  { value: "progress", label: "Devam eden" },
  { value: "review", label: "İncelemede" },
  { value: "done", label: "Tamamlanan" },
  { value: "cancelled", label: "İptal" },
  { value: "all", label: "Tümü" },
];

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
 * Görev Raporları: kişi panosu. Sütun başlıklarında kişiler, altında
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
      showToast({ kind: "success", title: `${task.code} ${personName(target.person)} kişisine aktarıldı.` });
      void load(); // sayaçlar ve sıra
    } catch (err) {
      setBoard(previous);
      showToast({ kind: "error", title: err instanceof Error ? err.message : "Görev aktarılamadı." });
    }
  }

  function canDropOn(column: WorkTaskBoardColumn): boolean {
    return Boolean(dragging && column.canReceive && column.person.id !== dragging.assigneeId);
  }

  return (
    <div className="flex flex-col gap-2">
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {/* 1. satır: başlık, ay seçimi */}
      <header className="flex items-center justify-between gap-x-3">
        <div className="flex min-w-0 flex-col gap-x-3 sm:flex-row sm:items-baseline">
          <h1 className="text-base font-semibold tracking-tight sm:text-lg">Görev Raporları</h1>
          <Link
            href={WORK_TASKS_PATH}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Görevlerim
          </Link>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Önceki ay"
            onClick={() => setMonth((value) => shiftMonth(value, -1))}
            className="size-8"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <span
            className="min-w-24 text-center text-sm font-medium capitalize sm:min-w-28"
            title="Tamamlanan ve iptal edilen işler bu aya göre gösterilir"
          >
            {monthLabel(month)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Sonraki ay"
            onClick={() => setMonth((value) => shiftMonth(value, 1))}
            disabled={month >= thisMonth}
            className="size-8"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          {month !== thisMonth && (
            <Button type="button" variant="ghost" onClick={() => setMonth(thisMonth)} className="h-8 px-2.5">
              Bu ay
            </Button>
          )}
        </div>
      </header>

      {/* 2. satır: ekipler */}
      {teamOptions.length > 2 && (
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Ekip" value={teamKey} options={teamOptions} onChange={setTeamKey} />
        </div>
      )}

      {/* 3. satır: görünüm, arama, özet */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <Segmented label="Görünüm" value={view} options={VIEWS} onChange={setView} />
        <label className="flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring/40 sm:h-8 sm:w-44">
          <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
          <span className="sr-only">Görev ara</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Görev ara…"
            className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle sm:text-xs"
          />
        </label>
        {board && (
          <span className="text-xs text-muted-foreground">
            <b className="font-semibold text-foreground">{board.summary.open}</b> açık ·{" "}
            <b className={cn("font-semibold", board.summary.overdue > 0 ? "text-red-600 dark:text-red-400" : "text-foreground")}>
              {board.summary.overdue}
            </b>{" "}
            geciken · <b className="font-semibold text-foreground">{board.summary.done}</b> tamamlanan ·{" "}
            <b className="font-semibold text-foreground">{board.summary.cancelled}</b> iptal
          </span>
        )}
        {loading && board && <span className="text-xs text-muted-foreground">Yenileniyor…</span>}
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
          <div className="max-h-[calc(100dvh-12rem)] overflow-auto rounded-lg border border-border bg-card [scrollbar-width:thin]">
            <div className="flex w-max min-w-full divide-x divide-border/70">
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
                      "flex w-44 min-w-44 flex-1 flex-col transition-colors",
                      dragging && !droppable && column.person.id !== dragging.assigneeId && "opacity-50",
                      dropTarget === column.person.id && "bg-teal-500/10",
                    )}
                  >
                    {/* Sütun başlığı: kişi ve sayılar (Rapor Takvimi sıklığında) */}
                    <header
                      className="sticky top-0 z-10 flex flex-col border-b border-border bg-secondary px-1 py-0.5"
                      title={`${personName(column.person)}${column.teams.length > 0 ? ` · ${column.teams.join(", ")}` : ""}`}
                    >
                      <span className="truncate text-[11px] leading-tight font-semibold">{personName(column.person)}</span>
                      <span className="flex items-center gap-1 text-[9.5px] leading-tight whitespace-nowrap tabular-nums text-muted-foreground">
                        <span title="Açık">{column.counts.open} açık</span>
                        {column.counts.overdue > 0 && (
                          <span title="Geciken" className="rounded bg-red-600 px-1 py-px font-bold text-white">
                            {column.counts.overdue}
                          </span>
                        )}
                        {column.counts.done > 0 && (
                          <span title="Bu ay tamamlanan" className="text-emerald-700 dark:text-emerald-300">
                            ✓{column.counts.done}
                          </span>
                        )}
                        {column.counts.cancelled > 0 && <span title="Bu ay iptal">✕{column.counts.cancelled}</span>}
                        <span className="ml-auto truncate">{column.teams[0] ?? "Ekipsiz"}</span>
                      </span>
                    </header>

                    <ol className="flex min-h-12 flex-1 flex-col gap-px p-px">
                      {tasks.length === 0 ? (
                        <li className="px-1 py-2 text-center text-[10px] text-muted-foreground/60">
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
          <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            {(
              [
                ["bg-slate-400", "Yapılacak"],
                ["bg-amber-500", "Devam ediyor"],
                ["bg-violet-500", "İncelemede"],
                ["bg-emerald-500", "Tamamlandı"],
              ] as const
            ).map(([edge, label]) => (
              <li key={label} className="inline-flex items-center gap-1">
                <span aria-hidden className={cn("h-2.5 w-1 rounded-sm", edge)} />
                {label}
              </li>
            ))}
            <li className="inline-flex items-center gap-1">
              <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-red-500/20" />
              Gecikti
            </li>
            <li>‼ Acil · Sağdaki sayı: kaç gündür açık · Kartı başka kişinin sütununa sürükleyerek aktarabilirsiniz</li>
          </ul>
        </>
      )}
    </div>
  );
}

const STATUS_EDGE: Record<WorkTaskBoardTask["status"], string> = {
  TODO: "border-l-slate-400",
  IN_PROGRESS: "border-l-amber-500",
  IN_REVIEW: "border-l-violet-500",
  DONE: "border-l-emerald-500",
  CANCELLED: "border-l-slate-300 dark:border-l-slate-600",
};

const STATUS_TEXT: Record<WorkTaskBoardTask["status"], string> = {
  TODO: "Yapılacak",
  IN_PROGRESS: "Devam ediyor",
  IN_REVIEW: "İncelemede",
  DONE: "Tamamlandı",
  CANCELLED: "İptal",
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

/**
 * Panodaki küçük kart (iki ince satır). Durum sol kenardaki renkten,
 * gecikme kırmızı zeminden anlaşılır; ayrıntılar üzerine gelince görünür.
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

  const tooltip = [
    `${task.code} · ${task.title}`,
    `Durum: ${STATUS_TEXT[task.status]} · Öncelik: ${PRIORITY_TEXT[task.priority]}`,
    task.dueDate ? `Son tarih: ${dueShort(task.dueDate)}${task.isOverdue ? " (gecikti)" : ""}` : "Son tarih yok",
    open ? (age <= 0 ? "Bugün açıldı" : `${age} gündür açık`) : task.closedAt ? `Kapandı: ${shortDate(task.closedAt)}` : null,
    `Atayan: ${personName(task.createdBy)}`,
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
        "flex flex-col border border-l-[3px] border-border px-[3px] leading-[1.2] transition-colors hover:bg-secondary",
        STATUS_EDGE[task.status],
        task.isOverdue ? "bg-red-500/10" : "bg-background",
        task.canMove && "cursor-grab active:cursor-grabbing",
        dragging && "opacity-40",
        !open && "opacity-60",
      )}
    >
      <span
        className={cn(
          "truncate text-[10.5px]",
          task.status === "CANCELLED" && "line-through",
        )}
      >
        {task.priority === "URGENT" && open && "‼ "}
        {task.title}
      </span>
      <span className="flex items-center gap-[3px] text-[9px] whitespace-nowrap text-muted-foreground tabular-nums">
        {task.dueDate ? (
          <span className={cn(task.isOverdue && "font-semibold text-red-700 dark:text-red-300")}>
            {dueShort(task.dueDate)}
          </span>
        ) : (
          <span>—</span>
        )}
        <span className="ml-auto shrink-0">
          {open ? (age <= 0 ? "bugün" : `${age}g`) : task.closedAt ? shortDate(task.closedAt) : ""}
        </span>
      </span>
    </Link>
  );
}
