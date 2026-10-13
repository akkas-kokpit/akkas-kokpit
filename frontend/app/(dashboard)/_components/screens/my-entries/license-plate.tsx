interface LicensePlateProps {
  plate: string | null;
  model?: string;
}

export function LicensePlate({ plate, model }: LicensePlateProps) {
  if (!plate) {
    return (
      <div
        role="img"
        aria-label="Atanmış araç yok"
        className="flex h-14 w-[240px] items-center justify-center rounded-lg border-2 border-dashed border-ring text-sm text-muted-foreground sm:h-[68px] sm:w-[280px]"
      >
        Araç atanmamış
      </div>
    );
  }

  return (
    <figure className="flex flex-col items-start gap-2 sm:items-end">
      <div
        role="img"
        aria-label={`Plaka ${plate}`}
        className="flex h-14 overflow-hidden rounded-lg border-[3px] border-[#1b1b1d] bg-[#f3f3ef] shadow-[inset_0_0_0_2px_#f3f3ef,inset_0_0_0_3px_#1b1b1d] sm:h-[68px]"
      >
        <span className="flex w-8 flex-col items-center justify-end bg-[#1f4aa8] pb-1.5 text-[11px] font-bold text-white sm:w-9">
          TR
        </span>
        <span className="flex items-center px-4 font-mono text-[26px] font-semibold tracking-[0.08em] whitespace-nowrap text-[#111113] sm:px-5 sm:text-[34px]">
          {plate}
        </span>
      </div>
      {model && (
        <figcaption className="text-sm text-muted-foreground">
          {model}
        </figcaption>
      )}
    </figure>
  );
}
