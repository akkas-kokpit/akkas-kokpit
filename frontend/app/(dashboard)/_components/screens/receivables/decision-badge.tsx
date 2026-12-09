import { formatDateTime, OUTBOUND_LABELS, type Decision, type DecisionStatus, type FirmSummary } from "@/lib/receivables";
import { cn } from "@/lib/utils";

/** Mesaj kuralının sonucu: gidecek / bekliyor / gönderilmez … */
export const DECISION_TONES: Record<DecisionStatus, string> = {
  send: "bg-emerald-100 text-emerald-800",
  remind_today: "bg-sky-100 text-sky-800",
  waiting: "bg-sky-50 text-sky-800",
  no_message: "bg-muted text-muted-foreground",
  call: "bg-violet-100 text-violet-800",
  no_mobile: "bg-amber-100 text-amber-900",
  below: "bg-muted/60 text-muted-foreground",
  no_debt: "bg-muted/60 text-muted-foreground",
  replied: "bg-rose-100 text-rose-800",
  recent: "bg-teal-50 text-teal-800",
  check: "bg-amber-100 text-amber-900",
  stale: "bg-amber-100 text-amber-900",
  remind_wait: "bg-sky-100 text-sky-900",
  notice: "bg-orange-100 text-orange-900",
};

export function DecisionBadge({ decision, className }: { decision: Decision; className?: string }) {
  return (
    <span
      className={cn(
        "w-fit whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium",
        DECISION_TONES[decision.status],
        className,
      )}
    >
      {decision.label}
    </span>
  );
}

const OUTBOUND_TONES = {
  SENT: "text-muted-foreground",
  DELIVERED: "text-muted-foreground",
  READ: "text-sky-700",
  FAILED: "text-red-700",
} as const;

const OUTBOUND_ICONS = { SENT: "✓", DELIVERED: "✓✓", READ: "✓✓", FAILED: "!" } as const;

/** Son WhatsApp mesajının durumu: "✓✓ Okundu · 01.12.2026 14:05" */
export function LastMessageLine({ message }: { message: NonNullable<FirmSummary["lastMessage"]> }) {
  return (
    <span className={cn("text-xs", OUTBOUND_TONES[message.status])}>
      <span className="font-semibold">{OUTBOUND_ICONS[message.status]}</span> {OUTBOUND_LABELS[message.status]} ·{" "}
      {formatDateTime(message.sentAt)}
    </span>
  );
}
