"use client";

import { useState, type DragEvent } from "react";
import Link from "next/link";
import { CornerDownRight, ListTree, MessageSquare, Paperclip, Plus } from "lucide-react";

import { personName } from "@/lib/requests";
import {
  TASK_STATUS_STYLES,
  TASK_STATUSES,
  type TaskListItem,
  type TaskStatus,
} from "@/lib/projects";
import { cn } from "@/lib/utils";

import { Avatar, DueChip, LabelChip, PriorityIcon } from "./project-ui";

/** Sürüklenen görevin bırakılacağı yer: sütun ve sütundaki sıra */
type DropTarget = { status: TaskStatus; index: number };

/**
 * Kanban panosu. Kartlar sürükle-bırak ile sütunlar arasında ve sütun içinde
 * taşınır (fare ile). Telefonda karta dokununca görev açılır, durum oradan değişir.
 */
export function TaskBoard({
  projectId,
  tasks,
  statuses,
  canEdit,
  onMove,
  onAdd,
}: {
  projectId: number;
  tasks: TaskListItem[];
  /** Gösterilecek sütunlar (İptal isteğe bağlı) */
  statuses: TaskStatus[];
  canEdit: boolean;
  /** Görev taşındı: yeni sütun ve hangi görevin altına bırakıldığı (null: en üst) */
  onMove: (task: TaskListItem, status: TaskStatus, afterTaskId: number | null) => void;
  onAdd: (status: TaskStatus) => void;
}) {
  const [dragging, setDragging] = useState<TaskListItem | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);

  const columns = TASK_STATUSES.filter((item) => statuses.includes(item.value)).map((item) => ({
    ...item,
    tasks: tasks
      .filter((task) => task.status === item.value)
      .sort((a, b) => a.position - b.position || a.id - b.id),
  }));

  function onDragOver(event: DragEvent<HTMLElement>, status: TaskStatus, list: TaskListItem[]) {
    if (!dragging) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    // Fare hangi kartın orta çizgisinin üstündeyse onun önüne bırakılır
    const cards = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-task-card]")];
    let index = cards.length;
    for (let i = 0; i < cards.length; i += 1) {
      const rect = cards[i]!.getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) {
        index = i;
        break;
      }
    }
    // Sürüklenen kartın kendisi sayılmaz
    const draggedIndex = list.findIndex((task) => task.id === dragging.id);
    if (draggedIndex !== -1 && index > draggedIndex) index -= 1;

    if (target?.status !== status || target.index !== index) setTarget({ status, index });
  }

  function onDrop(event: DragEvent<HTMLElement>, status: TaskStatus, list: TaskListItem[]) {
    event.preventDefault();
    const task = dragging;
    const drop = target;
    setDragging(null);
    setTarget(null);
    if (!task || !drop || drop.status !== status) return;

    const others = list.filter((item) => item.id !== task.id);
    const afterTaskId = drop.index > 0 ? (others[drop.index - 1]?.id ?? null) : null;

    // Yeri değişmediyse bir şey yapma
    const currentIndex = list.findIndex((item) => item.id === task.id);
    if (task.status === status && currentIndex === drop.index) return;

    onMove(task, status, afterTaskId);
  }

  return (
    // Sütunlar ekranı doldurur (her biri 260-460px). Çok geniş ekranda pano
    // ortalanır; dar ekranda yana kayar (safe: taşan kısım kesilmez).
    <div className="flex justify-center-safe gap-3 overflow-x-auto pb-3 [scrollbar-width:thin]">
      {columns.map((column) => {
        const isTarget = target?.status === column.value;
        const others = dragging ? column.tasks.filter((task) => task.id !== dragging.id) : column.tasks;

        return (
          <section
            key={column.value}
            aria-label={`${column.label} (${column.tasks.length})`}
            onDragOver={(event) => onDragOver(event, column.value, column.tasks)}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) setTarget(null);
            }}
            onDrop={(event) => onDrop(event, column.value, column.tasks)}
            className={cn(
              "flex min-w-[260px] max-w-[460px] flex-1 basis-0 flex-col rounded-2xl border bg-secondary/40 transition-colors",
              isTarget ? "border-teal-500/60 bg-teal-500/5" : "border-border",
            )}
          >
            <header className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
              <h3 className="flex items-center gap-2 text-[13px] font-semibold">
                <span aria-hidden className={cn("size-2 rounded-full", TASK_STATUS_STYLES[column.value].dot)} />
                {column.label}
                <span className="rounded-full bg-card px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">
                  {column.tasks.length}
                </span>
              </h3>
              {canEdit && column.value !== "CANCELLED" && (
                <button
                  type="button"
                  onClick={() => onAdd(column.value)}
                  aria-label={`${column.label} sütununa iş paketi ekle`}
                  className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground"
                >
                  <Plus className="size-4" aria-hidden />
                </button>
              )}
            </header>

            <ol className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
              {column.tasks.length === 0 && !isTarget && (
                <li className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                  {canEdit ? "İş paketi yok. Buraya sürükleyin." : "İş paketi yok."}
                </li>
              )}
              {column.tasks.map((task) => {
                const othersIndex = others.findIndex((item) => item.id === task.id);
                const showLineBefore = isTarget && othersIndex !== -1 && target.index === othersIndex;
                return (
                  <li key={task.id} className="flex flex-col gap-2">
                    {showLineBefore && <DropLine />}
                    <TaskCard
                      projectId={projectId}
                      task={task}
                      draggable={canEdit}
                      isDragging={dragging?.id === task.id}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", task.code);
                        setDragging(task);
                      }}
                      onDragEnd={() => {
                        setDragging(null);
                        setTarget(null);
                      }}
                    />
                  </li>
                );
              })}
              {isTarget && target.index >= others.length && <DropLine />}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

