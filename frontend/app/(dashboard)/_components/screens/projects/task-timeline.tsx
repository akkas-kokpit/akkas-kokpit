"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CalendarX2, CornerDownRight, Crosshair } from "lucide-react";

import { personName } from "@/lib/requests";
import {
  formatDueDate,
  isOpenTask,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  todayIstanbul,
  type TaskListItem,
  type TaskStatus,
} from "@/lib/projects";
import { cn } from "@/lib/utils";

import { Avatar, PriorityIcon } from "./project-ui";

/* ---------- Gün yardımcıları ("YYYY-MM-DD", UTC gün olarak) ---------- */

const DAY_MS = 86_400_000;

function toDay(value: string): number {
  return Date.parse(`${value}T00:00:00.000Z`) / DAY_MS;
}

function fromDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** ISO zaman damgasının İstanbul'daki günü */
function istanbulDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));
}

const monthFormatter = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });
const weekdayFormatter = new Intl.DateTimeFormat("tr-TR", { weekday: "narrow", timeZone: "UTC" });

/* ---------- Görünüm ---------- */

type Zoom = "day" | "week" | "month";

/** Bir günün piksel genişliği */
const DAY_WIDTH: Record<Zoom, number> = { day: 36, week: 16, month: 6 };
const ZOOMS: { value: Zoom; label: string }[] = [
  { value: "day", label: "Gün" },
  { value: "week", label: "Hafta" },
  { value: "month", label: "Ay" },
];

const ROW_HEIGHT = 40;
const LEFT_WIDTH = 300;

const BAR_STYLES: Record<TaskStatus, string> = {
  TODO: "bg-slate-400/80 dark:bg-slate-500/80",
  IN_PROGRESS: "bg-amber-500",
  IN_REVIEW: "bg-violet-500",
  DONE: "bg-emerald-500",
  CANCELLED: "bg-muted-foreground/40",
};

type Row = {
  task: TaskListItem;
  start: number;
  end: number;
  /** Başlangıç girilmemiş: çubuk açıldığı günden başlıyor */
  startFromCreated: boolean;
  /** Alt görev seviyesi (0: üst görev ya da çizelgede üst görevi olmayan) */
  depth: number;
};

/**
 * Zaman çizelgesi (Gantt). Her görev, başlangıç tarihinden (yoksa açıldığı
 * günden) son tarihine kadar bir çubuktur. Son tarihi olmayan görevler
 * çizelgede yer almaz; sayıları altta gösterilir. Çubuğa basınca görev açılır.
 */
