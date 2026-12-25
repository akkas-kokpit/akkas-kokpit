import { cn } from "@/lib/utils";

import "./season.css";

/** Rakamların orta çizgileri (her biri 100 x 140'lık kutuda) */
const TWO = "M12 42C12 18 28 6 50 6C74 6 88 20 88 42C88 62 74 76 58 91L12 134H90";
const ZERO = "M50 6C78 6 90 32 90 70C90 108 78 134 50 134C22 134 10 108 10 70C10 32 22 6 50 6Z";
const SEVEN = "M12 6H90L40 134";
const DIGITS = [TWO, ZERO, TWO, SEVEN];
const ADVANCE = 122;

/** Tabelanın çevresinde yanıp sönen yıldızlar: x, y, boy, gecikme (sn) */
const SPARKLES = [
  [-16, 18, 9, 0],
  [112, -10, 7, 1.1],
  [232, 152, 6, 2.3],
  [352, -12, 9, 1.7],
  [484, 44, 10, 0.6],
  [462, 122, 6, 2.8],
] as const;

/**
 * Işıklı "2027" tabelası: rakamlar sırayla yanar, ampuller dönüşümlü parlar,
 * üstlerinden altın bir parıltı geçer. Renkler Kokpit'in turkuazı.
 */
export function NewYearSign({
  caption,
  className,
}: {
  /** Rakamların üstündeki yazı; dar yerlerde verilmez */
  caption?: string;
  className?: string;
}) {
  return (
    <div className={cn("pointer-events-none", className)}>
      {caption && (
        <p className="season-caption mb-3 text-center text-lg font-semibold tracking-wide lg:text-2xl">
          {caption}
        </p>
      )}
      <svg
        viewBox="-26 -22 520 184"
        role="img"
        aria-label="2027"
        className="block h-auto w-full overflow-visible"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {DIGITS.map((d, i) => (
          <g key={i} transform={`translate(${i * ADVANCE} 0)`}>
            {/* Sönük gövde: ışık yanmadan önce de rakam okunur */}
            <path d={d} stroke="#155c6d" strokeWidth="21" />
            <path d={d} stroke="#0a3540" strokeWidth="16" />

            <g className="season-digit" style={{ animationDelay: `${0.3 + i * 0.4}s` }}>
              <path d={d} stroke="#3cc3df" strokeWidth="15" className="season-glow" />
              <path d={d} stroke="#2596ab" strokeWidth="13" opacity="0.55" />
              {/* Ampuller: iki takım, dönüşümlü parlar */}
              <path d={d} stroke="#6ad6f0" strokeWidth="8" strokeDasharray="0 26" className="season-bulbs" />
              <path
                d={d}
                stroke="#e9fbff"
                strokeWidth="8"
                strokeDasharray="0 26"
                strokeDashoffset="-13"
                className="season-bulbs"
                style={{ animationDelay: "-0.9s" }}
              />
              {/* Rakamın üstünden geçen altın parıltı */}
              <path
                d={d}
                pathLength={100}
                stroke="#ffdf9e"
                strokeWidth="6"
                strokeDasharray="9 91"
                className="season-chase"
                style={{ animationDelay: `${i * 0.45}s` }}
              />
            </g>
          </g>
        ))}

        {SPARKLES.map(([x, y, size, delay]) => (
          <path
            key={`${x}-${y}`}
            d={`M${x} ${y - size}Q${x} ${y} ${x + size} ${y}Q${x} ${y} ${x} ${y + size}Q${x} ${y} ${x - size} ${y}Q${x} ${y} ${x} ${y - size}Z`}
            fill="#ffe7b5"
            className="season-sparkle"
            style={{ animationDelay: `${delay}s` }}
          />
        ))}
      </svg>
    </div>
  );
}
