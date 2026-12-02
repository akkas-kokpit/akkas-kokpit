import { MessageCircle } from "lucide-react";

import { formatDate, type FirmSummary } from "@/lib/receivables";
import { cn } from "@/lib/utils";

/**
 * "WhatsApp'tan döndü" etiketi: firmanın son WhatsApp cevabı ve tarihi.
 * Yanıtlanmamış (işlenmemiş) cevap koyu yeşil, işlenmiş olan açık.
 */
export function ReplyTag({ reply, className }: { reply: FirmSummary["lastReply"]; className?: string }) {
  if (!reply) return null;
  const text = reply.text ? `“${reply.text}”` : "cevap verdi";
  return (
    <span
      title={`WhatsApp'tan döndü: ${reply.text ?? ""} · ${formatDate(reply.at.slice(0, 10))}${reply.handled ? "" : " · henüz yanıtlanmadı"}`}
      className={cn(
        "inline-flex max-w-full items-center gap-1 truncate rounded-full px-1.5 py-px text-[10px] font-medium",
        reply.handled ? "bg-emerald-50 text-emerald-700" : "bg-emerald-600 text-white",
        className,
      )}
    >
      <MessageCircle className="size-3 shrink-0" aria-hidden />
      <span className="truncate">
        {text} · {formatDate(reply.at.slice(0, 10)).slice(0, 5)}
      </span>
    </span>
  );
}
