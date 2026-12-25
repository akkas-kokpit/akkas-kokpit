import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import "./season.css";

/*
 * Kandil, Ramazan ve bayram günlerinin gece manzarası: hilal, cami ve minareler
 * arasında ışıklı mahya. Yazısı lib/season.ts'teki "mahya" alanından gelir.
 */

const GOLD = "#ffdf9e";

const STARS = [
  [60, 210], [130, 95], [212, 38], [285, 170], [352, 60], [430, 120], [505, 44], [588, 150],
  [655, 70], [742, 30], [806, 188], [868, 90], [1046, 60], [1120, 170], [1176, 92], [1236, 210],
  [96, 320], [820, 300], [1010, 262], [1200, 330],
] as const;
const BRIGHT_STARS = [
  [170, 250], [400, 30], [560, 96], [780, 118], [1092, 108], [1250, 50],
] as const;

function Sky({ children }: { children?: ReactNode }) {
  const id = useId();
  return (
    <svg viewBox="0 0 1280 760" preserveAspectRatio="xMidYMax slice" className="season-fill">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#041a22" />
          <stop offset=".55" stopColor="#0b3f4c" />
          <stop offset=".85" stopColor="#1f7f90" />
        </linearGradient>
      </defs>
      <rect width="1280" height="760" fill={`url(#${id})`} />
      <g fill="#e6f7f9">
        {STARS.map(([x, y], i) => (
          <circle key={x} cx={x} cy={y} r={1 + (i % 3) * 0.3} />
        ))}
      </g>
      <g fill="#ffffff" className="season-calm">
        {BRIGHT_STARS.map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="1.8" />
        ))}
      </g>
      {children}
    </svg>
  );
}

function Moon({ className }: { className: string }) {
  const id = useId();
  return (
    <svg viewBox="-190 -190 380 380" className={className}>
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor="#ffe7b5" stopOpacity=".38" />
          <stop offset="1" stopColor="#ffe7b5" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r="190" fill={`url(#${id})`} />
      <path d="M18 -56A58 58 0 1 0 56 26A47 47 0 1 1 18 -56Z" fill="#ffe7b5" />
    </svg>
  );
}

function Minaret({ x, top, width }: { x: number; top: number; width: number }) {
  const half = width / 2;
  const balcony = (y: number) =>
    `M${x - half - 8} ${y}H${x + half + 8}L${x + half} ${y + 14}H${x - half}Z`;
  const lights = (y: number) => `M${x - half - 8} ${y}H${x + half + 8}`;
  return (
    <g>
      <path d={`M${x} ${top - 62}L${x + half + 1} ${top}H${x - half - 1}Z`} fill="#0d4656" />
      <path d={`M${x} ${top - 84}V${top - 60}`} stroke={GOLD} strokeWidth="2.5" />
      <circle cx={x} cy={top - 84} r="3.4" fill={GOLD} />
      <path d={`M${x - half} ${top}h${width}V640h${-width}Z`} fill="#0b3f4c" />
      <path d={`M${x - half} ${top}h5V640h-5z`} fill="#155c6d" />
      <path d={balcony(top + 44) + balcony(top + 146)} fill="#155c6d" />
      <path
        d={lights(top + 40) + lights(top + 142)}
        stroke={GOLD}
        strokeWidth="3"
        strokeDasharray="0 5.4"
        strokeLinecap="round"
        className="season-calm"
      />
    </g>
  );
}

/** Kemerli pencereler: verilen x değerlerinde, tepesi y'de */
function arches(xs: number[], y: number, width: number, height: number) {
  const half = width / 2;
  return xs
    .map((x) => `M${x - half} ${y + height}V${y + half}a${half} ${half} 0 0 1 ${width} 0V${y + height}Z`)
    .join("");
}

