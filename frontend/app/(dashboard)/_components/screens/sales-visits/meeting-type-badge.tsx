import { MapPin, Phone, Video } from "lucide-react";

import { MEETING_TYPE_LABELS, type SalesVisit } from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

/** Ziyaretin görüşme şekli: "Yüz yüze", "Online" ya da "Telefon". Boşsa hiçbir şey göstermez. */
export function MeetingTypeBadge({
  meetingType,
}: {
  meetingType: SalesVisit["meetingType"];
}) {
  if (!meetingType) return null;
  const Icon =
    meetingType === "ONLINE" ? Video : meetingType === "PHONE" ? Phone : MapPin;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium",
        meetingType === "ONLINE"
          ? "bg-sky-500/15 text-sky-700 dark:text-sky-400"
          : meetingType === "PHONE"
            ? "bg-violet-500/15 text-violet-700 dark:text-violet-400"
            : "bg-secondary text-muted-foreground",
      )}
    >
      <Icon className="size-3" aria-hidden />
      {MEETING_TYPE_LABELS[meetingType]}
    </span>
  );
}
