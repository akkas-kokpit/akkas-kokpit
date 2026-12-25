import { cn } from "@/lib/utils";

import "./season.css";

/** Sarkan telin üstündeki ampuller: x, y ve renk (altın, buz mavisi, sıcak beyaz) */
const BULBS = [
  { x: 14, y: 8.5, color: "#f0cf8a" },
  { x: 47, y: 14, color: "#9fe3f2" },
  { x: 80, y: 16, color: "#fff3d6" },
  { x: 113, y: 14, color: "#f0cf8a" },
  { x: 146, y: 8.5, color: "#9fe3f2" },
];

/** Yan yana sarkan ışık dizisi. Süs olduğu için tıklamayı engellemez, okuyucuda okunmaz. */
export function StringLights({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none flex overflow-hidden", className)}
    >
      {Array.from({ length: 24 }, (_, segment) => (
        <svg key={segment} viewBox="0 0 160 28" className="h-full w-auto shrink-0">
          <path d="M0 3Q80 29 160 3" fill="none" stroke="#7fa9b4" strokeWidth="1" />
          {BULBS.map((bulb, i) => (
            <g key={bulb.x}>
              <rect x={bulb.x - 1.5} y={bulb.y - 1} width="3" height="3" fill="#7fa9b4" />
              <circle
                cx={bulb.x}
                cy={bulb.y + 5}
                r="7"
                fill={bulb.color}
                opacity="0.22"
              />
              <ellipse
                cx={bulb.x}
                cy={bulb.y + 5}
                rx="2.8"
                ry="3.8"
                fill={bulb.color}
                className="season-light"
                style={{ animationDelay: `${-((segment * 5 + i) % 7) * 0.45}s` }}
              />
            </g>
          ))}
        </svg>
      ))}
    </div>
  );
}
