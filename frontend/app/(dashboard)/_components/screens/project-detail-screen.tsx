"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Archive, ArrowLeft, ChartGantt, CircleAlert, Columns3, List, Plus, Search, Settings2 } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  fetchProject,
  fetchProjectOptions,
  fetchProjectTasks,
  moveTask,
  ROLE_LABELS,
  TASK_PRIORITIES,
  type ProjectDetail,
  type ProjectOptions,
  type TaskListItem,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/projects";
import { personName } from "@/lib/requests";
import { cn } from "@/lib/utils";

import { NewTaskPanel } from "./projects/new-task-panel";
import { ProjectSettings } from "./projects/project-settings";
import { TaskBoard } from "./projects/task-board";
import { TaskTable } from "./projects/task-table";
import { TaskTimeline } from "./projects/task-timeline";

type View = "board" | "list" | "timeline" | "settings";

const VIEWS: { value: View; label: string; icon: typeof List }[] = [
  { value: "board", label: "Pano", icon: Columns3 },
  { value: "list", label: "Liste", icon: List },
  { value: "timeline", label: "Zaman çizelgesi", icon: ChartGantt },
  { value: "settings", label: "Üyeler ve ayarlar", icon: Settings2 },
];

/** "all" | "me" | "none" | kişi id'si */
type AssigneeFilter = string;

function storedView(projectId: number): View {
  try {
    const value = window.sessionStorage.getItem(`project-view:${projectId}`);
    return value === "list" || value === "timeline" || value === "settings" ? value : "board";
  } catch {
    return "board";
  }
}

