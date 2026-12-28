import { cn } from "@/lib/utils";

/**
 * Bordrolama İşlemleri simgeleri: "Kokpit göstergesi".
 * Her bölüm bir kadran: çevresindeki halka o bölümün seçili aydaki ilerlemesini
 * gösterir (ör. onaylı puantaj oranı). Renkler tema değişkenlerinden gelir
 * (--primary simge, --chart-1 halka, --accent zemin), tema değişince değişir.
 */

export type PayrollTileKind =
  | "puantaj"
  | "toplu"
  | "banka"
  | "ekodeme"
  | "kidem"
  | "icra"
  | "ebildirge"
  | "rapor"
  | "muhasebe"
  | "parametre"
  | "ucret"
  | "engelli";

/** 24×24 çizgi simgeler */
const GLYPHS: Record<PayrollTileKind, string[]> = {
  puantaj: ["M4 6h16v14H4z", "M4 10h16", "M8 3v4M16 3v4", "M8.5 15l2.5 2.5 4.5-5"],
  toplu: ["M8 4h12v11H8z", "M4 8v12h12", "M11 8.5h6M11 11.5h4"],
  banka: ["M3 9l9-5 9 5", "M6 10v8M10 10v8M14 10v8M18 10v8", "M3 20.5h18"],
  ekodeme: ["M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5z", "M9 8h6M12 5v6", "M9 15h6"],
  kidem: ["M3 8h18v12H3z", "M9 8V5h6v3", "M3 13h18", "M11 12h2v2h-2z"],
  icra: ["M13.5 3.5l7 7", "M10 7l7 7", "M13.8 9.2L5 18", "M3 21h9"],
  ebildirge: ["M6 3h8l4 4v14H6z", "M14 3v4h4", "M12 18v-7", "M9 14l3-3 3 3"],
  rapor: ["M7 5h10v16H7z", "M9.5 3h5v4h-5z", "M12 11v6M9 14h6"],
  // Defter: iki sütun (borç / alacak)
  // Sürgüler: yıl yıl girilen bordro rakamları
  parametre: ["M4 7h16M4 12h16M4 17h16", "M8 5v4M15 10v4M10 15v4"],
  ucret: ["M3 6h18v13H3z", "M7 11.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0", "M6 16c.6-1.6 5.4-1.6 6 0", "M14.5 10.5H18M14.5 14H18"],
  muhasebe: ["M4 4h16v16H4z", "M12 4v16", "M6.5 8h3.5M6.5 11h3.5M14 8h3.5M14 11h3.5", "M6.5 16h11"],
  // Erişilebilirlik: baş, kol, tekerlek
  engelli: ["M10 5.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0", "M11.5 8v6h5l2 4", "M8 11h7", "M10.5 13.5a4.5 4.5 0 1 0 5.6 5.4"],
};

const RADIUS = 24;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * @param progress 0–1 arası doluluk; null ise halka boş durur (ilerlemesi olmayan bölüm)
 */
export function PayrollTileIcon({
  kind,
  progress = null,
  muted,
}: {
  kind: PayrollTileKind;
  progress?: number | null;
  muted?: boolean;
}) {
  const value = progress === null || Number.isNaN(progress) ? null : Math.min(1, Math.max(0, progress));
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn(
        "size-[4.5rem] transition-transform duration-200 group-hover:-translate-y-0.5 motion-reduce:transition-none",
        muted && "opacity-45 grayscale",
      )}
      aria-hidden
    >
      <circle cx="32" cy="32" r="30" fill="var(--accent)" />
      {/* Kadran çentikleri */}
      <path
        d="M32 3.5v3M60.5 32h-3M32 60.5v-3M3.5 32h3"
        stroke="var(--primary)"
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity="0.45"
      />
      {/* Halka: iz ve ilerleme */}
      <circle cx="32" cy="32" r={RADIUS} fill="none" stroke="var(--card)" strokeWidth="3.5" opacity="0.9" />
      {value !== null && value > 0 && (
        <circle
          cx="32"
          cy="32"
          r={RADIUS}
          fill="none"
          stroke="var(--chart-1)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${(CIRCUMFERENCE * value).toFixed(1)} ${CIRCUMFERENCE.toFixed(1)}`}
          transform="rotate(-90 32 32)"
          className="transition-[stroke-dasharray] duration-700 ease-out motion-reduce:transition-none"
        />
      )}
      <g
        transform="translate(17 17) scale(1.25)"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {GLYPHS[kind].map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}
