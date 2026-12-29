"use client";

import { useEffect, useMemo, useState } from "react";
import { Eye, Undo2 } from "lucide-react";

import {
  fetchAssignments,
  formatShort,
  fullName,
  rangeLabel,
  returnToOwnerNow,
  splitIso,
  statusOf,
  toIso,
  todayInIstanbul,
  type Assignment,
} from "@/lib/assignments";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/lib/vehicles";

import { AssignmentLine } from "./assignment-line";
import { PlateBadge } from "./plate-badge";
import { NoteEditButton, NoteHistoryButton } from "../note-history-dialog";
import { sinceLabel, timeWith } from "./day-availability";
import { LocationTag } from "../vehicles/location-tones";
import { TeamFilterHeader, type TeamFilter } from "@/components/team-filter-header";

interface FixedVehicleListProps {
  vehicles: Vehicle[];
  assignmentsByVehicle: Map<number, Assignment[]>;
  date: string;
  now: Date;
  readOnly: boolean;
  selectedVehicleId?: number;
  selectedAssignmentId?: number;
  onAssign: (vehicle: Vehicle) => void;
  /** "Değiştir" / "Atamayı iptal et": düzenleme formu */
  onEdit: (assignment: Assignment) => void;
  /** Detay ikonu ya da kişiye basınca: detay paneli */
  onView: (assignment: Assignment) => void;
  /** "Şimdi bitir": onay toast'ını açar */
  onRequestEnd: (assignment: Assignment) => void;
  /** "İptal et" (başlamamış atama): onay toast'ını açar */
  onRequestCancel: (assignment: Assignment) => void;
  /** Not kaydedildikten ya da araç sahibine döndürüldükten sonra: listeyi yeniler */
  onNoteSaved: () => void;
}

/** Geçici geri almada dönüş en fazla bir yıl sonra: bu kadar ileriye bakılır */
const RETURN_LOOKAHEAD_DAYS = 370;

/**
 * Geçici geri alınmış sabit araçların henüz başlamamış "sahibine dönüş" kayıtları.
 * Araç başına en yakın dönüş. Liste yenilendikçe yeniden çekilir.
 */
