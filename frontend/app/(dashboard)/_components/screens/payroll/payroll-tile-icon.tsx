import { cn } from "@/lib/utils";

/**
 * Bordrolama İşlemleri kutucuk simgeleri (Kokpit'e özgü).
 * Bütün renkler tema değişkenlerinden gelir: --primary (çerçeve ve başlık),
 * --chart-1 (vurgu), --accent (yumuşak dolgu), --card (zemin). Header'dan
 * tema rengi ya da açık/koyu tema değişince simgeler de değişir.
 */

export type PayrollTileKind =
  | "puantaj"
  | "toplu"
  | "banka"
  | "ekodeme"
  | "kidem"
  | "icra"
  | "ebildirge"
  | "rapor";

const P = "var(--primary)";
const A = "var(--chart-1)";
const SOFT = "var(--accent)";
const BG = "var(--card)";

function Glyph({ kind }: { kind: PayrollTileKind }) {
  switch (kind) {
    case "puantaj":
      // Takvim ızgarası + onay
      return (
        <g>
          {[0, 1, 2, 3].map((c) =>
            [0, 1].map((r) => <rect key={`${c}${r}`} x={9 + c * 6} y={16 + r * 6} width="4.5" height="4.5" rx="1" fill={SOFT} />),
          )}
          <rect x="15" y="22" width="4.5" height="4.5" rx="1" fill={A} />
          <circle cx="36" cy="28" r="6" fill={A} />
          <path d="M33.2 28.2l2 2 3.8-4" stroke={BG} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    case "toplu":
      // Üst üste puantaj kartları
      return (
        <g>
          <rect x="15" y="14" width="20" height="13" rx="2" fill={SOFT} />
          <rect x="11" y="18" width="20" height="13" rx="2" fill={BG} stroke={P} strokeWidth="1.6" />
          <path d="M14 23h14M14 27h9" stroke={A} strokeWidth="2" strokeLinecap="round" />
          <circle cx="36" cy="30" r="4.5" fill={A} />
          <path d="M36 27.7v4.6M33.7 30h4.6" stroke={BG} strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case "banka":
      // Banka cephesi + madeni para
      return (
        <g>
          <path d="M8 21l11-6 11 6z" fill={P} />
          {[10.5, 16.5, 22.5].map((x) => <rect key={x} x={x} y="22" width="3" height="8" rx="0.8" fill={SOFT} />)}
          <rect x="8" y="31" width="22" height="2.5" rx="1" fill={P} />
          <circle cx="36" cy="27" r="6" fill={A} />
          <path d="M34.3 24.3v5.6M34.3 27.5l3.6-1.4M34.3 29.5l3.6-1.4" stroke={BG} strokeWidth="1.3" strokeLinecap="round" />
        </g>
      );
    case "ekodeme":
      // Fiş + artı/eksi
      return (
        <g>
          <path d="M10 14h18v19l-3-2-3 2-3-2-3 2-3-2-3 2z" fill={SOFT} />
          <path d="M13 19h12M13 23h9" stroke={P} strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="35" cy="21" r="4.5" fill={A} />
          <path d="M35 18.8v4.4M32.8 21h4.4" stroke={BG} strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="35" cy="31" r="4.5" fill={P} />
          <path d="M32.8 31h4.4" stroke={BG} strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case "kidem":
      // Çanta + yıl çizgileri
      return (
        <g>
          <path d="M17 18v-2.5a1.5 1.5 0 0 1 1.5-1.5h5a1.5 1.5 0 0 1 1.5 1.5V18" stroke={P} strokeWidth="1.8" fill="none" />
          <rect x="10" y="18" width="22" height="14" rx="2.5" fill={SOFT} />
          <rect x="10" y="18" width="22" height="5" rx="2.5" fill={P} />
          <rect x="19" y="21.5" width="4" height="3.5" rx="0.8" fill={A} />
          <path d="M36 32V24M39.5 32V19" stroke={A} strokeWidth="2.6" strokeLinecap="round" />
        </g>
      );
    case "icra":
      // Tokmak + kesinti oku
      return (
        <g>
          <rect x="13" y="15" width="13" height="6" rx="2" transform="rotate(-35 19.5 18)" fill={P} />
          <path d="M21 22.5l7 7" stroke={P} strokeWidth="2.6" strokeLinecap="round" />
          <rect x="9" y="30" width="13" height="3" rx="1.2" fill={SOFT} />
          <circle cx="36" cy="25" r="6" fill={A} />
          <path d="M36 22v5.5M33.6 25.3l2.4 2.4 2.4-2.4" stroke={BG} strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    case "ebildirge":
      // Belge + yukarı ok (gönderim)
      return (
        <g>
          <path d="M11 14h11l5 5v14H11z" fill={SOFT} />
          <path d="M22 14v5h5" fill={P} opacity="0.5" />
          <path d="M14 23h9M14 27h9M14 31h6" stroke={P} strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="36" cy="26" r="6" fill={A} />
          <path d="M36 29.5V23M33.5 25.3L36 22.8l2.5 2.5" stroke={BG} strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    case "rapor":
      // Pano + sağlık artısı
      return (
        <g>
          <rect x="11" y="15" width="17" height="18" rx="2" fill={SOFT} />
          <rect x="15" y="13.5" width="9" height="3.5" rx="1.2" fill={P} />
          <path d="M14.5 22h10M14.5 26h10M14.5 30h6" stroke={P} strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
          <circle cx="36" cy="26" r="6" fill={A} />
          <path d="M36 23v6M33 26h6" stroke={BG} strokeWidth="2" strokeLinecap="round" />
        </g>
      );
  }
}

export function PayrollTileIcon({ kind, muted }: { kind: PayrollTileKind; muted?: boolean }) {
  return (
    <svg viewBox="0 0 48 40" className={cn("h-10 w-12 transition-transform duration-200 group-hover:-translate-y-0.5", muted && "opacity-40 grayscale")} aria-hidden>
      {/* Pencere: zemin, çerçeve ve başlık şeridi tema renginde */}
      <rect x="1.5" y="1.5" width="45" height="37" rx="5" fill={BG} stroke={P} strokeWidth="2.2" />
      <path d="M6.5 1.5h35a5 5 0 0 1 5 5V9H1.5V6.5a5 5 0 0 1 5-5z" fill={P} />
      <circle cx="6.5" cy="5.3" r="1.2" fill={BG} />
      <circle cx="10.5" cy="5.3" r="1.2" fill={BG} opacity="0.75" />
      <circle cx="14.5" cy="5.3" r="1.2" fill={BG} opacity="0.5" />
      <rect x="33" y="4.3" width="9" height="2" rx="1" fill={A} />
      <Glyph kind={kind} />
    </svg>
  );
}
