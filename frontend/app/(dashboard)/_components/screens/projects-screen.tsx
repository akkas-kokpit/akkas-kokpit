"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, CircleAlert, FolderKanban, ListTodo, Plus, Search, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  fetchProjectOptions,
  fetchProjects,
  PROJECTS_CHANGED_EVENT,
  ROLE_LABELS,
  type ProjectListItem,
  type ProjectOptions,
} from "@/lib/projects";
import { cn } from "@/lib/utils";

import { NewProjectPanel } from "./projects/new-project-panel";

type Filter = "active" | "archived";

/**
 * Projeler: kişinin üyesi olduğu projeler (tek tek ya da ekibi üzerinden).
 * "Tüm projeleri yönet" yetkisi olan bütün projeleri görür.
 */
export function ProjectsScreen() {
  const router = useRouter();

  const [projects, setProjects] = useState<ProjectListItem[] | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [canAdmin, setCanAdmin] = useState(false);
  const [options, setOptions] = useState<ProjectOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("active");
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchProjects();
      setProjects(data.projects);
      setCanCreate(data.canCreate);
      setCanAdmin(data.canAdmin);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Projeler yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(PROJECTS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, reload);
  }, [load]);

  function openNew() {
    setShowNew(true);
    if (!options) {
      fetchProjectOptions()
        .then(setOptions)
        .catch(() => setOptions({ people: [], teams: [] }));
    }
  }

  const all = useMemo(() => projects ?? [], [projects]);
  const archivedCount = all.filter((project) => project.status === "ARCHIVED").length;

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return all
      .filter((project) => (filter === "active" ? project.status === "ACTIVE" : project.status === "ARCHIVED"))
      .filter((project) =>
        !q ? true : `${project.key} ${project.name} ${project.description ?? ""}`.toLocaleLowerCase("tr-TR").includes(q),
      );
  }, [all, filter, query]);

  return (
    <div className="flex flex-col gap-6">
      {showNew && options && (
        <NewProjectPanel
          options={options}
          onClose={() => setShowNew(false)}
          onCreated={(project) => router.push(`/projeler/${project.id}`)}
        />
      )}

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Projeler</h1>
          <p className="text-sm text-muted-foreground">
            {canAdmin ? "Şirketteki bütün projeler." : "Üyesi olduğunuz projeler."} İş paketlerini panodan takip edin.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/gorevlerim"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-input bg-background px-3.5 text-sm font-medium hover:bg-secondary"
          >
            <ListTodo className="size-4" aria-hidden />
            İş Paketlerim
          </Link>
          {canCreate && (
            <Button className="h-10 px-4 font-semibold" onClick={openNew}>
              <Plus aria-hidden />
              Yeni proje
            </Button>
          )}
        </div>
      </header>

      {error && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Projeler" className="flex gap-1 rounded-lg bg-secondary/60 p-1">
          {(
            [
              { value: "active", label: "Aktif" },
              { value: "archived", label: `Arşiv${archivedCount ? ` (${archivedCount})` : ""}` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={filter === tab.value}
              onClick={() => setFilter(tab.value)}
              className={cn(
                "h-8 rounded-md px-3 text-[13px] font-medium transition-colors",
                filter === tab.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-64">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <span className="sr-only">Proje ara</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Proje ara…"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
      </div>

      {!projects ? (
        <p className="py-16 text-center text-sm text-muted-foreground">Yükleniyor…</p>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card px-4 py-16 text-center">
          {filter === "archived" ? (
            <Archive className="size-8 text-muted-foreground" aria-hidden />
          ) : (
            <FolderKanban className="size-8 text-muted-foreground" aria-hidden />
          )}
          <p className="text-sm text-muted-foreground">
            {query
              ? "Aramaya uygun proje yok."
              : filter === "archived"
                ? "Arşivde proje yok."
                : canCreate
                  ? "Henüz bir projeniz yok. “Yeni proje” ile başlayabilirsiniz."
                  : "Henüz bir projeye eklenmediniz. Proje yöneticisi sizi eklediğinde burada görünür."}
          </p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((project) => {
            const total = project.openTaskCount + project.doneTaskCount;
            const percent = total === 0 ? 0 : Math.round((project.doneTaskCount / total) * 100);
            return (
              <li key={project.id}>
                <Link
                  href={`/projeler/${project.id}`}
                  className="flex h-full flex-col gap-3 rounded-2xl border border-border bg-card p-4 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300">
                      {project.key.slice(0, 4)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-semibold">{project.name}</span>
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="font-mono">{project.key}</span>
                        {project.myRole && <span>· {ROLE_LABELS[project.myRole]}</span>}
                        <span className="inline-flex items-center gap-1">
                          · <Users className="size-3" aria-hidden /> {project.memberCount}
                        </span>
                      </span>
                    </span>
                  </div>

                  {project.description && (
                    <p className="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{project.description}</p>
                  )}

                  <div className="mt-auto flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {project.openTaskCount} açık · {project.doneTaskCount} tamamlandı
                      </span>
                      {project.myOpenTaskCount > 0 && (
                        <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                          Bende {project.myOpenTaskCount}
                        </span>
                      )}
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Tamamlanma"
                      aria-valuenow={percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 overflow-hidden rounded-full bg-secondary"
                    >
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