/** Cami, dört minare ve büyük minarelerin arasındaki mahya */
function Mosque({
  mahya,
  className,
  ground = false,
}: {
  mahya: string;
  className: string;
  /** Altına zemin çiz (arkada tepe olmayan dar ekranlar için) */
  ground?: boolean;
}) {
  const wire = useId();
  // Uzun yazı küçülerek iki minare arasına sığar
  const fontSize = Math.min(43, 560 / mahya.length);
  const scale = fontSize / 43;

  return (
    <svg viewBox="-275 104 550 540" className={cn("season-mosque", className)}>
      {ground && (
        <path
          d="M-3000 628C-1200 600 -500 640 0 626S900 604 3000 640V6000H-3000Z"
          fill="#072c36"
        />
      )}
      <Minaret x={-262} top={196} width={16} />
      <Minaret x={262} top={196} width={16} />
      <Minaret x={-222} top={300} width={13} />
      <Minaret x={222} top={300} width={13} />

      <path d="M-118 470A118 112 0 0 1 118 470Z" fill="#1b6b7d" />
      <path d="M-116 470A118 112 0 0 1 -20 361A104 110 0 0 1 62 470Z" fill="#155c6d" />
      <path d="M0 358V330" stroke={GOLD} strokeWidth="3" />
      <path d="M4 309a11 11 0 1 0 5 18a9 9 0 1 1 -5 -18Z" fill={GOLD} />
      <path d="M-126 468H126V500H-126Z" fill="#0d4656" />
      <path
        d="M-196 540A74 68 0 0 1 -52 540ZM52 540A74 68 0 0 1 196 540ZM-78 524A78 60 0 0 1 78 524Z"
        fill="#1b6b7d"
      />
      <path d="M-204 536H204V640H-204Z" fill="#0b3f4c" />
      <path d="M-86 520H86V640H-86Z" fill="#0d4656" />
      <path d="M-30 640V584a30 32 0 0 1 60 0V640Z" fill={GOLD} />
      <path d="M-16 640V592a16 18 0 0 1 32 0V640Z" fill="#8a5a00" />
      <g fill={GOLD} className="season-calm">
        <path
          d={
            arches([-100, -60, -20, 20, 60, 100], 475, 11, 20) +
            arches([-180, -148, -116, 116, 148, 180], 556, 13, 26)
          }
        />
      </g>
      <g fill={GOLD} className="season-calm season-calm-late">
        <path
          d={
            arches([-80, -40, 0, 40, 80], 475, 11, 20) +
            arches([-164, -132, -64, 64, 132, 164], 556, 13, 26) +
            arches([-40, -14, 14, 40], 534, 9, 16)
          }
        />
      </g>

      <path d="M-262 236Q0 300 262 236" fill="none" stroke="#5fa9b8" strokeWidth="1.2" />
      <path id={wire} d="M-262 262Q0 326 262 262" fill="none" />
      <text
        fontSize={fontSize}
        fontWeight="600"
        letterSpacing={7 * scale}
        fill={GOLD}
        fillOpacity=".22"
        stroke="#ffe7b5"
        strokeWidth={Math.max(2.3, 3.1 * scale)}
        strokeDasharray={`0 ${Math.max(3.4, 4.7 * scale)}`}
        strokeLinecap="round"
        className="season-calm"
      >
        <textPath href={`#${wire}`} startOffset="50%" textAnchor="middle">
          {mahya}
        </textPath>
      </text>
    </svg>
  );
}

/** Giriş ekranının zemini. Geniş ekranda cami solda durur; dar ekranda HolyMosque kullanılır. */
export function HolyNight({ mahya }: { mahya: string }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-[#041a22] animate-in fade-in duration-500"
    >
      <Sky>
        <path
          d="M0 590C120 578 160 552 260 550S520 530 720 560S1080 530 1280 566V760H0Z"
          fill="#14596a"
        />
      </Sky>
      <Moon className="season-moon" />
      <Mosque mahya={mahya} className="season-mosque-wide" />
      <svg viewBox="0 0 1280 760" preserveAspectRatio="xMidYMax slice" className="season-fill">
        <path
          d="M0 634C100 622 170 634 260 626S640 616 820 640S1180 610 1280 626V760H0Z"
          fill="#0b3f4c"
        />
        <path d="M0 692C160 678 260 704 520 684S1000 690 1280 672V760H0Z" fill="#072c36" />
      </svg>
    </div>
  );
}

/** Telefon ve tablette formun üstünde duran cami */
export function HolyMosque({ mahya }: { mahya: string }) {
  return (
    <div aria-hidden="true" className="contents">
      <Mosque mahya={mahya} className="season-mosque-narrow" ground />
    </div>
  );
}

/** Ana sayfadaki "Hoş geldiniz" bandının zemini */
export function HolyBand({ mahya }: { mahya: string }) {
  return (
    <div aria-hidden="true" className="season-band season-band-holy">
      <Sky />
      <Moon className="season-band-moon" />
      <svg viewBox="0 0 1600 60" preserveAspectRatio="none" className="season-band-hill">
        <path d="M0 30C300 10 700 34 1000 16S1400 10 1600 20V60H0Z" fill="#14596a" />
      </svg>
      <Mosque mahya={mahya} className="season-band-mosque" />
      <svg viewBox="0 0 1600 60" preserveAspectRatio="none" className="season-band-ground">
        <path d="M0 24C260 10 560 26 820 16S1300 12 1600 20V60H0Z" fill="#072c36" />
      </svg>
    </div>
  );
}
