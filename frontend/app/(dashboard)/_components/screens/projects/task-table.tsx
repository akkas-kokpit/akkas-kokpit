"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, CornerDownRight, ListTodo, ListTree } from "lucide-react";

import { EmptyRow, Pagination, paginate, Th } from "@/components/data-table";
import { formatRelative, personName } from "@/lib/requests";
import { TASK_PRIORITIES, TASK_STATUSES, type TaskListItem } from "@/lib/projects";
import { cn } from "@/lib/utils";

import { DueChip, LabelChip, PriorityIcon, TaskStatusBadge } from "./project-ui";

const PAGE_SIZE = 25;

type SortKey = "code" | "title" | "status" | "priority" | "assignee" | "dueDate" | "lastActivityAt";

const STATUS_ORDER = Object.fromEntries(TASK_STATUSES.map((item, index) => [item.value, index]));
const PRIORITY_ORDER = Object.fromEntries(TASK_PRIORITIES.map((item, index) => [item.value, index]));

/**
 * Görevlerin tablo görünümü (sıralanabilir). Görevlerim sayfasında proje sütunu da görünür.
 */
export function TaskTable({
  tasks,
  hrefOf,
  showProject = false,
  projectOf,
  emptyText,
}: {
  tasks: TaskListItem[];
  hrefOf: (task: TaskListItem) => string;
  showProject?: boolean;
  projectOf?: (task: TaskListItem) => string;
  emptyText: string;
}) {
  const router = useRouter();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "lastActivityAt", desc: true });
  const [page, setPage] = useState(1);
  const [now] = useState(() => Date.now());

  const sorted = useMemo(() => {
    const value = (task: TaskListItem): string | number => {
      switch (sort.key) {
        case "code":
          return task.id;
        case "title":
          return task.title.toLocaleLowerCase("tr-TR");
        case "status":
          return STATUS_ORDER[task.status] ?? 0;
        case "priority":
          return PRIORITY_ORDER[task.priority] ?? 0;
        case "assignee":
          return task.assignee ? personName(task.assignee).toLocaleLowerCase("tr-TR") : "~";
        case "dueDate":
          return task.dueDate ?? "9999";
        case "lastActivityAt":
          return task.lastActivityAt;
      }
    };
    return [...tasks].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const result = x < y ? -1 : x > y ? 1 : 0;
      return sort.desc ? -result : result;
    });
  }, [tasks, sort]);

  const { pageRows, pageCount, currentPage, pageStart } = paginate(sorted, page, PAGE_SIZE);
  const columnCount = 7 + Number(showProject);

  function header(key: SortKey, label: string, className?: string) {
    const active = sort.key === key;
    return (
      <Th className={cn("bg-secondary/50 px-3 py-2.5", className)}>
        <button
          type="button"
          onClick={() => setSort({ key, desc: active ? !sort.desc : key === "lastActivityAt" || key === "priority" })}
          className={cn("inline-flex items-center gap-1 uppercase", active && "text-foreground")}
        >
          {label}
          {active && (sort.desc ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUp className="size-3" aria-hidden />)}
        </button>
      </Th>
    );
  }

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      {/* Telefon: alt alta satırlar */}
      <ul className="divide-y divide-secondary lg:hidden">
        {sorted.length === 0 ? (
          <li className="px-4 py-10 text-center text-sm text-muted-foreground">{emptyText}</li>
        ) : (
          pageRows.map((task) => (
            <li key={task.id}>
              <Link href={hrefOf(task)} className="flex flex-col gap-1.5 px-4 py-3 active:bg-secondary/60">
                <span className="flex items-start justify-between gap-2">
                  <span className="text-[13px] font-medium">
                    {task.hasUnseen && <span className="mr-1.5 inline-block size-2 rounded-full bg-sky-500" aria-label="Yeni hareket" />}
                    {task.title}
                  </span>
                  <TaskStatusBadge status={task.status} className="shrink-0" />
                </span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <span className="font-mono">{task.code}</span>
                  {showProject && projectOf && <span>· {projectOf(task)}</span>}
                  <PriorityIcon priority={task.priority} />
                  <DueChip task={task} />
                  <span>· {task.assignee ? personName(task.assignee) : "Atanmadı"}</span>
                </span>
              </Link>
            </li>
          ))
        )}
      </ul>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead className="text-left text-[11px] tracking-wide text-subtle uppercase">
            <tr>
              {header("code", "Kod", "pl-5")}
              {header("title", "İş paketi")}
              {showProject && <Th className="bg-secondary/50 px-3 py-2.5">Proje</Th>}
              {header("status", "Durum")}
              {header("priority", "Öncelik")}
              {header("assignee", "Atanan")}
              {header("dueDate", "Son tarih")}
              {header("lastActivityAt", "Son hareket", "pr-5")}
            </tr>
          </thead>
          <tbody className="divide-y divide-secondary">
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="px-6 py-10">
                  <div className="flex flex-col items-center gap-1.5 text-center">
                    <ListTodo className="size-7 text-muted-foreground" aria-hidden />
                    <p className="text-sm text-muted-foreground">{emptyText}</p>
                  </div>
                </td>
              </tr>
            ) : pageRows.length === 0 ? (
              <EmptyRow colSpan={columnCount}>İş paketi yok.</EmptyRow>
            ) : (
              pageRows.map((task) => (
                <tr
                  key={task.id}
                  onClick={() => router.push(hrefOf(task))}
                  className="cursor-pointer transition-colors hover:bg-secondary/60"
                >
                  <td className="px-3 py-2 pl-5 font-mono text-xs whitespace-nowrap text-muted-foreground">
                    {task.hasUnseen && (
                      <span className="mr-1.5 inline-block size-2 rounded-full bg-sky-500" title="Görmediğiniz bir hareket var" />
                    )}
                    {task.code}
                  </td>
                  <td className="max-w-[380px] px-3 py-2">
                    <Link
                      href={hrefOf(task)}
                      onClick={(event) => event.stopPropagation()}
                      className={cn(
                        "block truncate font-medium hover:text-primary hover:underline",
                        task.status === "CANCELLED" && "text-muted-foreground line-through",
                      )}
                    >
                      {task.title}
                    </Link>
                    {(task.parent || task.subtaskCount > 0) && (
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        {task.parent && (
                          <span className="inline-flex items-center gap-1" title="Üst iş paketi">
                            <CornerDownRight className="size-3" aria-hidden />
                            <span className="font-mono">{task.parent.code}</span>
                          </span>
                        )}
                        {task.subtaskCount > 0 && (
                          <span className="inline-flex items-center gap-1" title="Kapanan / toplam alt iş paketi">
                            <ListTree className="size-3" aria-hidden />
                            {task.subtaskDoneCount}/{task.subtaskCount}
                          </span>
                        )}
                      </span>
                    )}
                    {task.labels.length > 0 && (
                      <span className="mt-0.5 flex flex-wrap gap-1">
                        {task.labels.map((label) => (
                          <LabelChip key={label.id} label={label} />
                        ))}
                      </span>
                    )}
                  </td>
                  {showProject && projectOf && (
                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{projectOf(task)}</td>
                  )}
                  <td className="px-3 py-2">
                    <TaskStatusBadge status={task.status} />
                  </td>
                  <td className="px-3 py-2">
                    <PriorityIcon priority={task.priority} showLabel />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {task.assignee ? personName(task.assignee) : <span className="text-muted-foreground">Atanmadı</span>}
                  </td>
                  <td className="px-3 py-2">
                    {task.dueDate ? <DueChip task={task} /> : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2 pr-5 text-xs whitespace-nowrap text-muted-foreground">
                    {formatRelative(task.lastActivityAt, now)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {sorted.length > PAGE_SIZE && (
        <Pagination
          page={currentPage}
          pageCount={pageCount}
          from={pageStart + 1}
          to={pageStart + pageRows.length}
          total={sorted.length}
          unit="iş paketi"
          onChange={setPage}
        />
      )}
    </section>
  );
}
