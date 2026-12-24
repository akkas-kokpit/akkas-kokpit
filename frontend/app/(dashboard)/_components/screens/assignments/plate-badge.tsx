import { cn } from "@/lib/utils";

/** Türk plakası görünümünde etiket: solda mavi şerit, açık zemin */
export function PlateBadge({
  plate,
  size = "md",
  className,
}: {
  plate: string;
  /** sm: sıkışık tablolar için */
  size?: "md" | "sm";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-stretch overflow-hidden rounded-[4px] border border-black/20 bg-[#F4F4F5] text-[#0E0E10]",
        size === "sm" ? "h-5" : "h-6",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("shrink-0 bg-[#1E4FD8]", size === "sm" ? "w-1" : "w-1.5")}
      />
      <span
        className={cn(
          "flex items-center font-mono font-semibold whitespace-nowrap",
          size === "sm"
            ? "px-1 text-[11px] tracking-[0.03em]"
            : "px-1.5 text-xs tracking-[0.06em]",
        )}
      >
        {plate}
      </span>
    </span>
  );
}
