import { LightSnow } from "./light-snow";

import "./season.css";

/** Işıkları yanan küçük köy; renkler seçili temadan gelir */
function Village({ transform }: { transform: string }) {
  return (
    <g transform={transform}>
      <path
        d="M8 76h64v-34H8zM88 70h50V24H88zM154 78h76V46h-76zM248 74h48V22h-48zM312 72h70V38h-70z"
        fill="var(--sidebar)"
      />
      <path
        d="M0 44L40 16L80 44ZM80 26L113 0L146 26ZM146 48L192 20L238 48ZM240 24L272 -4L304 24ZM304 40L347 12L390 40Z"
        fill="#f4fcfe"
        stroke="#b4d3db"
        strokeWidth="1"
      />
      <g fill="#ffdf9e" className="season-light">
        <path d="M20 52h10v12H20zM48 52h10v12H48zM100 38h9v11h-9zM118 38h9v11h-9zM168 56h11v12h-11zM204 56h11v12h-11zM260 36h9v11h-9zM276 54h9v11h-9zM326 48h10v12h-10zM358 48h10v12h-10z" />
      </g>
    </g>
  );
}

/** Ana sayfadaki "Hoş geldiniz" bandının zemini: giriş ekranındaki kış gecesinin küçüğü */
export function WinterBand() {
  return (
    <div aria-hidden="true" className="season-band">
      <svg viewBox="0 0 1600 170" preserveAspectRatio="xMaxYMax slice">
        <defs>
          <linearGradient id="winter-band-digits" x1="0" y1="50" x2="0" y2="140" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#6ad6f0" />
          </linearGradient>
        </defs>
        <path
          d="M640 170L800 96L880 128L1010 48L1110 112L1220 66L1330 124L1450 40L1600 116V170Z"
          fill="var(--sidebar-accent)"
          opacity="0.75"
        />
        <path
          d="M1010 48L978 68L998 65L1014 77L1032 62ZM1450 40L1420 61L1440 58L1456 70L1476 53Z"
          fill="#cfeef5"
        />
        <path
          d="M0 148C200 128 380 146 600 132S980 104 1200 116S1480 104 1600 114V170H0Z"
          fill="color-mix(in oklab, var(--sidebar-primary) 45%, var(--sidebar))"
        />
        <text
          className="season-band-digits"
          x="1050"
          y="146"
          textAnchor="middle"
          fontSize="112"
          fontWeight="700"
          textLength="252"
          fill="url(#winter-band-digits)"
        >
          2027
        </text>
        <path
          d="M0 160C220 142 420 162 640 150S1000 132 1200 142S1470 126 1600 136V170H0Z"
          fill="color-mix(in oklab, var(--sidebar-primary) 45%, white)"
        />
        <Village transform="translate(1318 102) scale(.62)" />
        <path d="M0 168C260 154 520 170 800 160S1300 160 1600 146V170H0Z" fill="#f4fcfe" />
      </svg>
      <LightSnow className="season-band-snow inset-0" />
    </div>
  );
}

/**
 * Ana sayfanın altında kalan boşluğu dolduran açık renkli karlı tepeler.
 * Yer yoksa kendiliğinden küçülür, sayfayı uzatmaz; telefonda görünmez.
 */
export function WinterMeadow() {
  return (
    <div aria-hidden="true" className="season-meadow">
      <svg viewBox="0 0 1600 260" preserveAspectRatio="xMidYMax slice">
        <path
          d="M0 170L150 96L250 140L420 46L560 130L700 84L860 150L1040 60L1190 132L1340 78L1600 160V260H0Z"
          fill="var(--secondary)"
        />
        <path
          d="M420 46L378 72L404 68L424 84L446 63ZM1040 60L1002 82L1026 79L1044 92L1066 74Z"
          fill="var(--card)"
        />
        <path
          d="M0 190C200 140 380 176 600 156S980 130 1200 154S1460 134 1600 156V260H0Z"
          fill="var(--accent)"
        />
        <Village transform="translate(1130 128) scale(.86)" />
        <path
          d="M0 222C240 176 460 218 720 200S1140 176 1330 204S1520 194 1600 188V260H0Z"
          fill="var(--card)"
        />
      </svg>
    </div>
  );
}

/** Sol menüde kullanıcı adının üstünde biriken kar */
export function SnowLedge() {
  return (
    <svg
      viewBox="0 0 256 14"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="season-ledge"
    >
      <path d="M0 14V8C22 2 44 8 70 6S112 1 138 5S186 9 208 5S240 3 256 7V14Z" fill="#e3f4f8" />
    </svg>
  );
}
