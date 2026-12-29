import type { CSSProperties } from "react";

import "./birthday.css";

export const BALLOON_COLORS = ["#ffdf9e", "#6ad6f0", "#ffffff", "#f2a58e"];

export function Balloon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 84 180" aria-hidden="true" className="birthday-balloon">
      <path d="M42 102C34 126 52 146 42 180" fill="none" stroke="#d4f1f8" strokeWidth="1.5" />
      <path d="M42 96L34 108H50Z" fill={color} />
      <ellipse cx="42" cy="50" rx="39" ry="49" fill={color} />
      <path
        d="M20 38C22 24 30 16 38 14"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.75"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Banttaki balonlar: sağdan ve üstten uzaklık (px), renk */
const BAND_BALLOONS: [right: number, top: number, color: number][] = [
  [350, 62, 0],
  [286, 26, 1],
  [222, 74, 2],
  [160, 22, 3],
  [96, 66, 0],
  [34, 30, 1],
];

const FLAGS = Array.from({ length: 60 }, (_, index) => index);

/** Ana sayfa bandının doğum günü zemini: flamalar ve balonlar */
export function BirthdayBand() {
  return (
    <div aria-hidden="true" className="birthday-band">
      <svg viewBox="0 0 2400 60" className="birthday-flags">
        {FLAGS.map((index) => {
          // Sekiz flamada bir sarkan ip
          const sag = (at: number) => 4 + 12 * (1 - ((at % 8) / 4 - 1) ** 2);
          const x = index * 40;
          return (
            <path
              key={index}
              d={`M${x} ${sag(index)}L${x + 40} ${sag(index + 1)}L${x + 20} ${sag(index + 0.5) + 30}Z`}
              fill={BALLOON_COLORS[index % 4]}
            />
          );
        })}
      </svg>
      {BAND_BALLOONS.map(([right, top, color], index) => (
        <span
          key={right}
          className="birthday-band-balloon"
          style={{ right, top, animationDelay: `${-index * 0.7}s` } as CSSProperties}
        >
          <Balloon color={BALLOON_COLORS[color]!} />
        </span>
      ))}
    </div>
  );
}