function usePendingReturns(refreshKey: unknown) {
  const [returns, setReturns] = useState<Map<number, Assignment>>(new Map());

  useEffect(() => {
    let cancelled = false;
    const now = new Date();
    const to = toIso(addDays(todayInIstanbul(), RETURN_LOOKAHEAD_DAYS), "00:00");

    fetchAssignments(now.toISOString(), to)
      .then((list) => {
        if (cancelled) return;
        const map = new Map<number, Assignment>();
        for (const a of list) {
          const isPendingReturn =
            !!a.resumedFromId &&
            a.kind === "REGULAR" &&
            a.vehicle.usageType === "FIXED" &&
            statusOf(a, now) === "UPCOMING";
          if (!isPendingReturn) continue;
          const prev = map.get(a.vehicle.id);
          if (!prev || a.startedAt < prev.startedAt) map.set(a.vehicle.id, a);
        }
        setReturns(map);
      })
      .catch(() => {
        // Yüklenemezse dönüş bilgisi gösterilmez, liste normal çalışır
      });

    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return returns;
}

// Araç geniş (plaka + model + bölge etiketi), açıklama dar: çoğu satırda boş
const ROW_GRID =
  "sm:grid sm:grid-cols-[minmax(240px,1.5fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.7fr)_260px] md:grid-cols-[minmax(200px,1.5fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.7fr)_232px] sm:items-center sm:gap-4";

const BUTTON =
  "h-7 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50";

/** Yeşil: "Ata" / "Başkasına ver" (aracı birine verir) */
const BUTTON_GIVE = cn(
  BUTTON,
  "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 dark:hover:bg-emerald-900",
);

/** Amber: "Atamayı iptal et" (dikkat ister, geri alınabilir) */
const BUTTON_REVOKE = cn(
  BUTTON,
  "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300 dark:hover:bg-amber-900",
);

/** Mavi: "Değiştir" (düzenleme) */
const BUTTON_EDIT = cn(
  BUTTON,
  "border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300 dark:hover:bg-sky-900",
);

/** Kırmızı çerçeveli: "Şimdi bitir" / "İptal et" */
const BUTTON_DANGER =
  "h-7 w-[88px] md:w-[76px] whitespace-nowrap rounded-md border border-red-300 px-2.5 text-center text-xs font-medium text-red-600 transition-colors hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:outline-none disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950";

/** Kare ikon butonu: "Detay" */
const ICON_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** Süresiz atamada "3 Haziran'dan beri", aynı gün başladıysa "09:00'dan itibaren" */
function holderLabel(assignment: Assignment, date: string) {
  if (assignment.endedAt) return rangeLabel(assignment, date);

  const start = splitIso(assignment.startedAt);
  return start.date < date
    ? sinceLabel(assignment.startedAt)
    : `${timeWith(start.time, "from")} itibaren`;
}

/** Değişken araçta "Değiştir": şu an süren atama, yoksa günün son ataması */
function currentAssignment(list: Assignment[], now: Date) {
  return (
    list.find((a) => statusOf(a, now) === "ACTIVE") ??
    list.find((a) => statusOf(a, now) === "UPCOMING") ??
    list[list.length - 1]
  );
}

/** Atanmış araçlar listesi: dolu değişken araçlar ve sabit araçlar */
export function FixedVehicleList({
  vehicles,
  assignmentsByVehicle,
  date,
  now,
  readOnly,
  selectedVehicleId,
  selectedAssignmentId,
  onAssign,
  onEdit,
  onView,
  onRequestEnd,
  onRequestCancel,
  onNoteSaved,
}: FixedVehicleListProps) {
  /** Ekip filtresi: araçlar, o anki atamalarının ekibine göre süzülür */
  const [teamFilter, setTeamFilter] = useState<TeamFilter>("all");

  /** Araç başına bekleyen "sahibine dönüş" kaydı (geçici geri alınan sabit araçlar) */
  const pendingReturns = usePendingReturns(assignmentsByVehicle);
  /** "Sahibine döndür" onayı beklenen dönüş kaydı */
  const [confirmReturnId, setConfirmReturnId] = useState<number | null>(null);
  const [returningId, setReturningId] = useState<number | null>(null);
  const [returnError, setReturnError] = useState<{
    id: number;
    message: string;
  } | null>(null);

  async function handleReturnNow(pending: Assignment) {
    setReturningId(pending.id);
    setReturnError(null);
    try {
      await returnToOwnerNow(pending.id);
      setConfirmReturnId(null);
      onNoteSaved();
    } catch (err) {
      setReturnError({
        id: pending.id,
        message: err instanceof Error ? err.message : "Araç sahibine döndürülemedi.",
      });
    } finally {
      setReturningId(null);
    }
  }

  /** Filtre seçenekleri: sadece bu listedeki araçların Ekip sütununda görünen ekipler */
  const teamOptions = useMemo(() => {
    const byId = new Map<number, string>();
    for (const vehicle of vehicles) {
      const list = assignmentsByVehicle.get(vehicle.id) ?? [];
      if (list.length === 0) continue;
      for (const t of currentAssignment(list, now).teams ?? []) byId.set(t.id, t.name);
    }
    return [...byId]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr-TR"));
  }, [vehicles, assignmentsByVehicle, now]);

  /** Araç seçili ekip filtresine uyuyor mu? (Ekip sütunu gibi o anki atamaya bakar) */
  function matchesTeam(vehicle: Vehicle) {
    if (teamFilter === "all") return true;
    const list = assignmentsByVehicle.get(vehicle.id) ?? [];
    const teams =
      (list.length > 0 ? currentAssignment(list, now) : undefined)?.teams ?? [];
    return teamFilter === "none"
      ? teams.length === 0
      : teams.some((t) => t.id === teamFilter);
  }

  const hasTeamMatch = vehicles.some(matchesTeam);

  if (vehicles.length === 0) {
    return (
      <p className="rounded-xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
        Listelenecek araç yok.
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {/* Geniş ekranda kaydırma bu kutunun içinde: başlık satırı üstte sabit kalır */}
      <div className="sm:max-h-[calc(100dvh-140px)] sm:min-h-[280px] sm:overflow-auto">
        {/* Sütun başlıkları */}
        <div
          className={cn(
            // Sabit başlık: kaydırırken satırların üstünde kalır.
            // Alt çizgi gölgeyle verildi, çünkü sticky öğede border kayıp gidiyor.
            "sticky top-0 z-10 hidden bg-card px-4 py-1 text-[11px] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]",
            ROW_GRID,
          )}
        >
          <span>Araç</span>
          <span>Kişi</span>
          <TeamFilterHeader
            value={teamFilter}
            options={teamOptions}
            onChange={setTeamFilter}
          />
          <span>Açıklama</span>
          <span />
        </div>

        <ul>
          {vehicles.map((vehicle) => {
            if (!matchesTeam(vehicle)) return null;
            const list = assignmentsByVehicle.get(vehicle.id) ?? [];
            const isSelected = selectedVehicleId === vehicle.id;
            const isFixed = vehicle.usageType === "FIXED";

            /** Şu an süren atama (yoksa sıradaki ya da son atama) */
            const current =
              list.length > 0 ? currentAssignment(list, now) : undefined;

            /** "Şimdi bitir" sadece şu an devam eden atamada çıkar */
            const canEndNow = !!current && statusOf(current, now) === "ACTIVE";
            /** "İptal et" sadece henüz başlamamış atamada çıkar */
            const canCancel = !!current && statusOf(current, now) === "UPCOMING";

            /**
             * Geçici geri alınmış sabit araç: sahibine dönüş kaydı bu günün
             * listesinde yoksa (aradaki günler) bilgi satırı gösterilir
             */
            const pendingReturn = isFixed
              ? pendingReturns.get(vehicle.id)
              : undefined;
            const showPendingReturn =
              !!pendingReturn &&
              !list.some((a) => a.id === pendingReturn.id) &&
              splitIso(pendingReturn.startedAt).date > date;
            /** Araç şu an başkasında değilse hemen sahibine döndürülebilir */
            const canReturnNow =
              showPendingReturn &&
              !readOnly &&
              !list.some((a) => statusOf(a, now) === "ACTIVE");

            /** Satırın en sağındaki "Detay" ikonu */
            const detailButton = current && (
              <button
                type="button"
                onClick={() => onView(current)}
                aria-label={`${vehicle.plate} atama detayı`}
                title="Detay"
                className={ICON_BUTTON}
              >
                <Eye className="size-3.5" aria-hidden />
              </button>
            );

            // Değişken araçta "Değiştir": mevcut atama açılır (süre / kişi)
            function handleChange() {
              if (current) onEdit(current);
              else onAssign(vehicle);
            }

            return (
              <li
                key={vehicle.id}
                className={cn(
                  "flex flex-col gap-1.5 border-b border-secondary px-4 py-1 last:border-b-0",
                  ROW_GRID,
                  isSelected && "bg-accent/40",
                )}
              >
                {/* Plaka ve model yan yana: satır tek sıra kalsın */}
                <div className="flex min-w-0 items-center gap-2">
                  <PlateBadge plate={vehicle.plate} />
                  <span
                    title={vehicle.brandModel}
                    className="min-w-0 truncate text-xs text-muted-foreground"
                  >
                    {vehicle.brandModel}
                    <span className="text-subtle">
                      {" · "}
                      {isFixed ? "Sabit" : "Değişken"}
                    </span>
                  </span>
                  <LocationTag location={vehicle.location} city={vehicle.city} />
                </div>

                <div className="-mx-2 min-w-0">
                  {list.length === 0 && showPendingReturn && pendingReturn ? (
                    <PendingReturnLine assignment={pendingReturn} />
                  ) : list.length === 0 ? (
                    <span className="px-2 text-xs text-subtle">
                      Kimseye atanmamış
                    </span>
                  ) : (
                    // items-start + w-fit: satır sütun boyunca uzamaz, tarih/saat isme yakın durur
                    <ul className="flex flex-col items-start">
                      {list.map((assignment) => (
                        <li key={assignment.id} className="w-fit max-w-full">
                          <AssignmentLine
                            assignment={assignment}
                            timeLabel={holderLabel(assignment, date)}
                            now={now}
                            isSelected={selectedAssignmentId === assignment.id}
                            onClick={() => onView(assignment)}
                            hideTeams
                          />
                          {assignment.kind === "TEMPORARY" &&
                            assignment.owner && (
                              <p className="px-2 text-[11px] leading-tight text-subtle">
                                Sonra {fullName(assignment.owner)} adına döner
                              </p>
                            )}
                        </li>
                      ))}
                      {showPendingReturn && pendingReturn && (
                        <li className="w-fit max-w-full">
                          <PendingReturnLine assignment={pendingReturn} />
                        </li>
                      )}
                    </ul>
                  )}
                  {returnError && returnError.id === pendingReturn?.id && (
                    <p role="alert" className="px-2 text-[11px] leading-tight text-warning">
                      {returnError.message}
                    </p>
                  )}
                </div>

                {/* Ekip: Açıklama gibi aracın o anki atamasına ait */}
                <div
                  title={(current?.teams ?? []).map((t) => t.name).join(", ") || undefined}
                  className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden"
                >
                  {current?.teams && current.teams.length > 0 ? (
                    current.teams.map((t) => (
                      <span
                        key={t.id}
                        className="min-w-0 truncate rounded border border-accent bg-accent/50 px-1.5 text-[11px] leading-[18px] text-primary"
                      >
                        {t.name}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-subtle">—</span>
                  )}
                </div>

                <div className="flex min-w-0 items-center gap-1">
                  {/* Not solda, ikonlar sütunun sağında: her satırda aynı hizada */}
                  <span
                    title={current?.note ?? undefined}
                    className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
                  >
                    {current?.note ? (
                      current.note
                    ) : (
                      <span className="text-subtle">—</span>
                    )}
                  </span>
                  <NoteHistoryButton vehicle={vehicle} className="p-1" />
                  {/* Not değiştirme: geçmiş günlerde ve bitmiş atamada yok */}
                  {!readOnly &&
                    current &&
                    statusOf(current, now) !== "ENDED" && (
                      <NoteEditButton
                        assignmentId={current.id}
                        date={date}
                        vehicle={vehicle}
                        personName={fullName(current.user)}
                        currentNote={current.note}
                        onSaved={onNoteSaved}
                        className="p-1"
                      />
                    )}
                </div>

                {canReturnNow && pendingReturn && confirmReturnId === pendingReturn.id ? (
                  // "Sahibine döndür" onayı: satırın içinde
                  <div className="flex items-center gap-2 justify-self-end">
                    <span className="text-xs text-muted-foreground">
                      Şimdi {fullName(pendingReturn.user)} adına dönsün mü?
                    </span>
                    <button
                      type="button"
                      onClick={() => handleReturnNow(pendingReturn)}
                      disabled={returningId === pendingReturn.id}
                      className={BUTTON_GIVE}
                    >
                      {returningId === pendingReturn.id ? "Dönüyor..." : "Evet"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmReturnId(null);
                        setReturnError(null);
                      }}
                      disabled={returningId === pendingReturn.id}
                      className={cn(BUTTON, "border-input text-muted-foreground hover:bg-accent")}
                    >
                      Vazgeç
                    </button>
                  </div>
                ) : readOnly ? (
                  // Geçmiş gün: sadece detay
                  <div className="flex justify-self-end">{detailButton}</div>
                ) : list.length === 0 && canReturnNow && pendingReturn ? (
                  // Geçici geri alınmış ve boşta: sahibine döndür ya da arada başkasına ver
                  <div className="flex gap-2 justify-self-end">
                    <button
                      type="button"
                      onClick={() => setConfirmReturnId(pendingReturn.id)}
                      className={BUTTON_EDIT}
                    >
                      Sahibine döndür
                    </button>
                    <button
                      type="button"
                      onClick={() => onAssign(vehicle)}
                      className={BUTTON_GIVE}
                    >
                      Ata
                    </button>
                  </div>
                ) : list.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => onAssign(vehicle)}
                    className={cn(BUTTON_GIVE, "justify-self-end")}
                  >
                    Ata
                  </button>
                ) : isFixed ? (
                  // Sabit araç: başkasına ver ya da geri al (geçici / tamamen)
                  <div className="flex gap-2 justify-self-end">
                    <button
                      type="button"
                      onClick={() => current && onEdit(current)}
                      className={BUTTON_REVOKE}
                    >
                      Atamayı iptal et
                    </button>
                    <button
                      type="button"
                      onClick={() => onAssign(vehicle)}
                      className={BUTTON_GIVE}
                    >
                      Başkasına ver
                    </button>
                    {canReturnNow && pendingReturn && (
                      <button
                        type="button"
                        onClick={() => setConfirmReturnId(pendingReturn.id)}
                        title="Sahibine döndür"
                        aria-label={`${vehicle.plate} şimdi sahibine döndür`}
                        className={ICON_BUTTON}
                      >
                        <Undo2 className="size-3.5" aria-hidden />
                      </button>
                    )}
                    {detailButton}
                  </div>
                ) : (
                  // Değişken araç: "Değiştir" + durumuna göre "Şimdi bitir" ya da "İptal et"
                  <div className="flex gap-2 justify-self-end">
                    <button
                      type="button"
                      onClick={handleChange}
                      className={BUTTON_EDIT}
                    >
                      Değiştir
                    </button>
                    {canEndNow && current && (
                      <button
                        type="button"
                        onClick={() => onRequestEnd(current)}
                        className={BUTTON_DANGER}
                      >
                        Şimdi bitir
                      </button>
                    )}
                    {canCancel && current && (
                      <button
                        type="button"
                        onClick={() => onRequestCancel(current)}
                        className={BUTTON_DANGER}
                      >
                        İptal et
                      </button>
                    )}
                    {detailButton}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {!hasTeamMatch && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            Seçilen ekipte atanmış araç yok.{" "}
            <button
              type="button"
              onClick={() => setTeamFilter("all")}
              className="font-medium text-foreground underline-offset-2 hover:underline"
            >
              Filtreyi kaldır
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
/** "22.12 08:00'de Berke Yılmaz adına döner · Tamirde" */
function PendingReturnLine({ assignment }: { assignment: Assignment }) {
  return (
    <p
      title={assignment.note ?? undefined}
      className="flex min-w-0 items-center gap-1 px-2 text-xs text-muted-foreground"
    >
      <Undo2 className="size-3 shrink-0 text-subtle" aria-hidden />
      <span className="min-w-0 truncate">
        Geri alındı, {formatShort(assignment.startedAt)}&apos;de{" "}
        {fullName(assignment.user)} adına döner
        {assignment.note && (
          <span className="text-subtle"> · {assignment.note}</span>
        )}
      </span>
    </p>
  );
}