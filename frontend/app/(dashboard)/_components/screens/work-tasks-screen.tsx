"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlarmClock,
  CalendarClock,
  ChartColumnBig,
  CircleAlert,
  CircleCheck,
  ListTodo,
  Plus,
  Search,
  type LucideIcon,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { dueTone, isOpenTask } from "@/lib/projects";
import { personName } from "@/lib/requests";
import { cn } from "@/lib/utils";
import {
  fetchWorkTasks,
  WORK_TASK_REPORTS_PATH,
  WORK_TASKS_CHANGED_EVENT,
  type WorkTaskList,
} from "@/lib/work-tasks";

import { hasPermission } from "../../_lib/permissions";
import { Segmented } from "./reports-screen";
import { NewWorkTaskPanel } from "./work-tasks/new-work-task-panel";
import { WorkTaskTable } from "./work-tasks/work-task-table";

type Tab = "assigned" | "created";
type Filter = "open" | "overdue" | "week" | "closed";

/**
 * Görevlerim: bana atanan görevler. Görev atayabilen (ekip yöneticisi ya da
 * "Bütün görevleri yönet") kişi buradan görev atar ve atadıklarını
 * "Atadıklarım" sekmesinde izler.
 */
export function WorkTasksScreen() {
  const user = useSessionUser();
  const canSeeReports = hasPermission(user, "task-reports:view");
  const [data, setData] = useState<WorkTaskList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("assigned");
  const [filter, setFilter] = useState<Filter>("open");
  const [personId, setPersonId] = useState("all");
  const [query, setQuery] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const { toasts, showToast, dismissToast } = useToasts();
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await fetchWorkTasks();
      // İlk açılışta: bana atanan yok ama atadıklarım varsa o sekmeyle başla
      if (!loadedRef.current && next.assigned.length === 0 && next.created.length > 0) setTab("created");
      loadedRef.current = true;
      setData(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Görevler yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(WORK_TASKS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(WORK_TASKS_CHANGED_EVENT, reload);
  }, [load]);

  const showCreated = Boolean(data && (data.canAssign || data.created.length > 0));
  const all = useMemo(() => (data ? (tab === "assigned" ? data.assigned : data.created) : []), [data, tab]);
  const open = all.filter((task) => isOpenTask(task.status));
  const overdue = open.filter((task) => dueTone(task) === "overdue");
  const soon = open.filter((task) => ["today", "soon"].includes(dueTone(task)));

  // Atadıklarım: kişiye göre süzme
  const people = useMemo(() => {
    const map = new Map<number, string>();
    for (const task of data?.created ?? []) map.set(task.assignee.id, personName(task.assignee));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [data]);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return all.filter((task) => {
      const tone = dueTone(task);
      if (filter === "open" && !isOpenTask(task.status)) return false;
      if (filter === "overdue" && tone !== "overdue") return false;
      if (filter === "week" && tone !== "today" && tone !== "soon") return false;
      if (filter === "closed" && isOpenTask(task.status)) return false;
      if (tab === "created" && personId !== "all" && String(task.assignee.id) !== personId) return false;
      if (!q) return true;
      return `${task.code} ${task.title} ${personName(task.assignee)} ${personName(task.createdBy)}`
        .toLocaleLowerCase("tr-TR")
        .includes(q);
    });
  }, [all, filter, personId, query, tab]);

  const closed = all.filter((task) => !isOpenTask(task.status));

  const cards: { key: Filter; icon: LucideIcon; tone: string; label: string; value: number }[] = [
    {
      key: "open",
      icon: ListTodo,
      tone: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
      label: tab === "assigned" ? "Bana atanan işler" : "Açık görevler",
      value: open.length,
    },
    {
      key: "overdue",
      icon: AlarmClock,
      tone: "bg-red-500/10 text-red-700 dark:text-red-300",
      label: "Son tarihi geçen",
      value: overdue.length,
    },
    {
      key: "week",
      icon: CalendarClock,
      tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
      label: "3 gün içinde",
      value: soon.length,
    },
    {
      key: "closed",
      icon: CircleCheck,
      tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      label: "Kapananlar",
      value: closed.length,
    },
  ];

  const tabs: { value: Tab; label: string }[] = [
    { value: "assigned", label: `Bana atananlar (${data?.assigned.filter((t) => isOpenTask(t.status)).length ?? 0})` },
    { value: "created", label: `Atadıklarım (${data?.created.filter((t) => isOpenTask(t.status)).length ?? 0})` },
  ];

  return (
    <div className="flex flex-col gap-2">
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {isCreating && (
        <NewWorkTaskPanel
          onClose={() => setIsCreating(false)}
          onCreated={(task, failedFiles, again) => {
            if (!again) setIsCreating(false);
            setTab("created");
            setFilter("open");
            showToast(
              failedFiles.length > 0
                ? { kind: "error", title: "Görev atandı ama bazı dosyalar yüklenemedi.", description: failedFiles.join(", ") }
                : { kind: "success", title: `${task.code} ${personName(task.assignee)} kişisine atandı.` },
            );
          }}
        />
      )}

      {/* 1. satır: başlık ve düğmeler (Görev Raporları ölçülerinde) */}
      <header className="flex items-center justify-between gap-x-3">
        <div className="flex min-w-0 flex-col gap-x-3 sm:flex-row sm:items-baseline">
          <h1 className="text-base font-semibold tracking-tight sm:text-lg">Görevlerim</h1>
          {canSeeReports && (
            <Link
              href={WORK_TASK_REPORTS_PATH}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <ChartColumnBig className="size-3.5" aria-hidden />
              Görev Raporları
            </Link>
          )}
        </div>
        {data?.canAssign && (
          <Button className="h-8 px-3 text-xs font-semibold" onClick={() => setIsCreating(true)}>
            <Plus aria-hidden />
            Görev ata
          </Button>
        )}
      </header>

      {error && (
        <p className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
          {error}
        </p>
      )}

      {/* 2. satır: sekmeler */}
      {showCreated && (
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Görevler"
            value={tab}
            options={tabs}
            onChange={(value) => {
              setTab(value);
              setPersonId("all");
            }}
          />
        </div>
      )}

      {/* Özet kartları (basınca tablo süzülür) */}
      <section aria-label="Özet" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cards.map((card) => (
          <button
            key={card.key}
            type="button"
            aria-pressed={filter === card.key}
            onClick={() => setFilter(card.key)}
            className={cn(
              "flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left transition hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              filter === card.key ? "border-teal-500 ring-1 ring-teal-500/40" : "border-border",
            )}
          >
            <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", card.tone)}>
              <card.icon className="size-4" aria-hidden />
            </span>
            <span className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
              <span className="truncate text-xs text-muted-foreground">{card.label}</span>
              <span className="text-lg font-semibold tabular-nums">{data ? card.value : "…"}</span>
            </span>
          </button>
        ))}
      </section>

      {/* Kişi ve arama */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {tab === "created" && people.length > 1 && (
          <select
            aria-label="Kişi"
            value={personId}
            onChange={(event) => setPersonId(event.target.value)}
            className="h-8 rounded-lg border border-input bg-background px-2 text-xs font-medium"
          >
            <option value="all">Herkes</option>
            {people.map(([id, name]) => (
              <option key={id} value={String(id)}>
                {name}
              </option>
            ))}
          </select>
        )}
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
      </div>

      {!data ? (
        <p className="py-10 text-sm text-muted-foreground">Yükleniyor…</p>
      ) : (
        <WorkTaskTable
          key={tab}
          tasks={visible}
          personColumn={tab === "assigned" ? "createdBy" : "assignee"}
          emptyText={
            all.length === 0
              ? tab === "assigned"
                ? "Size atanmış görev yok."
                : "Henüz kimseye görev atamadınız."
              : "Bu süzgece uygun görev yok."
          }
        />
      )}
    </div>
  );
}
