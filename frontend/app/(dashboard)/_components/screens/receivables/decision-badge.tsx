import type { Decision, DecisionStatus } from "@/lib/receivables";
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
