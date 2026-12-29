interface LicensePlateProps {
  plate: string | null;
  model?: string;
  /** Plaka yokken kutuda yazan (varsayılan: "Araç atanmamış") */
  emptyLabel?: string;
}

export function LicensePlate({
  plate,
  model,
  emptyLabel = "Araç atanmamış",
}: LicensePlateProps) {
  if (!plate) {
    return (
      <div
        role="img"
        aria-label={emptyLabel}
        className="flex h-11 w-[190px] items-center justify-center rounded-md border-2 border-dashed border-ring text-sm text-muted-foreground sm:h-12 sm:w-[210px] md:w-40"
      >
        {emptyLabel}
      </div>
    );
  }

  return (
    <figure className="flex flex-col items-start gap-1 sm:items-end">
      <div
        role="img"
        aria-label={`Plaka ${plate}`}
        className="flex h-11 overflow-hidden rounded-md border-2 border-[#1b1b1d] bg-[#f3f3ef] shadow-[inset_0_0_0_1.5px_#f3f3ef,inset_0_0_0_2.5px_#1b1b1d] sm:h-12"
      >
        <span className="flex w-6 flex-col items-center justify-end bg-[#1f4aa8] pb-1 text-[9px] font-bold text-white sm:w-7 sm:text-[10px]">
          TR
        </span>
        <span className="flex items-center px-3 font-mono text-[20px] font-semibold tracking-[0.08em] whitespace-nowrap text-[#111113] sm:px-3.5 sm:text-[24px] md:text-lg">
          {plate}
        </span>
      </div>
      {model && (
        <figcaption className="text-xs text-muted-foreground">{model}</figcaption>
      )}
    </figure>
  );
}