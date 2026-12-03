"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Car, ChevronRight, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Vehicle } from "@/lib/vehicles";

import type { Entry, Kind } from "../vehicle-records-screen";

/** Kaç gün kala bildirim başlasın */
export const ALERT_DAYS = 15;

/** Bildirim üreten kayıt türleri */
const ALERT_KINDS: Kind[] = ["Poliçeler", "Vergiler", "Muayene"];

export type VehicleAlert = {
  id: string;
  vehicleId: number;
  plate: string;
  kind: Kind;
  title: string;
  detail: string;
  due: string;
  days: number;
};

function daysUntil(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  const now = new Date();
  return Math.round(
    (Date.UTC(y, m - 1, d) -
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
      86400000,
  );
}

function dateLabel(value: string) {
  const [y, m, d] = value.split("-");
  return y && m && d ? `${d}.${m}.${y}` : value;
}

/** Kaydın başladığı / yapıldığı tarih (yenilenmiş mi kontrolü için) */
function recordDate(entry: Entry) {
  return entry.values.start || entry.values.date || "";
}

/**
 * Yerine daha yeni bir kayıt girilmiş eski poliçe / muayene bildirim üretmez.
 * Poliçede aynı türün (Trafik, Kasko…) yenisi aranır.
 */
export function isRenewed(entry: Entry, all: Entry[]) {
  if (entry.kind === "Vergiler") return false;
  const mine = recordDate(entry);
  return all.some(
    (other) =>
      other.id !== entry.id &&
      other.vehicleId === entry.vehicleId &&
      other.kind === entry.kind &&
      (entry.kind !== "Poliçeler" || other.values.type === entry.values.type) &&
      recordDate(other) > mine &&
      (other.values.due ?? "") > (entry.values.due ?? ""),
  );
}

function describe(entry: Entry): { title: string; detail: string } {
  const v = entry.values;
  if (entry.kind === "Poliçeler") {
    return {
      title: `${v.type || "Poliçe"} poliçesi bitiyor`,
      detail: [v.company, v.number].filter(Boolean).join(" · "),
    };
  }
  if (entry.kind === "Vergiler") {
    return {
      title: `${v.taxType || "Vergi"} ödemesi · ${v.type || "dönem"}`,
      detail: v.amount
        ? Number(v.amount).toLocaleString("tr-TR", {
            style: "currency",
            currency: "TRY",
          })
        : "",
    };
  }
  return {
    title: "Muayene geçerliliği bitiyor",
    detail: v.company || "",
  };
}

/** Bildirim listesini kayıtlardan hesaplar (en acil en üstte) */
export function buildVehicleAlerts(
  entries: Entry[],
  vehicles: Vehicle[],
): VehicleAlert[] {
  const plates = new Map(vehicles.map((v) => [v.id, v.plate]));

  return entries
    .filter(
      (entry) =>
        ALERT_KINDS.includes(entry.kind) &&
        !!entry.values.due &&
        !entry.values.paid &&
        daysUntil(entry.values.due) <= ALERT_DAYS &&
        !isRenewed(entry, entries),
    )
    .map((entry) => ({
      id: entry.id,
      vehicleId: entry.vehicleId,
      plate: plates.get(entry.vehicleId) ?? "",
      kind: entry.kind,
      due: entry.values.due,
      days: daysUntil(entry.values.due),
      ...describe(entry),
    }))
    .filter((alert) => alert.plate)
    .sort((a, b) => a.days - b.days);
}

/** Sayfa içi zil: o sayfada yüklü kayıtlardan hesaplar */
export function VehicleAlertsBell({
  entries,
  vehicles,
  scope,
  isLoading = false,
}: {
  entries: Entry[];
  vehicles: Vehicle[];
  /** Bildirimlerin kapsamı: plaka ya da firma adı (başlıkta gösterilir) */
  scope?: string;
  isLoading?: boolean;
}) {
  const alerts = useMemo(
    () => buildVehicleAlerts(entries, vehicles),
    [entries, vehicles],
  );
  return <AlertsBellView alerts={alerts} scope={scope} isLoading={isLoading} />;
}

/**
 * Zil düğmesi ve açılır liste. Sayfa içi zil ve üst menüdeki zil bunu kullanır.
 */
export function AlertsBellView({
  alerts,
  scope,
  isLoading = false,
  variant = "page",
  footer,
}: {
  alerts: VehicleAlert[];
  scope?: string;
  isLoading?: boolean;
  /** "header": üst menüdeki büyük düğme */
  variant?: "page" | "header";
  /** Listenin altına eklenecek bağlantı vb. */
  footer?: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const overdue = alerts.filter((a) => a.days < 0);
  const soon = alerts.filter((a) => a.days >= 0);

  // Dışarı tıklayınca ya da Esc'e basınca kapansın
  useEffect(() => {
    if (!isOpen) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  const count = alerts.length;
  // Tek aracın bildirimleriyse plakayı her satırda tekrar yazma
  const showPlate = new Set(alerts.map((a) => a.vehicleId)).size > 1;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={
          count > 0 ? `Araç bildirimleri, ${count} yeni` : "Araç bildirimleri"
        }
        className={cn(
          "relative inline-flex items-center justify-center border bg-card transition-colors hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          variant === "header"
            ? "size-[50px] rounded-xl shadow-sm"
            : "size-9 rounded-md",
          overdue.length > 0
            ? "border-destructive/40 text-destructive"
            : count > 0
              ? "border-warning-border text-warning"
              : "border-border text-muted-foreground",
        )}
      >
        {isLoading ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <Car className="size-4" aria-hidden />
        )}
        {count > 0 && (
          <span
            aria-hidden
            className={cn(
              "absolute -right-1.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums text-white",
              overdue.length > 0 ? "bg-destructive" : "bg-orange-500",
            )}
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Araç bildirimleri"
          // Telefonda zil satırın ortasında kaldığı için zile hizalanınca ekranın soluna taşıyordu:
          // orada ekranın iki kenarından 16px içeride, üst çubuğun altında açılır.
          className="fixed inset-x-4 top-[7.5rem] z-30 flex max-h-[min(520px,calc(100dvh-140px))] flex-col overflow-hidden rounded-xl border border-border bg-popover shadow-lg sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-[min(380px,calc(100vw-32px))]"
        >
          <header className="flex flex-col gap-0.5 border-b border-border px-3.5 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Bildirimler</h2>
              {scope && (
                <span className="truncate text-xs font-medium text-muted-foreground">
                  {scope}
                </span>
              )}
            </div>
            <span className="text-xs text-subtle">
              Son {ALERT_DAYS} gün · poliçe, vergi, muayene
            </span>
          </header>

          <div className="flex-1 overflow-y-auto">
            {isLoading && count === 0 ? (
              <p className="px-3.5 py-6 text-center text-sm text-muted-foreground">
                Kayıtlar kontrol ediliyor…
              </p>
            ) : count === 0 ? (
              <p className="px-3.5 py-6 text-center text-sm text-muted-foreground">
                {scope ? `${scope}: ö` : "Ö"}nümüzdeki {ALERT_DAYS} gün içinde
                biten kayıt yok.
              </p>
            ) : (
              <>
                <AlertGroup
                  title="Süresi geçenler"
                  alerts={overdue}
                  showPlate={showPlate}
                  onPick={() => setIsOpen(false)}
                />
                <AlertGroup
                  title={`${ALERT_DAYS} gün içinde`}
                  alerts={soon}
                  showPlate={showPlate}
                  onPick={() => setIsOpen(false)}
                />
              </>
            )}
          </div>
          {footer && (
            <div
              className="border-t border-border px-3.5 py-2"
              onClick={() => setIsOpen(false)}
            >
              {footer}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AlertGroup({
  title,
  alerts,
  showPlate,
  onPick,
}: {
  title: string;
  alerts: VehicleAlert[];
  showPlate: boolean;
  onPick: () => void;
}) {
  if (alerts.length === 0) return null;
  return (
    <section>
      <h3 className="sticky top-0 bg-popover px-3.5 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">
        {title} · {alerts.length}
      </h3>
      <ul>
        {alerts.map((alert) => (
          <li key={alert.id}>
            <Link
              href={`/araclar/${alert.vehicleId}`}
              onClick={onPick}
              className="flex items-center gap-3 px-3.5 py-2 hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:outline-none"
            >
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  alert.days < 0 ? "bg-destructive" : "bg-orange-500",
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13px] font-medium">
                  {alert.title}
                </span>
                {showPlate && (
                  <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-muted-foreground">
                    {alert.plate}
                  </span>
                )}
                <span className="truncate text-xs text-muted-foreground">
                  {[dateLabel(alert.due), alert.detail]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                  alert.days < 0
                    ? "bg-destructive/10 text-destructive"
                    : "bg-warning-muted text-warning",
                )}
              >
                {alert.days < 0
                  ? `${-alert.days} gün geçti`
                  : alert.days === 0
                    ? "Bugün"
                    : `${alert.days} gün`}
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-subtle"
                aria-hidden
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