/** Proje sayfası: pano, liste ve ayarlar */
export function ProjectDetailScreen() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const user = useSessionUser();
  const { toasts, showToast, dismissToast } = useToasts();

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [tasks, setTasks] = useState<TaskListItem[] | null>(null);
  const [options, setOptions] = useState<ProjectOptions | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setViewState] = useState<View>("board");
  const [newTaskStatus, setNewTaskStatus] = useState<TaskStatus | null>(null);

  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState<AssigneeFilter>("all");
  const [labelId, setLabelId] = useState("all");
  const [priority, setPriority] = useState<"all" | TaskPriority>("all");
  const [showCancelled, setShowCancelled] = useState(false);

  const load = useCallback(async () => {
    try {
      const [projectData, taskData] = await Promise.all([fetchProject(id), fetchProjectTasks(id)]);
      setProject(projectData);
      setTasks(taskData);
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 422)) setNotFound(true);
      else setLoadError(err instanceof Error ? err.message : "Proje yüklenemedi.");
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setViewState(storedView(id));
    void load();

    const reload = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = window.setInterval(reload, 60_000);
    document.addEventListener("visibilitychange", reload);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [id, load]);

  // Ayarlarda kişi / ekip eklemek için seçenekler (yalnızca yöneticiye)
  useEffect(() => {
    if (view !== "settings" || !project?.permissions.canManage || options) return;
    fetchProjectOptions()
      .then(setOptions)
      .catch(() => setOptions({ people: [], teams: [] }));
  }, [view, project?.permissions.canManage, options]);

  function setView(next: View) {
    setViewState(next);
    try {
      window.sessionStorage.setItem(`project-view:${id}`, next);
    } catch {
      // Tarayıcı izin vermiyorsa yalnızca bu açılışta hatırlanır
    }
  }

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return (tasks ?? []).filter((task) => {
      if (assignee === "me" && task.assignee?.id !== user.id) return false;
      if (assignee === "none" && task.assignee) return false;
      if (!["all", "me", "none"].includes(assignee) && String(task.assignee?.id) !== assignee) return false;
      if (labelId !== "all" && !task.labels.some((label) => String(label.id) === labelId)) return false;
      if (priority !== "all" && task.priority !== priority) return false;
      if (!q) return true;
      return `${task.code} ${task.title} ${task.labels.map((label) => label.name).join(" ")}`
        .toLocaleLowerCase("tr-TR")
        .includes(q);
    });
  }, [tasks, query, assignee, labelId, priority, user.id]);

  const filtered = query !== "" || assignee !== "all" || labelId !== "all" || priority !== "all";

  async function actProject(task: () => Promise<ProjectDetail>, success: string): Promise<boolean> {
    setBusy(true);
    try {
      setProject(await task());
      showToast({ kind: "success", title: success });
      return true;
    } catch (err) {
      showToast({ kind: "error", title: err instanceof Error ? err.message : "İşlem yapılamadı." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Panoda taşıma: ekranda hemen yer değiştirir, sunucu reddederse geri alınır */
  function handleMove(task: TaskListItem, status: TaskStatus, afterTaskId: number | null) {
    const previous = tasks;
    setTasks((list) => {
      if (!list) return list;
      const column = list
        .filter((item) => item.status === status && item.id !== task.id)
        .sort((a, b) => a.position - b.position);
      const index = afterTaskId === null ? -1 : column.findIndex((item) => item.id === afterTaskId);
      const prev = index >= 0 ? column[index]!.position : null;
      const next = column[index + 1]?.position ?? null;
      const position =
        prev !== null && next !== null ? (prev + next) / 2 : prev !== null ? prev + 1024 : next !== null ? next - 1024 : 1024;
      return list.map((item) => (item.id === task.id ? { ...item, status, position } : item));
    });

    moveTask(task.id, status, afterTaskId)
      .then((updated) => {
        setTasks((list) =>
          list ? list.map((item) => (item.id === updated.id ? { ...item, ...updated, hasUnseen: item.hasUnseen } : item)) : list,
        );
        // Alt görevin durumu değiştiyse üst görevin "1/3" ilerlemesi de değişir: panoyu yenile
        if (updated.parent && updated.status !== task.status) void load();
      })
      .catch((err) => {
        setTasks(previous);
        showToast({ kind: "error", title: err instanceof Error ? err.message : "İş paketi taşınamadı." });
      });
  }

  if (notFound) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-4 py-20 text-center">
        <CircleAlert className="size-8 text-muted-foreground" aria-hidden />
        <p className="font-medium">Proje bulunamadı</p>
        <p className="max-w-sm text-sm text-muted-foreground">Bu projenin üyesi olmayabilirsiniz.</p>
        <Link href="/projeler" className="text-sm font-semibold text-primary hover:underline">
          Projelere dön
        </Link>
      </div>
    );
  }

  if (!project || !tasks) {
    return loadError ? (
      <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {loadError}
      </p>
    ) : (
      <p className="py-20 text-center text-sm text-muted-foreground">Yükleniyor…</p>
    );
  }

  const canWork = project.permissions.canWork;
  const statuses: TaskStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", ...(showCancelled ? ["CANCELLED" as const] : [])];
  const cancelledCount = tasks.filter((task) => task.status === "CANCELLED").length;

  return (
    <div className="flex flex-col gap-5">
      <Toaster toasts={toasts} onDismiss={dismissToast} />
      {newTaskStatus && (
        <NewTaskPanel
          project={project}
          initialStatus={newTaskStatus}
          onClose={() => setNewTaskStatus(null)}
          onCreated={(task, failedFiles, again) => {
            void load();
            showToast({
              kind: failedFiles.length > 0 ? "error" : "success",
              title:
                failedFiles.length > 0
                  ? `${task.code} oluşturuldu; şu dosyalar yüklenemedi: ${failedFiles.join(", ")}`
                  : `${task.code} oluşturuldu`,
            });
            if (!again) setNewTaskStatus(null);
          }}
        />
      )}

      <Link href="/projeler" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        Projeler
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex min-w-0 flex-1 basis-[420px] flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono">{project.key}</span>
            {project.myRole && <span>· {ROLE_LABELS[project.myRole]}</span>}
            <span>· {project.members.length} üye</span>
            {project.status === "ARCHIVED" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 font-semibold text-secondary-foreground">
                <Archive className="size-3" aria-hidden />
                Arşivde (salt okunur)
              </span>
            )}
          </div>
          <h1 className="text-xl font-semibold leading-snug tracking-tight sm:text-2xl">{project.name}</h1>
          {project.description && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{project.description}</p>
          )}
        </div>
        {canWork && (
          <Button className="h-10 px-4 font-semibold" onClick={() => setNewTaskStatus("TODO")}>
            <Plus aria-hidden />
            Yeni iş paketi
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Görünüm" className="flex gap-1 rounded-lg bg-secondary/60 p-1">
          {VIEWS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={view === item.value}
              onClick={() => setView(item.value)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors",
                view === item.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <item.icon className="size-4" aria-hidden />
              {item.label}
            </button>
          ))}
        </div>

        {view !== "settings" && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-52">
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
              aria-label="Atanan"
              value={assignee}
              onChange={(event) => setAssignee(event.target.value)}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
            >
              <option value="all">Herkes</option>
              <option value="me">Bana atananlar</option>
              <option value="none">Atanmamış</option>
              {project.members
                .filter((member) => member.id !== user.id)
                .map((member) => (
                  <option key={member.id} value={String(member.id)}>
                    {personName(member)}
                  </option>
                ))}
            </select>
            {project.labels.length > 0 && (
              <select
                aria-label="Etiket"
                value={labelId}
                onChange={(event) => setLabelId(event.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
              >
                <option value="all">Tüm etiketler</option>
                {project.labels.map((label) => (
                  <option key={label.id} value={String(label.id)}>
                    {label.name}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Öncelik"
              value={priority}
              onChange={(event) => setPriority(event.target.value as "all" | TaskPriority)}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium"
            >
              <option value="all">Tüm öncelikler</option>
              {TASK_PRIORITIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            {filtered && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setAssignee("all");
                  setLabelId("all");
                  setPriority("all");
                }}
                className="h-9 px-1 text-xs font-semibold text-primary hover:underline"
              >
                Süzgeci temizle
              </button>
            )}
          </div>
        )}
      </div>

      {view === "board" && (
        <>
          <TaskBoard
            projectId={project.id}
            tasks={visible}
            statuses={statuses}
            canEdit={canWork}
            onMove={handleMove}
            onAdd={(status) => setNewTaskStatus(status)}
          />
          {cancelledCount > 0 && (
            <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
              <input
                type="checkbox"
                checked={showCancelled}
                onChange={(event) => setShowCancelled(event.target.checked)}
                className="size-4 accent-[var(--primary)]"
              />
              İptal edilen iş paketlerini göster ({cancelledCount})
            </label>
          )}
        </>
      )}

      {view === "list" && (
        <TaskTable
          tasks={visible}
          hrefOf={(task) => `/projeler/${project.id}/gorevler/${task.id}`}
          emptyText={tasks.length === 0 ? "Bu projede henüz iş paketi yok." : "Bu süzgece uygun iş paketi yok."}
        />
      )}

      {view === "timeline" && <TaskTimeline projectId={project.id} tasks={visible} />}

      {view === "settings" && (
        <ProjectSettings
          key={project.updatedAt}
          project={project}
          options={options}
          busy={busy}
          act={async (task, success) => {
            const ok = await actProject(task, success);
            // Üyelik değişince erişim de değişebilir (ör. kendini çıkarma): yeniden yükle
            if (ok) void load();
            return ok;
          }}
        />
      )}
    </div>
  );
}
