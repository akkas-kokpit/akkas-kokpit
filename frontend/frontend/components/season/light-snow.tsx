import { cn } from "@/lib/utils";

import "./season.css";

/** Sabit dizi: her çizimde aynı yerde olsunlar (left %, boyut px, süre sn, gecikme sn) */
const FLAKES = [
  [6, 3, 19, 2],
  [17, 2, 24, 13],
  [28, 3, 21, 8],
  [39, 2, 27, 20],
  [50, 4, 18, 5],
  [61, 2, 23, 16],
  [70, 3, 26, 1],
  [79, 2, 20, 11],
  [88, 3, 25, 18],
  [95, 2, 22, 6],
] as const;

/** Sol menüdeki seyrek kar: yazıların arkasında kalır, tıklamayı engellemez */
export function LightSnow({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute overflow-hidden", className)}
    >
      {FLAKES.map(([left, size, duration, delay]) => (
        <span
          key={left}
          className="season-flake"
          style={{
            left: `${left}%`,
            width: size,
            height: size,
            opacity: 0.2 + size * 0.1,
            animationDuration: `${duration}s`,
            animationDelay: `-${delay}s`,
          }}
        />
      ))}
    </div>
  );
}
