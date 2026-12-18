"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlarmClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleDashed,
  ListTodo,
  Timer,
  type LucideIcon,
} from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import {
  fetchProjectReport,
  formatDueDate,
  onTimeRate,
  TASK_STATUS_LABELS,
  todayIstanbul,
  type ProjectReport,
  type ReportCounts,
  type ReportTask,
} from "@/lib/projects";
import { formatRelative, personName } from "@/lib/requests";
import { cn } from "@/lib/utils";

import { Avatar, PriorityIcon, TaskStatusBadge } from "./projects/project-ui";

/* ---------- Ay yardımcıları ---------- */

const WEEKDAYS = ["Pz", "Pt", "Sa", "Ça", "Pe", "Cu", "Ct"];

function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year!, index! - 1 + delta, 1)).toISOString().slice(0, 7);
}

function monthDays(month: string): string[] {
  const [year, index] = month.split("-").map(Number);
  const count = new Date(Date.UTC(year!, index!, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
}

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function dayLong(date: string): string {
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/* ---------- Takvim hücresi ---------- */

type CellTone = "overdue" | "done" | "open" | "mixed";

/** Hücre rengi: geciken varsa kırmızı, hepsi bittiyse yeşil, bekleyenler gri, bir kısmı bittiyse karışık */
function cellTone(tasks: ReportTask[]): CellTone {
  if (tasks.some((task) => task.isOverdue)) return "overdue";
  const closed = tasks.filter((task) => task.status === "DONE" || task.status === "CANCELLED").length;
  if (closed === tasks.length) return "done";
  return closed > 0 ? "mixed" : "open";
}

const CELL_STYLES: Record<CellTone, string> = {
  overdue: "bg-red-500 text-white",
  done: "bg-emerald-500 text-white",
  open: "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100",
  mixed: "bg-sky-500 text-white",
};

/* ---------- Ekran ---------- */

type Selection = { personName: string; date: string; tasks: ReportTask[] };

/**
 * Proje Raporu: bütün projelerde kişilerin görev durumu. Özet kartları,
 * kişi tablosu, aylık görev takvimi (satırda kişi, sütunda gün; hücrede o gün
 * son tarihi olan görevler) ve proje durumu. "Proje raporu" izni gerekir.
 */
export function ProjectReportScreen() {
  const [month, setMonth] = useState(() => todayIstanbul().slice(0, 7));
  const [projectId, setProjectId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [userId, setUserId] = useState("");
  const [report, setReport] = useState<ProjectReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setReport(
        await fetchProjectReport({
          month,
          projectId: projectId ? Number(projectId) : undefined,
          teamId: teamId ? Number(teamId) : undefined,
          userId: userId ? Number(userId) : undefined,
        }),
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rapor yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, [month, projectId, teamId, userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const days = useMemo(() => monthDays(month), [month]);
  const today = report?.today ?? todayIstanbul();
  const filtered = Boolean(projectId || teamId || userId);

  const cards: { icon: LucideIcon; tone: string; label: string; value: string; hint: string }[] = report
    ? [
        {
          icon: ListTodo,
          tone: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
          label: "Açık iş paketi",
          value: String(report.summary.open),
          hint: `${report.summary.inProgress} devam ediyor · ${report.summary.inReview} incelemede`,
        },
        {
          icon: AlarmClock,
          tone: "bg-red-500/10 text-red-700 dark:text-red-300",
          label: "Geciken",
          value: String(report.summary.overdue),
          hint: "Açık ve son tarihi geçmiş",
        },
        {
          icon: CheckCircle2,
          tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
          label: `${monthLabel(month)} tamamlanan`,
          value: String(report.summary.completed),
          hint: `Bu ay son tarihi olan: ${report.summary.dueInMonth}`,
        },
        {
          icon: Timer,
          tone: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
          label: "Zamanında tamamlanma",
          value: onTimeRate(report.summary) === null ? "—" : `%${onTimeRate(report.summary)}`,
          hint:
            report.summary.completedWithDue === 0
              ? "Bu ay son tarihli tamamlanan yok"
              : `${report.summary.completedOnTime} / ${report.summary.completedWithDue} iş paketi`,
        },
        {
          icon: CircleDashed,
          tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
          label: "Atanmamış açık",
          value: String(report.summary.unassignedOpen),
          hint: "Kimseye atanmamış",
        },
      ]
    : [];

  const selectClass = "h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium";

  return (
    <div className="flex flex-col gap-6">
      {selection && (
        <SidePanel label="İş paketleri" onClose={() => setSelection(null)}>
          <div className="flex flex-col gap-4 px-6 pt-6 pb-6 pr-14">
            <div>
              <h2 className="text-lg font-semibold">{selection.personName}</h2>
              <p className="text-sm text-muted-foreground">{dayLong(selection.date)} son tarihli iş paketleri</p>
            </div>
            <ul className="flex flex-col gap-2">
              {selection.tasks.map((task) => (
                <li key={task.id}>
                  <Link
                    href={`/projeler/${task.projectId}/gorevler/${task.id}`}
                    className="flex flex-col gap-1.5 rounded-xl border border-border p-3 hover:border-teal-500/50 hover:bg-secondary/40"
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium">{task.title}</span>
                      <TaskStatusBadge status={task.status} className="shrink-0" />
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-mono">{task.code}</span>
                      <PriorityIcon priority={task.priority} showLabel />
                      {task.isOverdue && <span className="font-semibold text-red-600 dark:text-red-400">Gecikti</span>}
                      {task.completedOn && (
                        <span>
                          {formatDueDate(task.completedOn)} tamamlandı
                          {task.dueDate && task.completedOn > task.dueDate ? " (geç)" : ""}
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </SidePanel>
      )}

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Proje Raporu</h1>
          <p className="text-sm text-muted-foreground">Bütün projelerde kişilerin iş paketi durumu ve aylık iş paketi takvimi.</p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Önceki ay"
            onClick={() => setMonth((value) => shiftMonth(value, -1))}
            className="flex size-9 items-center justify-center rounded-lg border border-input hover:bg-secondary"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <span className="min-w-36 text-center text-sm font-semibold capitalize">{monthLabel(month)}</span>
          <button
            type="button"
            aria-label="Sonraki ay"
            onClick={() => setMonth((value) => shiftMonth(value, 1))}
            className="flex size-9 items-center justify-center rounded-lg border border-input hover:bg-secondary"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
          {month !== todayIstanbul().slice(0, 7) && (
            <button
              type="button"
              onClick={() => setMonth(todayIstanbul().slice(0, 7))}
              className="ml-1 h-9 rounded-lg px-2.5 text-xs font-semibold text-primary hover:bg-secondary"
            >
              Bu ay
            </button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Proje" value={projectId} onChange={(event) => setProjectId(event.target.value)} className={selectClass}>
          <option value="">Bütün aktif projeler</option>
          {report?.filters.projects.map((project) => (
            <option key={project.id} value={String(project.id)}>
              {project.key} · {project.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Ekip"
          value={teamId}
          onChange={(event) => {
            setTeamId(event.target.value);
            setUserId("");
          }}
          className={selectClass}
        >
          <option value="">Bütün ekipler</option>
          {report?.filters.teams.map((team) => (
            <option key={team.id} value={String(team.id)}>
              {team.name}
            </option>
          ))}
        </select>
        <select aria-label="Kişi" value={userId} onChange={(event) => setUserId(event.target.value)} className={selectClass}>
          <option value="">Herkes</option>
          {report?.filters.people.map((person) => (
            <option key={person.id} value={String(person.id)}>
              {personName(person)}
            </option>
          ))}
        </select>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setProjectId("");
              setTeamId("");
              setUserId("");
            }}
            className="h-9 px-1 text-xs font-semibold text-primary hover:underline"
          >
            Süzgeci temizle
          </button>
        )}
        {loading && report && <span className="text-xs text-muted-foreground">Yenileniyor…</span>}
      </div>

      {error && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      {!report ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{loading ? "Yükleniyor…" : ""}</p>
      ) : (
        <>
          {/* Özet */}
          <section aria-label="Özet" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
            {cards.map((card) => (
              <div key={card.label} className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4">
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", card.tone)}>
                  <card.icon className="size-5" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-xs font-medium text-muted-foreground">{card.label}</span>
                  <span className="text-2xl font-semibold tabular-nums">{card.value}</span>
                  <span className="truncate text-xs text-muted-foreground">{card.hint}</span>
                </span>
              </div>
            ))}
          </section>

          {/* Görev takvimi */}
          <section aria-labelledby="rep-calendar" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="rep-calendar" className="text-base font-semibold">
                İş paketi takvimi
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                {(
                  [
                    ["overdue", "Gecikti"],
                    ["open", "Bekliyor"],
                    ["mixed", "Bir kısmı bitti"],
                    ["done", "Tamamlandı"],
                  ] as const
                ).map(([tone, label]) => (
                  <span key={tone} className="inline-flex items-center gap-1.5">
                    <span aria-hidden className={cn("size-3 rounded", CELL_STYLES[tone])} />
                    {label}
                  </span>
                ))}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Hücrede kişinin o gün son tarihi olan iş paketi sayısı görünür. Hücreye basınca iş paketleri açılır.
            </p>

            {report.people.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">Bu süzgece uygun atanmış iş paketi yok.</p>
            ) : (
              <div className="overflow-x-auto [scrollbar-width:thin]">
                <table className="w-full border-separate border-spacing-0 text-xs">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 min-w-48 bg-card py-2 pr-3 text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                        Kişi
                      </th>
                      {days.map((date) => {
                        const weekend = [0, 6].includes(weekday(date));
                        return (
                          <th
                            key={date}
                            className={cn(
                              "min-w-8 px-0.5 py-1 text-center font-medium tabular-nums",
                              weekend ? "text-muted-foreground/60" : "text-muted-foreground",
                              date === today && "text-teal-700 dark:text-teal-300",
                            )}
                          >
                            <span className="block text-[10px]">{WEEKDAYS[weekday(date)]}</span>
                            <span className={cn("block", date === today && "font-bold")}>{Number(date.slice(8))}</span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {report.people.map((row) => (
                      <tr key={row.person.id}>
                        <th
                          scope="row"
                          className="sticky left-0 z-10 border-t border-secondary bg-card py-1.5 pr-3 text-left font-normal"
                        >
                          <span className="flex items-center gap-2">
                            <Avatar person={row.person} size="sm" />
                            <span className="truncate text-[13px] font-medium">{personName(row.person)}</span>
                          </span>
                        </th>
                        {days.map((date) => {
                          const tasks = row.days[date] ?? [];
                          const weekend = [0, 6].includes(weekday(date));
                          return (
                            <td
                              key={date}
                              className={cn(
                                "border-t border-secondary p-0.5 text-center",
                                weekend && "bg-secondary/40",
                                date === today && "bg-teal-500/10",
                              )}
                            >
                              {tasks.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setSelection({ personName: personName(row.person), date, tasks })}
                                  title={tasks.map((task) => `${task.code} · ${task.title} (${TASK_STATUS_LABELS[task.status]})`).join("\n")}
                                  aria-label={`${personName(row.person)}, ${dayLong(date)}: ${tasks.length} iş paketi`}
                                  className={cn(
                                    "mx-auto flex size-7 items-center justify-center rounded-md text-[11px] font-bold transition hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                                    CELL_STYLES[cellTone(tasks)],
                                  )}
                                >
                                  {tasks.length}
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Kişiler */}
          <section aria-labelledby="rep-people" className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
            <h2 id="rep-people" className="border-b border-border px-5 py-3.5 text-base font-semibold">
              Kişiler
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead className="bg-secondary/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                  <tr>
                    <th className="px-5 py-2.5">Kişi</th>
                    <CountHeader>Açık</CountHeader>
                    <CountHeader>Yapılacak</CountHeader>
                    <CountHeader>Devam ediyor</CountHeader>
                    <CountHeader>İncelemede</CountHeader>
                    <CountHeader>Geciken</CountHeader>
                    <CountHeader>Ayda tamamlanan</CountHeader>
                    <th className="px-5 py-2.5 text-right">Zamanında</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-secondary">
                  {report.people.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-8 text-center text-muted-foreground">
                        Bu süzgece uygun kişi yok.
                      </td>
                    </tr>
                  ) : (
                    report.people.map((row) => (
                      <tr
                        key={row.person.id}
                        onClick={() => setUserId(String(row.person.id))}
                        className="cursor-pointer hover:bg-secondary/60"
                        title="Sadece bu kişiyi göster"
                      >
                        <td className="px-5 py-2">
                          <span className="flex items-center gap-2">
                            <Avatar person={row.person} size="sm" />
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate font-medium">{personName(row.person)}</span>
                              {row.person.subtitle && (
                                <span className="truncate text-xs text-muted-foreground">{row.person.subtitle}</span>
                              )}
                            </span>
                          </span>
                        </td>
                        <CountCell value={row.open} strong />
                        <CountCell value={row.todo} />
                        <CountCell value={row.inProgress} />
                        <CountCell value={row.inReview} />
                        <CountCell value={row.overdue} danger />
                        <CountCell value={row.completed} />
                        <td className="px-5 py-2 text-right">
                          <RateBadge counts={row} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Projeler */}
          <section aria-labelledby="rep-projects" className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
            <h2 id="rep-projects" className="border-b border-border px-5 py-3.5 text-base font-semibold">
              Projeler
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead className="bg-secondary/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                  <tr>
                    <th className="px-5 py-2.5">Proje</th>
                    <th className="px-3 py-2.5">İlerleme</th>
                    <CountHeader>Açık</CountHeader>
                    <CountHeader>Geciken</CountHeader>
                    <CountHeader>Ayda tamamlanan</CountHeader>
                    <th className="px-3 py-2.5 text-right">Zamanında</th>
                    <th className="px-5 py-2.5 text-right">Son hareket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-secondary">
                  {report.projects.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-muted-foreground">
                        Bu süzgece uygun proje yok.
                      </td>
                    </tr>
                  ) : (
                    report.projects.map((project) => (
                      <tr key={project.id} className="hover:bg-secondary/60">
                        <td className="px-5 py-2.5">
                          <Link href={`/projeler/${project.id}`} className="flex flex-col hover:underline">
                            <span className="font-medium">{project.name}</span>
                            <span className="font-mono text-xs text-muted-foreground">{project.key}</span>
                          </Link>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="flex items-center gap-2">
                            <span
                              role="progressbar"
                              aria-label={`${project.name} ilerleme`}
                              aria-valuenow={project.progress}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              className="h-1.5 w-28 overflow-hidden rounded-full bg-secondary"
                            >
                              <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${project.progress}%` }} />
                            </span>
                            <span className="text-xs tabular-nums text-muted-foreground">%{project.progress}</span>
                          </span>
                        </td>
                        <CountCell value={project.open} strong />
                        <CountCell value={project.overdue} danger />
                        <CountCell value={project.completed} />
                        <td className="px-3 py-2.5 text-right">
                          <RateBadge counts={project} />
                        </td>
                        <td className="px-5 py-2.5 text-right text-xs whitespace-nowrap text-muted-foreground">
                          {project.lastActivityAt ? formatRelative(project.lastActivityAt, now) : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <p className="text-xs text-muted-foreground">
            Arşivdeki projeler raporda yer almaz (proje süzgecinden ayrıca seçilebilir). “Zamanında”, seçilen ayda tamamlanan ve son
            tarihi olan iş paketlerinden son tarihinde ya da önce bitirilenlerin oranıdır.
          </p>
        </>
      )}
    </div>
  );
}

function CountHeader({ children }: { children: React.ReactNode }) {
  return <th className="px-3 py-2.5 text-right">{children}</th>;
}

function CountCell({ value, strong, danger }: { value: number; strong?: boolean; danger?: boolean }) {
  return (
    <td
      className={cn(
        "px-3 py-2 text-right tabular-nums",
        value === 0 && "text-muted-foreground/60",
        strong && value > 0 && "font-semibold",
        danger && value > 0 && "font-semibold text-red-600 dark:text-red-400",
      )}
    >
      {value}
    </td>
  );
}

function RateBadge({ counts }: { counts: Pick<ReportCounts, "completedOnTime" | "completedWithDue"> }) {
  const rate = onTimeRate(counts);
  if (rate === null) return <span className="text-xs text-muted-foreground/60">—</span>;
  return (
    <span
      title={`${counts.completedOnTime} / ${counts.completedWithDue} iş paketi zamanında`}
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
        rate >= 80
          ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
          : rate >= 50
            ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
            : "bg-red-500/15 text-red-800 dark:text-red-200",
      )}
    >
      %{rate}
    </span>
  );
}
