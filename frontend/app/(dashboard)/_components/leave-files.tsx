"use client";

import { Paperclip } from "lucide-react";

import { cn } from "@/lib/utils";
import type { LeaveListItem } from "@/lib/my-teams";

/** İzne eklenmiş belgelerin (sağlık raporu vb.) bağlantıları */
export function LeaveFiles({
  leave,
  compact = false,
}: {
  leave: Pick<LeaveListItem, "attachments">;
  compact?: boolean;
}) {
  const files = leave.attachments ?? [];
  if (files.length === 0) return null;

  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {files.map((file) => (
        <a
          key={file.id}
          href={file.url}
          target="_blank"
          rel="noreferrer"
          title={file.fileName}
          className={cn(
            "inline-flex max-w-[180px] items-center gap-1 rounded-md border border-border bg-card px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300",
            compact && "max-w-[120px]",
          )}
        >
          <Paperclip className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{compact ? "Belge" : file.fileName}</span>
        </a>
      ))}
    </span>
  );
}