export function TaskTimeline({
  projectId,
  tasks,
}: {
  projectId: number;
  tasks: TaskListItem[];
}) {
  const [zoom, setZoom] = useState<Zoom>("week");
  const scrollRef = useRef<HTMLDivElement>(null);
  const today = toDay(todayIstanbul());

  const { rows, undated } = useMemo(() => {
    const dated: Row[] = [];
    const withoutDue: TaskListItem[] = [];

    for (const task of tasks) {
      if (!task.dueDate) {
        withoutDue.push(task);
        continue;
      }
      const end = toDay(task.dueDate);
      const plannedStart = task.startDate ? toDay(task.startDate) : toDay(istanbulDate(task.createdAt));
      dated.push({
        task,
        // Görev son tarihinden sonra açıldıysa çubuk tek gün olur
        start: Math.min(plannedStart, end),
        end,
        startFromCreated: !task.startDate,
        depth: 0,
      });
    }

    const statusOrder = Object.fromEntries(TASK_STATUSES.map((item, index) => [item.value, index]));
    const compare = (a: Row, b: Row) =>
      a.start - b.start || a.end - b.end || statusOrder[a.task.status]! - statusOrder[b.task.status]!;

    // Ağaç sırası: her görevin hemen altında alt görevleri (girintili). Üst görevi
    // çizelgede olmayan (son tarihi yok ya da süzgeçte değil) alt görev en üst seviyede görünür.
    const ids = new Set(dated.map((row) => row.task.id));
    const children = new Map<number, Row[]>();
    const roots: Row[] = [];
    for (const row of dated) {
      const parentId = row.task.parent?.id;
      if (parentId && ids.has(parentId)) {
        children.set(parentId, [...(children.get(parentId) ?? []), row]);
      } else {
        roots.push(row);
      }
    }
    const ordered: Row[] = [];
    const visit = (row: Row, depth: number) => {
      ordered.push({ ...row, depth });
      for (const child of (children.get(row.task.id) ?? []).sort(compare)) visit(child, depth + 1);
    };
    for (const root of roots.sort(compare)) visit(root, 0);

    return { rows: ordered, undated: withoutDue };
  }, [tasks]);

  // Görünen aralık: en erken başlangıçtan en geç son tarihe (bugün dahil), iki yana pay
  const range = useMemo(() => {
    const starts = rows.map((row) => row.start);
    const ends = rows.map((row) => row.end);
    const first = Math.min(today, ...starts) - 7;
    const last = Math.max(today, ...ends) + 14;
    return { first, last, days: last - first + 1 };
  }, [rows, today]);

  const dayWidth = DAY_WIDTH[zoom];
  const chartWidth = range.days * dayWidth;
  const x = (day: number) => (day - range.first) * dayWidth;

  // Ay başlıkları
  const months = useMemo(() => {
    const result: { label: string; start: number; days: number }[] = [];
    for (let day = range.first; day <= range.last; day += 1) {
      const date = fromDay(day);
      const key = date.slice(0, 7);
      const last = result[result.length - 1];
      if (last && fromDay(last.start).slice(0, 7) === key) last.days += 1;
      else result.push({ label: monthFormatter.format(new Date(day * DAY_MS)), start: day, days: 1 });
    }
    return result;
  }, [range]);

  const days = useMemo(
    () => Array.from({ length: range.days }, (_, index) => range.first + index),
    [range],
  );

  function scrollToToday(behavior: ScrollBehavior = "smooth") {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ left: Math.max(0, x(today) - (el.clientWidth - LEFT_WIDTH) / 3), behavior });
  }

  // Açılışta ve yakınlaştırma değişince bugüne kaydır
  useEffect(() => {
    scrollToToday("auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, range.first]);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card px-4 py-16 text-center">
        <CalendarX2 className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-sm text-muted-foreground">
          {tasks.length === 0
            ? "Bu projede henüz iş paketi yok."
            : "Zaman çizelgesinde gösterilecek iş paketi yok. İş paketlerine son tarih (isteğe bağlı başlangıç tarihi) verdiğinizde burada çubuk olarak görünür."}
        </p>
      </div>
    );
  }

  const showWeekdays = zoom === "day";

  return (
    <section aria-label="Zaman çizelgesi" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {TASK_STATUSES.filter((item) => item.value !== "CANCELLED").map((item) => (
            <span key={item.value} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={cn("h-2.5 w-5 rounded-sm", BAR_STYLES[item.value])} />
              {item.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-5 rounded-sm bg-slate-400/80 ring-2 ring-red-500" />
            Gecikti
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-5 rounded-sm border border-dashed border-slate-400" />
            Başlangıç girilmemiş
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => scrollToToday()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-[13px] font-medium hover:bg-secondary"
          >
            <Crosshair className="size-3.5" aria-hidden />
            Bugün
          </button>
          <div role="radiogroup" aria-label="Yakınlaştırma" className="flex gap-1 rounded-lg bg-secondary/60 p-1">
            {ZOOMS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={zoom === item.value}
                onClick={() => setZoom(item.value)}
                className={cn(
                  "h-7 rounded-md px-2.5 text-[13px] font-medium transition-colors",
                  zoom === item.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="max-h-[70vh] overflow-auto rounded-2xl border border-border bg-card [scrollbar-width:thin]"
      >
        <div className="relative" style={{ width: LEFT_WIDTH + chartWidth }}>
          {/* Başlık: aylar ve günler */}
          <div className="sticky top-0 z-20 flex border-b border-border bg-card">
            <div
              className="sticky left-0 z-10 flex shrink-0 items-end border-r border-border bg-card px-4 pb-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"
              style={{ width: LEFT_WIDTH }}
            >
              İş paketi
            </div>
            <div className="relative" style={{ width: chartWidth }}>
              <div className="flex h-7 border-b border-border">
                {months.map((month) => (
                  <div
                    key={month.start}
                    className="truncate border-r border-border px-2 pt-1.5 text-xs font-semibold capitalize"
                    style={{ width: month.days * dayWidth }}
                  >
                    {month.days * dayWidth > 70 ? month.label : ""}
                  </div>
                ))}
              </div>
              <div className="flex h-7">
                {days.map((day) => {
                  const date = new Date(day * DAY_MS);
                  const dayOfMonth = date.getUTCDate();
                  const weekend = [0, 6].includes(date.getUTCDay());
                  const isMonday = date.getUTCDay() === 1;
                  const label =
                    zoom === "day" ? String(dayOfMonth) : zoom === "week" && isMonday ? String(dayOfMonth) : "";
                  return (
                    <div
                      key={day}
                      className={cn(
                        "flex shrink-0 flex-col items-center justify-center text-[10px] leading-none tabular-nums text-muted-foreground",
                        weekend && "bg-secondary/50",
                        day === today && "font-bold text-teal-700 dark:text-teal-300",
                        zoom !== "day" && isMonday && "border-l border-border",
                      )}
                      style={{ width: dayWidth }}
                      title={fromDay(day)}
                    >
                      {showWeekdays && <span className="opacity-70">{weekdayFormatter.format(date)}</span>}
                      <span>{label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Satırlar */}
          <div className="relative">
            {/* Arka plan: hafta sonları ve bugün çizgisi */}
            <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: LEFT_WIDTH, width: chartWidth }}>
              {zoom !== "month" &&
                days
                  .filter((day) => [0, 6].includes(new Date(day * DAY_MS).getUTCDay()))
                  .map((day) => (
                    <div key={day} className="absolute inset-y-0 bg-secondary/40" style={{ left: x(day), width: dayWidth }} />
                  ))}
              <div className="absolute inset-y-0 z-10 w-0.5 bg-teal-500" style={{ left: x(today) + dayWidth / 2 - 1 }} />
            </div>

            <ol>
              {rows.map(({ task, start, end, startFromCreated, depth }) => {
                const href = `/projeler/${projectId}/gorevler/${task.id}`;
                const overdue = task.isOverdue;
                const done = !isOpenTask(task.status);
                const left = x(start);
                const width = Math.max(dayWidth, (end - start + 1) * dayWidth);
                const startLabel = formatDueDate(fromDay(start));
                const tooltip = [
                  `${task.code} · ${task.title}`,
                  `${startFromCreated ? "Açıldı" : "Başlangıç"}: ${startLabel} → Son tarih: ${formatDueDate(task.dueDate!)}`,
                  `Durum: ${TASK_STATUS_LABELS[task.status]}${overdue ? " (gecikti)" : ""}`,
                  `Atanan: ${task.assignee ? personName(task.assignee) : "Atanmadı"}`,
                ].join("\n");

                return (
                  <li key={task.id} className="flex border-b border-secondary last:border-b-0" style={{ height: ROW_HEIGHT }}>
                    <Link
                      href={href}
                      className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-border bg-card pr-4 hover:bg-secondary"
                      style={{ width: LEFT_WIDTH, paddingLeft: 16 + Math.min(depth, 6) * 14 }}
                    >
                      {depth > 0 && <CornerDownRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />}
                      <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{task.code}</span>
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-[13px] font-medium",
                          task.status === "CANCELLED" && "text-muted-foreground line-through",
                        )}
                      >
                        {task.title}
                      </span>
                      <PriorityIcon priority={task.priority} />
                      {task.assignee ? (
                        <Avatar person={task.assignee} size="sm" />
                      ) : (
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 text-[10px] text-muted-foreground">
                          ?
                        </span>
                      )}
                    </Link>
                    <div className="relative" style={{ width: chartWidth }}>
                      <Link
                        href={href}
                        title={tooltip}
                        aria-label={tooltip.replace(/\n/g, ", ")}
                        className={cn(
                          "absolute top-1/2 z-[5] flex h-6 -translate-y-1/2 items-center overflow-hidden rounded-md px-2 text-[11px] font-semibold whitespace-nowrap text-white shadow-xs transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                          BAR_STYLES[task.status],
                          overdue && "ring-2 ring-red-500 ring-offset-1 ring-offset-card",
                          done && "opacity-70",
                          startFromCreated && "border-l-2 border-dashed border-white/80",
                        )}
                        style={{ left, width }}
                      >
                        {width > 90 ? task.title : ""}
                      </Link>
                      {width <= 90 && zoom !== "month" && (
                        <span
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 truncate pl-2 text-[11px] text-muted-foreground"
                          style={{ left: left + width, maxWidth: 220 }}
                        >
                          {task.title}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>

      {undated.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Son tarihi olmayan {undated.length} iş paketi çizelgede gösterilmiyor
          {undated.length <= 5 && `: ${undated.map((task) => task.code).join(", ")}`}. Son tarih verildiğinde burada görünür.
        </p>
      )}
    </section>
  );
}
