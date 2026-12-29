"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Inbox, ListTodo, MessageSquare, Paperclip } from "lucide-react";

import { EmptyRow, Pagination, paginate, Th } from "@/components/data-table";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/projects";
import { formatRelative, personName } from "@/lib/requests";
import { cn } from "@/lib/utils";
import { workTaskPath, type WorkTaskListItem } from "@/lib/work-tasks";

import { DueChip, PriorityIcon, TaskStatusBadge } from "../projects/project-ui";

const PAGE_SIZE = 25;

type SortKey = "code" | "title" | "assignee" | "status" | "priority" | "person" | "dueDate" | "lastActivityAt";

const STATUS_ORDER = Object.fromEntries(TASK_STATUSES.map((item, index) => [item.value, index]));
const PRIORITY_ORDER = Object.fromEntries(TASK_PRIORITIES.map((item, index) => [item.value, index]));

/**
 * Görev listesi. "person" sütunu Bana atananlar'da görevi atayanı,
 * Atadıklarım'da görevin atandığı kişiyi gösterir. "both" (Tüm görevler):
 * görevin atandığı kişi ayrı "Kişi" sütununda, "person" sütunu atayan.
 */
export function WorkTaskTable({
  tasks,
  personColumn,
  emptyText,
}: {
  tasks: WorkTaskListItem[];
  personColumn: "assignee" | "createdBy" | "both";
  emptyText: string;
}) {
  const router = useRouter();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "dueDate", desc: false });
  const [page, setPage] = useState(1);
  const [now] = useState(() => Date.now());

  const showAssignee = personColumn === "both";
  const personOf = (task: WorkTaskListItem) => (personColumn === "assignee" ? task.assignee : task.createdBy);
  const personLabel = personColumn === "assignee" ? "Atanan" : "Atayan";

  const sorted = useMemo(() => {
    const value = (task: WorkTaskListItem): string | number => {
      switch (sort.key) {
        case "code":
          return task.id;
        case "title":
          return task.title.toLocaleLowerCase("tr-TR");
        case "assignee":
          return personName(task.assignee).toLocaleLowerCase("tr-TR");
        case "status":
          return STATUS_ORDER[task.status] ?? 0;
        case "priority":
          return PRIORITY_ORDER[task.priority] ?? 0;
        case "person":
          return personName(personColumn === "assignee" ? task.assignee : task.createdBy).toLocaleLowerCase("tr-TR");
        case "dueDate":
          // Son tarihsizler en sonda
          return task.dueDate ?? (sort.desc ? "" : "9999-12-31");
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
  }, [tasks, sort, personColumn]);

  const { pageRows, pageCount, currentPage, pageStart } = paginate(sorted, page, PAGE_SIZE);
  const columnCount = showAssignee ? 8 : 7;

  function header(key: SortKey, label: string, className?: string) {
    const active = sort.key === key;
    return (
      <Th className={cn("bg-secondary px-2 py-1.5", className)}>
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
    <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
      {/* Telefon: alt alta satırlar */}
      <ul className="divide-y divide-secondary lg:hidden">
        {sorted.length === 0 ? (
          <li className="px-4 py-10 text-center text-sm text-muted-foreground">{emptyText}</li>
        ) : (
          pageRows.map((task) => (
            <li key={task.id}>
              <Link href={workTaskPath(task.id)} className="flex flex-col gap-1.5 px-4 py-3 active:bg-secondary/60">
                <span className="flex items-start justify-between gap-2">
                  <span className="text-[13px] font-medium">
                    {task.hasUnseen && <span className="mr-1.5 inline-block size-2 rounded-full bg-sky-500" aria-label="Yeni hareket" />}
                    {task.title}
                  </span>
                  <TaskStatusBadge status={task.status} className="shrink-0" />
                </span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <span className="font-mono">{task.code}</span>
                  {task.request && <RequestTag number={task.request.number} />}
                  <PriorityIcon priority={task.priority} />
                  <DueChip task={task} />
                  {showAssignee && <span>· Kişi: {personName(task.assignee)}</span>}
                  <span>
                    · {personLabel}: {personName(personOf(task))}
                  </span>
                </span>
              </Link>
            </li>
          ))
        )}
      </ul>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[760px] text-xs">
          <thead className="text-left text-[10px] tracking-wide text-subtle uppercase">
            <tr>
              {header("code", "Kod", "pl-3")}
              {header("title", "Görev")}
              {showAssignee && header("assignee", "Kişi")}
              {header("status", "Durum")}
              {header("priority", "Öncelik")}
              {header("person", personLabel)}
              {header("dueDate", "Son tarih")}
              {header("lastActivityAt", "Son hareket", "pr-3")}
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
              <EmptyRow colSpan={columnCount}>Görev yok.</EmptyRow>
            ) : (
              pageRows.map((task) => (
                <tr
                  key={task.id}
                  onClick={() => router.push(workTaskPath(task.id))}
                  className="cursor-pointer transition-colors hover:bg-secondary/60"
                >
                  <td className="px-2 py-1 pl-3 font-mono text-[11px] whitespace-nowrap text-muted-foreground">
                    {task.hasUnseen && (
                      <span className="mr-1.5 inline-block size-2 rounded-full bg-sky-500" title="Görmediğiniz bir hareket var" />
                    )}
                    {task.code}
                  </td>
                  <td className="max-w-[420px] px-2 py-1">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Link
                        href={workTaskPath(task.id)}
                        onClick={(event) => event.stopPropagation()}
                        className={cn(
                          "block truncate font-medium hover:text-primary hover:underline",
                          task.status === "CANCELLED" && "text-muted-foreground line-through",
                        )}
                      >
                        {task.title}
                      </Link>
                      {task.request && <RequestTag number={task.request.number} />}
                    </span>
                    {(task.commentCount > 0 || task.attachmentCount > 0) && (
                      <span className="flex items-center gap-2 text-[10px] text-muted-foreground">
                        {task.commentCount > 0 && (
                          <span className="inline-flex items-center gap-1" title="Yorum">
                            <MessageSquare className="size-3" aria-hidden />
                            {task.commentCount}
                          </span>
                        )}
                        {task.attachmentCount > 0 && (
                          <span className="inline-flex items-center gap-1" title="Dosya">
                            <Paperclip className="size-3" aria-hidden />
                            {task.attachmentCount}
                          </span>
                        )}
                      </span>
                    )}
                  </td>
                  {showAssignee && <td className="px-2 py-1 whitespace-nowrap">{personName(task.assignee)}</td>}
                  <td className="px-2 py-1">
                    <TaskStatusBadge status={task.status} className="px-1.5 py-0 text-[10px]" />
                  </td>
                  <td className="px-2 py-1">
                    <PriorityIcon priority={task.priority} showLabel />
                  </td>
                  <td className="px-2 py-1 whitespace-nowrap">{personName(personOf(task))}</td>
                  <td className="px-2 py-1">
                    {task.dueDate ? <DueChip task={task} className="px-1 py-0 text-[10px]" /> : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-2 py-1 pr-3 text-[11px] whitespace-nowrap text-muted-foreground">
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
          unit="görev"
          onChange={setPage}
        />
      )}
    </section>
  );
}

/** Yazılım talebinden gelen görev işareti */
function RequestTag({ number }: { number: string }) {
  return (
    <span
      title={`Yazılım talebinden: ${number}`}
      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-border px-1 text-[10px] leading-4 font-medium text-muted-foreground"
    >
      <Inbox className="size-3" aria-hidden />
      Talep
    </span>
  );
}
