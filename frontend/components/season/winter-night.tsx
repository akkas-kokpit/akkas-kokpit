import { useId } from "react";

import { cn } from "@/lib/utils";

import "./season.css";

const SKY = "absolute inset-0 size-full";

/**
 * Giriş ekranındaki kış gecesi: yıldızlar, kuzey ışıkları, dağlar, köy ve karın
 * içine gömülü "2027". Süs olduğu için tıklanmaz ve ekran okuyucuda okunmaz.
 */
export function WinterNight() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-[#062029] animate-in fade-in duration-500"
    >
      {/* Gökyüzü ve yıldızlar */}
      <svg viewBox="0 0 1280 760" preserveAspectRatio="xMidYMax slice" className={SKY}>
        <defs>
          <linearGradient id="winter-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#041a22" />
            <stop offset=".5" stopColor="#0b3f4c" />
            <stop offset=".85" stopColor="#1b7788" />
          </linearGradient>
        </defs>
        <rect width="1280" height="760" fill="url(#winter-sky)" />
        <g fill="#e6f7f9">
          {STARS.map(([x, y, r]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
          ))}
        </g>
        <g fill="#ffffff" className="season-light">
          {BRIGHT_STARS.map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" />
          ))}
        </g>
      </svg>

      {/* Kuzey ışıkları: bulanıklık bir kez hesaplanır, yalnız katman kayar */}
      <Aurora
        d="M-60 210C160 90 330 300 560 170S940 60 1340 200V360C980 240 760 380 540 330S160 290 -60 390Z"
        className="season-aurora"
      />
      <Aurora
        d="M200 120C420 40 620 230 860 110S1160 60 1340 90V230C1100 180 960 290 760 260S420 210 200 280Z"
        className="season-aurora season-aurora-slow"
      />

      {/* Dağlar ve arka tepe */}
      <svg viewBox="0 0 1280 760" preserveAspectRatio="xMidYMax slice" className={SKY}>
        <defs>
          <linearGradient id="winter-hill-far" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#5fa9b8" />
            <stop offset="1" stopColor="#2d7384" />
          </linearGradient>
        </defs>
        <path
          d="M0 500L110 430L190 470L330 392L450 440L570 330L680 460L800 340L930 430L1060 290L1180 400L1280 330V760H0Z"
          fill="#14596a"
        />
        <path
          d="M570 330L528 372L552 366L572 386L592 364L618 387ZM1060 290L1015 335L1046 328L1066 350L1088 322L1104 330ZM800 340L768 368L796 364L816 378L832 361Z"
          fill="#cfeef5"
        />
        <path
          d="M0 540C150 470 300 500 460 470S800 440 960 480S1180 460 1280 480V760H0Z"
          fill="url(#winter-hill-far)"
        />
      </svg>

      {/* 2027: arka tepe ile öndeki karın arasında durur; dar ekranda formun üstündeki görünür */}
      <WinterDigits className="season-digits-wide" />

      {/* Öndeki kar ve ışıkları yanan köy */}
      <svg viewBox="0 0 1280 760" preserveAspectRatio="xMidYMax slice" className={SKY}>
        <defs>
          <linearGradient id="winter-hill-mid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#a9dbe5" />
            <stop offset="1" stopColor="#5fa9b8" />
          </linearGradient>
          <linearGradient id="winter-hill-near" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f4fcfe" />
            <stop offset="1" stopColor="#b5dde6" />
          </linearGradient>
        </defs>
        <path
          d="M0 606C70 572 150 612 230 594S360 566 450 592S610 620 700 580S900 560 1010 596S1190 570 1280 590V760H0Z"
          fill="url(#winter-hill-mid)"
        />
        <g transform="translate(-20 172)">
          <path
            d="M800 486h64v-34h-64zM880 480h50v-46h-50zM946 488h76v-32h-76zM1040 484h48v-52h-48zM1104 482h70v-34h-70z"
            fill="#0b3f4c"
          />
          <path
            d="M792 454L832 426L872 454ZM872 436L905 410L938 436ZM938 458L984 430L1030 458ZM1032 434L1064 406L1096 434ZM1096 450L1139 422L1182 450Z"
            fill="#eafafd"
          />
          <g fill="#ffdf9e" className="season-light">
            {WINDOWS.map(([x, y]) => (
              <rect key={`${x}-${y}`} x={x} y={y} width="10" height="12" />
            ))}
          </g>
        </g>
        <path
          d="M0 668C160 610 330 676 520 650S860 610 1000 652S1200 640 1280 626V760H0Z"
          fill="url(#winter-hill-near)"
        />
      </svg>
    </div>
  );
}

/** Kar beyazından turkuaza dönen "2027" */
export function WinterDigits({ className }: { className?: string }) {
  const id = useId();
  const text = {
    x: 340,
    y: 208,
    textAnchor: "middle",
    fontSize: 292,
    fontWeight: 700,
    textLength: 676,
  } as const;

  return (
    <svg
      viewBox="0 0 680 210"
      aria-hidden="true"
      className={cn("season-digits", className)}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="210" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".5" stopColor="#bdeffa" />
          <stop offset="1" stopColor="#6ad6f0" />
        </linearGradient>
      </defs>
      {/* Çevresindeki yumuşak ışık */}
      <g fill="none" stroke="#6ad6f0" strokeLinejoin="round">
        {[44, 34, 25, 17, 10].map((width) => (
          <text key={width} {...text} strokeWidth={width} strokeOpacity="0.07">
            2027
          </text>
        ))}
      </g>
      <text {...text} fill={`url(#${id})`}>
        2027
      </text>
    </svg>
  );
}

function Aurora({ d, className }: { d: string; className: string }) {
  return (
    <svg
      viewBox="0 0 1280 760"
      preserveAspectRatio="xMidYMax slice"
      className={cn(SKY, className)}
    >
      <defs>
        <linearGradient id="winter-aurora" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6ad6f0" stopOpacity="0" />
          <stop offset=".7" stopColor="#6ad6f0" stopOpacity=".55" />
          <stop offset="1" stopColor="#6ad6f0" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d} fill="url(#winter-aurora)" />
    </svg>
  );
}

const STARS = [
  [90, 70, 1.4], [210, 150, 1], [330, 52, 1.6], [420, 180, 1], [560, 90, 1.3], [690, 46, 1],
  [770, 150, 1.5], [900, 60, 1.2], [1010, 120, 1], [1130, 48, 1.5], [1220, 160, 1.1],
] as const;

const BRIGHT_STARS = [
  [150, 210], [490, 40], [640, 200], [1070, 210], [840, 110],
] as const;

const WINDOWS = [
  [812, 462], [840, 462], [892, 448], [910, 448], [960, 466], [996, 466],
  [1052, 446], [1068, 464], [1118, 458], [1150, 458],
] as const;
