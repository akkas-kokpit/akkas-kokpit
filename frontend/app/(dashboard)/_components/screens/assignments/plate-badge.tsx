import { cn } from "@/lib/utils";

/** Türk plakası görünümünde etiket: solda mavi şerit, açık zemin */
export function PlateBadge({
  plate,
  className,
}: {
  plate: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-stretch overflow-hidden rounded-[4px] border border-black/20 bg-[#F4F4F5] text-[#0E0E10]",
        className,
      )}
    >
      <span aria-hidden className="w-1.5 shrink-0 bg-[#1E4FD8]" />
      <span className="flex items-center px-1.5 font-mono text-xs font-semibold tracking-[0.06em] whitespace-nowrap">
        {plate}
      </span>
    </span>
  );
}
