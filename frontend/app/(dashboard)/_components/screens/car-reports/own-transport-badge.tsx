import { BusFront, UserRound } from "lucide-react";

import type { OwnTransportItem } from "@/lib/daily-reports";

import { cn } from "@/lib/utils";

import { PlateBadge } from "../assignments/plate-badge";

/** İkonlar Günlük görünümdekiyle, renkli kutular Rapor Takvimi'ndekiyle aynı */
const TRANSPORT = {
  PERSONAL_VEHICLE: {
    label: "Şahsi araç",
    Icon: UserRound,
    box: "bg-blue-600",
  },
  PUBLIC_TRANSPORT: {
    label: "Toplu taşıma",
    Icon: BusFront,
    box: "bg-amber-800",
  },
} as const;

const MODES = ["PERSONAL_VEHICLE", "PUBLIC_TRANSPORT"] as const;

/** Yazı yerine ikon; adı üzerine gelince ve ekran okuyucuda okunur */
function TransportIcon({ mode }: { mode: OwnTransportItem["mode"] }) {
  const { label, Icon, box } = TRANSPORT[mode];
  return (
    <span
      title={label}
      className={cn(
        // relative: gizli yazı (sr-only) tablo kutusundan taşıp sayfayı uzatmasın
        "relative inline-flex size-5 shrink-0 items-center justify-center rounded-md text-white",
        box,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * Şahsi araçta plaka + ikon, toplu taşımada yalnız ikon. Plaka önce gelir:
 * şirket araçlarının plakalarıyla aynı hizada durur.
 */
export function OwnTransportBadge({ item }: { item: OwnTransportItem }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {item.plate && <PlateBadge plate={item.plate} />}
      <TransportIcon mode={item.mode} />
    </span>
  );
}

/** Raporun üstünde ikonların anlamı */
export function OwnTransportLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:ml-auto sm:justify-end">
      {MODES.map((mode) => (
        <span key={mode} className="inline-flex items-center gap-1.5">
          <TransportIcon mode={mode} />
          <span aria-hidden className="font-bold">
            {TRANSPORT[mode].label}
          </span>
        </span>
      ))}
    </div>
  );
}

/** Haftalık toplam: ikon + o ulaşımla kaç gün */
export function OwnTransportDays({ items }: { items: OwnTransportItem[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {MODES.map((mode) => {
        const days = new Set(
          items.filter((i) => i.mode === mode).map((i) => i.date),
        ).size;
        return days > 0 ? (
          <span
            key={mode}
            className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-muted-foreground"
          >
            <TransportIcon mode={mode} />
            {days} gün
          </span>
        ) : null;
      })}
    </span>
  );
}