function DropLine() {
  return <span aria-hidden className="block h-1 rounded-full bg-teal-500" />;
}

function TaskCard({
  projectId,
  task,
  draggable,
  isDragging,
  onDragStart,
  onDragEnd,
}: {
  projectId: number;
  task: TaskListItem;
  draggable: boolean;
  isDragging: boolean;
  onDragStart: (event: DragEvent<HTMLAnchorElement>) => void;
  onDragEnd: () => void;
}) {
  return (
    <Link
      data-task-card
      href={`/projeler/${projectId}/gorevler/${task.id}`}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "relative flex flex-col gap-2 rounded-xl border border-border bg-card p-3 text-left shadow-xs transition hover:border-teal-500/50 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        draggable && "cursor-grab active:cursor-grabbing",
        isDragging && "opacity-40",
      )}
    >
      {task.hasUnseen && (
        <span className="absolute top-2.5 right-2.5 size-2 rounded-full bg-sky-500" title="Görmediğiniz bir hareket var">
          <span className="sr-only">Yeni hareket</span>
        </span>
      )}
      {task.parent && (
        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" title="Üst iş paketi">
          <CornerDownRight className="size-3" aria-hidden />
          <span className="font-mono">{task.parent.code}</span>
        </span>
      )}
      {task.labels.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {task.labels.map((label) => (
            <LabelChip key={label.id} label={label} />
          ))}
        </span>
      )}
      <span className={cn("pr-3 text-[13px] leading-snug font-medium", task.status === "CANCELLED" && "text-muted-foreground line-through")}>
        {task.title}
      </span>
      <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-mono">{task.code}</span>
        <PriorityIcon priority={task.priority} />
        <DueChip task={task} />
        {task.subtaskCount > 0 && (
          <span className="inline-flex items-center gap-0.5" title="Kapanan / toplam alt iş paketi">
            <ListTree className="size-3" aria-hidden />
            {task.subtaskDoneCount}/{task.subtaskCount}
          </span>
        )}
        {task.commentCount > 0 && (
          <span className="inline-flex items-center gap-0.5">
            <MessageSquare className="size-3" aria-hidden />
            {task.commentCount}
          </span>
        )}
        {task.attachmentCount > 0 && (
          <span className="inline-flex items-center gap-0.5">
            <Paperclip className="size-3" aria-hidden />
            {task.attachmentCount}
          </span>
        )}
        <span className="ml-auto" title={task.assignee ? personName(task.assignee) : "Atanmadı"}>
          {task.assignee ? (
            <Avatar person={task.assignee} size="sm" />
          ) : (
            <span className="flex size-6 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 text-[10px]">
              ?
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
