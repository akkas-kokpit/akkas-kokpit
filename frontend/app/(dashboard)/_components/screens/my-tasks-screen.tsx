"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlarmClock, CalendarClock, CircleAlert, FolderKanban, ListTodo, Search, type LucideIcon } from "lucide-react";

import {
  dueTone,
  fetchMyTasks,
  isOpenTask,
  PROJECTS_CHANGED_EVENT,
  type MyTaskItem,
} from "@/lib/projects";
import { cn } from "@/lib/utils";

import { TaskTable } from "./projects/task-table";

type Filter = "open" | "overdue" | "week" | "closed";

/** Görevlerim: bütün projelerde bana atanmış görevler */
export function MyTasksScreen() {
  const [tasks, setTasks] = useState<MyTaskItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [projectId, setProjectId] = useState("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    try {
      setTasks(await fetchMyTasks());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "İş paketleri yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(PROJECTS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, reload);
  }, [load]);

  const all = useMemo(() => tasks ?? [], [tasks]);
  const open = all.filter((task) => isOpenTask(task.status));
  const overdue = open.filter((task) => dueTone(task) === "overdue");
  const thisWeek = open.filter((task) => ["today", "soon"].includes(dueTone(task)));

  const projects = useMemo(() => {
    const map = new Map<number, { id: number; key: string; name: string }>();
    for (const task of all) map.set(task.project.id, task.project);
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }, [all]);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return all.filter((task) => {
      const tone = dueTone(task);
      if (filter === "open" && !isOpenTask(task.status)) return false;
      if (filter === "overdue" && tone !== "overdue") return false;
      if (filter === "week" && tone !== "today" && tone !== "soon") return false;
      if (filter === "closed" && isOpenTask(task.status)) return false;
      if (projectId !== "all" && String(task.project.id) !== projectId) return false;
      if (!q) return true;
      return `${task.code} ${task.title} ${task.project.name}`.toLocaleLowerCase("tr-TR").includes(q);
    });
  }, [all, filter, projectId, query]);

  const cards: { key: Filter; icon: LucideIcon; tone: string; label: string; value: number; hint: string }[] = [
    { key: "open", icon: ListTodo, tone: "bg-sky-500/10 text-sky-700 dark:text-sky-300", label: "Bana atanan işler", value: open.length, hint: "Yapılacak, devam eden, incelemede" },
    { key: "overdue", icon: AlarmClock, tone: "bg-red-500/10 text-red-700 dark:text-red-300", label: "Son tarihi geçen", value: overdue.length, hint: "Öncelikli ele alın" },
    { key: "week", icon: CalendarClock, tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300", label: "3 gün içinde", value: thisWeek.length, hint: "Bugün ve yakın son tarihler" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">İş Paketlerim</h1>
          <p className="text-sm text-muted-foreground">Bütün projelerde size atanmış iş paketleri.</p>
        </div>
        <Link
          href="/projeler"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-input bg-background px-3.5 text-sm font-medium hover:bg-secondary"
        >
          <FolderKanban className="size-4" aria-hidden />
          Projeler
        </Link>
      </header>

      {error && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      <section aria-label="Özet" className="grid gap-2 sm:grid-cols-3 sm:gap-3">
        {cards.map((card) => (
          <button
            key={card.key}
            type="button"
            aria-pressed={filter === card.key}
            onClick={() => setFilter(card.key)}
            className={cn(
              "flex items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:items-start sm:p-4",
              filter === card.key ? "border-teal-500 ring-1 ring-teal-500/40" : "border-border",
            )}
          >
            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl sm:size-10", card.tone)}>
              <card.icon className="size-5" aria-hidden />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
              <span className="text-xl font-semibold tabular-nums">{tasks ? card.value : "…"}</span>
              <span className="truncate text-xs text-muted-foreground">{card.hint}</span>
            </span>
          </button>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-60">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <span className="sr-only">İş paketi ara</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ara…"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
        <select
          aria-label="Görünüm"
          value={filter}
          onChange={(event) => setFilter(event.target.value as Filter)}
          className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
        >
          <option value="open">Açık olanlar</option>
          <option value="overdue">Son tarihi geçenler</option>
          <option value="week">3 gün içinde bitecekler</option>
          <option value="closed">Kapananlar</option>
        </select>
        {projects.length > 1 && (
          <select
            aria-label="Proje"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
          >
            <option value="all">Tüm projeler</option>
            {projects.map((project) => (
              <option key={project.id} value={String(project.id)}>
                {project.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {!tasks ? (
        <p className="py-16 text-center text-sm text-muted-foreground">Yükleniyor…</p>
      ) : (
        <TaskTable
          tasks={visible}
          hrefOf={(task) => `/projeler/${task.projectId}/gorevler/${task.id}`}
          showProject
          projectOf={(task) => (task as MyTaskItem).project.name}
          emptyText={all.length === 0 ? "Size atanmış iş paketi yok." : "Bu süzgece uygun iş paketi yok."}
        />
      )}
    </div>
  );
}
