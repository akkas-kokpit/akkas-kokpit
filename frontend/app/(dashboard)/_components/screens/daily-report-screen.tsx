"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Loader2,
  MessageSquarePlus,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";

import { Th } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { PersonAvatar } from "@/components/person-avatar";
import { fullName, todayInIstanbul } from "@/lib/assignments";
import { formatDayLong } from "@/lib/daily-entries";
import {
  fetchDailyReport,
  isUnusedSegment,
  matchesReportSearch,
  passengerLabel,
  updateDailyManagerNote,
  type DailyReport,
  type OwnTransportItem,
  type ReportVehicle,
  type UsageSegment,
} from "@/lib/daily-reports";
import { cn } from "@/lib/utils";

import { PlateBadge } from "./assignments/plate-badge";
import { NoteHistoryButton } from "./note-history-dialog";
import {
  ActivityList,
  CancellationsTable,
  ErrorNote,
} from "./car-reports/report-parts";
import { OwnTransportBadge } from "./car-reports/own-transport-badge";

/** Kişinin o gün kullandığı bir araç ve saati */
type Usage = { vehicle: ReportVehicle; segment: UsageSegment };
/** Bir kişi, gün içindeki araç kullanımları ve şahsi araç / toplu taşıma kayıtları */
type PersonRow = {
  id: number;
  name: string;
  usages: Usage[];
  own: OwnTransportItem[];
};

type NoteEditor = {
  assignmentId: number;
  reportDate: string;
  personName: string;
  plate: string;
  original: string;
  value: string;
  /** Sabit araç mı (not her iki türde de sadece o güne ait) */
  isFixed: boolean;
};

type EditNoteHandler = (
  segment: UsageSegment,
  vehicle: ReportVehicle,
  personName: string,
) => void;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Mesai bitişi: bundan sonra da kullanılan araçlara "akşam" etiketi */
const WORK_END_HOUR = 18;

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
});

function dayStartOf(date: string) {
  return Date.parse(`${date}T00:00:00+03:00`);
}

/** "11:30 – 13:57", "13:00 – 24:00", "Tüm gün" */
function clockLabel(segment: UsageSegment, date: string) {
  const dayStart = dayStartOf(date);
  const dayEnd = dayStart + DAY_MS;
  const from = Date.parse(segment.from);
  const to = Date.parse(segment.to);

  if (from <= dayStart && to >= dayEnd) return "Tüm gün";
  const start = from <= dayStart ? "00:00" : timeFormatter.format(from);
  const end = to >= dayEnd ? "24:00" : timeFormatter.format(to);
  return `${start} – ${end}`;
}

/** Kullanım mesai bitişinden sonraya taşıyor mu? ("Tüm gün" hariç) */
function runsIntoEvening(segment: UsageSegment, date: string) {
  const dayStart = dayStartOf(date);
  const from = Date.parse(segment.from);
  const to = Date.parse(segment.to);
  const isAllDay = from <= dayStart && to >= dayStart + DAY_MS;
  return !isAllDay && to > dayStart + WORK_END_HOUR * HOUR_MS;
}

/** Araçla birlikte giden ilave kişiler: "+ Ayşe Yılmaz, Ali Kaya" */
function PassengerLine({ segment }: { segment: UsageSegment }) {
  const names = (segment.passengers ?? []).map(passengerLabel).join(", ");
  if (!names) return null;
  return (
    <span
      title={`İlave kişi: ${names}`}
      className="flex min-w-0 items-center gap-1 text-[11px] font-medium text-primary"
    >
      <UserPlus className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{names}</span>
    </span>
  );
}

/** Araç bazlı rapor verisini kişi bazlı satırlara çevirir */
function buildPeople(report: DailyReport): PersonRow[] {
  const people = new Map<number, PersonRow>();
  const personOf = (user: UsageSegment["user"]) => {
    const person = people.get(user.id) ?? {
      id: user.id,
      name: fullName(user),
      usages: [],
      own: [],
    };
    people.set(user.id, person);
    return person;
  };

  for (const row of report.vehicles) {
    for (const segment of row.segments) {
      personOf(segment.user).usages.push({ vehicle: row.vehicle, segment });
    }
  }
  // Şahsi araç / toplu taşımayla gidenler: şirket aracı olmasa da listede
  for (const item of report.ownTransport) personOf(item.user).own.push(item);

  return [...people.values()]
    .map((person) => ({
      ...person,
      // Kullanmadığı şirket aracı kişinin satırında görünmez
      usages: person.usages
        .filter(({ segment }) => !isUnusedSegment(segment, person.own))
        .sort(
          (a, b) => Date.parse(a.segment.from) - Date.parse(b.segment.from),
        ),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

/**
 * Araç raporu ekranının gün görünümü. Gün seçimi, arama ve Excel düğmesi
 * üst ekranda (vehicle-report-screen).
 */
export function DailyReportView({
  date,
  query,
  onChanged,
}: {
  date: string;
  /** Kişi ya da plaka araması */
  query: string;
  /** Yönetici notu değişti: haftalık veri de yenilensin */
  onChanged: () => void;
}) {
  const [report, setReport] = useState<DailyReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noteEditor, setNoteEditor] = useState<NoteEditor | null>(null);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const requestRef = useRef(0);

  function editNote(
    segment: UsageSegment,
    vehicle: ReportVehicle,
    personName: string,
  ) {
    if (date < todayInIstanbul() || isSavingNote) return;
    setNoteError(null);
    setNoteEditor({
      assignmentId: segment.assignmentId,
      reportDate: date,
      personName,
      plate: vehicle.plate,
      original: segment.note ?? "",
      // Kutu boş açılır: yazılan her not yeni nottur, şu anki not geçmişe iner
      value: "",
      isFixed: "usageType" in vehicle && vehicle.usageType === "FIXED",
    });
  }

  async function saveNote(value: string) {
    if (!noteEditor || isSavingNote) return;
    if (noteEditor.reportDate !== date || date < todayInIstanbul()) {
      setNoteError("Geçmiş bir güne ait yönetici notu değiştirilemez.");
      return;
    }

    setNoteError(null);
    setIsSavingNote(true);
    const nextNote = value.trim();

    try {
      await updateDailyManagerNote(
        noteEditor.assignmentId,
        noteEditor.reportDate,
        nextNote,
      );
      // Aynı atama birden fazla satırda görünürse hepsini birlikte yenile.
      // Not ve gün içindeki işlem geçmişini birlikte güncelle.
      const updatedReport = await fetchDailyReport(noteEditor.reportDate);

      if (noteEditor.reportDate === date) {
        setReport(updatedReport);
      }

      setNoteEditor(null);
      onChanged();
    } catch (err) {
      setNoteError(
        err instanceof Error ? err.message : "Yönetici notu kaydedilemedi.",
      );
    } finally {
      setIsSavingNote(false);
    }
  }

  useEffect(() => {
    const requestId = ++requestRef.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);

    fetchDailyReport(date)
      .then((result) => {
        if (requestId !== requestRef.current) return;
        setReport(result);
        setError(null);
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return;
        setError(err instanceof Error ? err.message : "Rapor yüklenemedi.");
      })
      .finally(() => {
        if (requestId === requestRef.current) setIsLoading(false);
      });
  }, [date]);

  const people = useMemo(
    () =>
      (report ? buildPeople(report) : []).filter((person) =>
        matchesReportSearch(
          person.name,
          [
            ...person.usages.map((usage) => usage.vehicle.plate),
            ...person.own.map((item) => item.plate ?? "Toplu taşıma"),
          ],
          query,
        ),
      ),
    [report, query],
  );
  const emptyText = query.trim()
    ? "Aramaya uygun kişi bulunamadı."
    : "Bu gün için kayıt yok.";

  const idleVehicles = useMemo(
    () =>
      report
        ? [...report.unusedVehicles].sort((a, b) =>
          a.plate.localeCompare(b.plate, "tr"),
        )
        : [],
    [report],
  );

  return (
    <div className="flex flex-col gap-5">
      {error && <ErrorNote message={error} />}

      {noteEditor && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="manager-note-title"
            onKeyDown={(event) => {
              if (event.key === "Escape" && !isSavingNote) {
                setNoteEditor(null);
              }
            }}
            className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-xl"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 id="manager-note-title" className="text-lg font-semibold">
                  Yeni not
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {noteEditor.personName} · {noteEditor.plate} · {formatDayLong(noteEditor.reportDate)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Kapat"
                disabled={isSavingNote}
                onClick={() => setNoteEditor(null)}
                className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary disabled:opacity-50"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            {noteEditor.original.trim() ? (
              <div className="mb-3 rounded-lg border border-border bg-muted/50 px-3 py-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Şu anki not
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                  {noteEditor.original}
                </p>
              </div>
            ) : null}
            <label htmlFor="daily-manager-note" className="mb-2 block text-sm font-medium">
              Yeni not
            </label>
            <p className="-mt-1 mb-2 text-xs text-muted-foreground">
              {noteEditor.original.trim()
                ? "Kaydedince şu anki not geçmişe iner. "
                : ""}
              Not sadece bu güne ait olur, diğer günlerde görünmez.
            </p>
            <textarea
              id="daily-manager-note"
              autoFocus
              rows={4}
              maxLength={500}
              value={noteEditor.value}
              disabled={isSavingNote}
              onChange={(event) =>
                setNoteEditor((current) =>
                  current ? { ...current, value: event.target.value } : current,
                )
              }
              placeholder="Yeni notu yazın..."
              className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
            />
            <p className="mt-1 text-right text-xs text-muted-foreground">
              {noteEditor.value.length}/500
            </p>
            {noteError && (
              <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
                {noteError}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingNote || !noteEditor.original.trim()}
                onClick={() => saveNote("")}
                className="gap-2 text-red-600 dark:text-red-400"
              >
                <Trash2 className="size-4" aria-hidden />
                Notu kaldır
              </Button>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSavingNote}
                  onClick={() => setNoteEditor(null)}
                >
                  Vazgeç
                </Button>
                <Button
                  type="button"
                  disabled={
                    isSavingNote ||
                    !noteEditor.value.trim() ||
                    noteEditor.value.trim() === noteEditor.original.trim()
                  }
                  onClick={() => saveNote(noteEditor.value)}
                >
                  {isSavingNote ? "Kaydediliyor..." : "Kaydet"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {!report && isLoading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Rapor yükleniyor...
        </p>
      )}

      {report && (
        <div
          aria-busy={isLoading}
          className={cn(
            // @container: kart/tablo seçimi pencereye değil, alanın gerçek genişliğine göre
            "@container flex flex-col gap-3 transition-opacity",
            isLoading && "opacity-60",
          )}
        >
          {/* Kişiler: dar alanda kart listesi (telefon, tablet) */}
          <ul className="divide-y divide-secondary overflow-hidden rounded-xl border border-border bg-card @3xl:hidden">
            {people.length === 0 ? (
              <li className="px-4 py-10 text-center text-[13px] text-muted-foreground">
                {emptyText}
              </li>
            ) : (
              people.map((person) => (
                <PersonCard
                  key={person.id}
                  person={person}
                  date={report.date}
                  canEdit={!isLoading && report.date === date && date >= todayInIstanbul()}
                  onEditNote={editNote}
                />
              ))
            )}
          </ul>

          {/* Kişiler: geniş alanda tablo */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card @3xl:block">
            <div className="max-h-[max(360px,calc(100dvh-345px))] overflow-auto">
              <table className="w-full min-w-[900px] table-fixed border-collapse text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-subtle">
                    <Th className="w-[18%] py-2">Kişi</Th>
                    <Th className="w-[19%] py-2">Araç</Th>
                    <Th className="w-[13%] py-2">Saat</Th>
                    <Th className="w-[29%] py-2">Açıklama</Th>
                    <Th className="w-[21%] py-2">Yönetici Notu</Th>
                  </tr>
                </thead>
                <tbody>
                  {people.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3.5 py-10 text-center text-muted-foreground"
                      >
                        {emptyText}
                      </td>
                    </tr>
                  ) : (
                    people.map((person) => (
                      <PersonRows
                        key={person.id}
                        person={person}
                        date={report.date}
                        canEdit={!isLoading && report.date === date && date >= todayInIstanbul()}
                        onEditNote={editNote}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Boştaki araçlar: tek satırda plakalar */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-1.5">
            <span className="mr-1 text-sm font-medium">
              Boştaki araçlar
              {idleVehicles.length > 0 && (
                <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">
                  {idleVehicles.length}
                </span>
              )}
            </span>
            {idleVehicles.length === 0 ? (
              <span className="text-sm text-muted-foreground">
                Boşta kalan araç yok
              </span>
            ) : (
              idleVehicles.map((vehicle) => (
                <span key={vehicle.id} title={vehicle.brandModel}>
                  <PlateBadge plate={vehicle.plate} className="opacity-70" />
                </span>
              ))
            )}
          </div>

          {/* İkincil bilgiler: kapalı gelir, istenirse açılır */}
          <Collapsible
            title="İptal edilen atamalar"
            count={report.totals.cancellations}
          >
            <CancellationsTable items={report.cancellations} />
          </Collapsible>
          <Collapsible
            title="Gün içindeki işlemler"
            count={report.totals.changes}
          >
            <ActivityList items={report.activity} />
          </Collapsible>
        </div>
      )}
    </div>
  );
}

/**
 * Bir kişinin satırları. Kişi gün içinde birden fazla araç kullandıysa
 * her araç ayrı satırda, kişi hücresi hepsini kapsar.
 */
function PersonRows({
  person,
  date,
  canEdit,
  onEditNote,
}: {
  person: PersonRow;
  date: string;
  canEdit: boolean;
  onEditNote: EditNoteHandler;
}) {
  const count = person.usages.length + person.own.length;

  return (
    <Fragment>
      {person.usages.map(({ vehicle, segment }, index) => {
        const isFirst = index === 0;
        const isLast = index === count - 1;

        return (
          <tr
            key={`${segment.assignmentId}-${segment.from}`}
            className={cn(
              "h-[30px] align-middle",
              isLast && "border-b border-secondary last:border-b-0",
            )}
          >
            {isFirst && (
              <td rowSpan={count} className="px-3 py-0.5">
                <PersonName person={person} />
              </td>
            )}

            <td className="px-3 py-0.5">
              {/* Plaka ve model yan yana: satır tek sıra kalsın */}
              <div className="flex min-w-0 items-center gap-1.5">
                <PlateBadge plate={vehicle.plate} />
                <span
                  title={vehicle.brandModel}
                  className="min-w-0 truncate text-[11px] text-muted-foreground"
                >
                  {vehicle.brandModel}
                </span>
              </div>
              {/* Araçla birlikte gidenler: plakanın altında */}
              <PassengerLine segment={segment} />
            </td>

            <td className="px-3 py-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                  {clockLabel(segment, date)}
                </span>
                {runsIntoEvening(segment, date) && (
                  <span className="rounded bg-violet-100 px-1.5 text-[11px] leading-[18px] text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                    akşam
                  </span>
                )}
                {segment.kind === "TEMPORARY" && (
                  <span className="rounded border border-border px-1.5 text-[11px] leading-[18px] text-subtle">
                    geçici
                  </span>
                )}
              </div>
            </td>

            <td className="px-3 py-0.5 leading-snug">
              {segment.description?.trim() || (
                <span className="text-subtle italic">
                  Henüz açıklama girilmedi
                </span>
              )}
            </td>

            <td className="px-3 py-0.5 leading-snug">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-words">
                  {segment.note?.trim() || (
                    <span className="text-subtle italic">
                      Yönetici notu girilmedi
                    </span>
                  )}
                </span>
                <NoteHistoryButton vehicle={vehicle} className="ml-auto" />
                {canEdit && (
                  <button
                    type="button"
                    aria-label={`${vehicle.plate} için yeni not ekle`}
                    title="Yeni not ekle"
                    onClick={() => onEditNote(segment, vehicle, person.name)}
                    className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <MessageSquarePlus className="size-3.5" aria-hidden />
                  </button>
                )}
              </div>
            </td>
          </tr>
        );
      })}

      {person.own.map((item, i) => {
        const index = person.usages.length + i;
        return (
          <tr
            key={`${item.mode}-${item.plate ?? ""}`}
            className={cn(
              "h-[30px] align-middle",
              index === count - 1 &&
                "border-b border-secondary last:border-b-0",
            )}
          >
            {index === 0 && (
              <td rowSpan={count} className="px-3 py-0.5">
                <PersonName person={person} />
              </td>
            )}
            <td className="px-3 py-0.5">
              <OwnTransportBadge item={item} />
            </td>
            <td className="px-3 py-0.5" />
            <td className="px-3 py-0.5 leading-snug">
              {item.description}
            </td>
            <td className="px-3 py-0.5" />
          </tr>
        );
      })}
    </Fragment>
  );
}

/** Tablodaki kişi hücresi: avatar ve ad */
function PersonName({ person }: { person: PersonRow }) {
  return (
    <div className="flex items-center gap-2">
      <PersonAvatar
        person={{ id: person.id, fullName: person.name }}
        className="size-5 text-[9px]"
      />
      <span className="truncate font-medium" title={person.name}>
        {person.name}
      </span>
    </div>
  );
}

/** Dar ekranda bir kişi: adı üstte, kullandığı her araç altında ayrı satır */
function PersonCard({
  person,
  date,
  canEdit,
  onEditNote,
}: {
  person: PersonRow;
  date: string;
  canEdit: boolean;
  onEditNote: EditNoteHandler;
}) {
  return (
    <li className="flex flex-col gap-2 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <PersonAvatar
          person={{ id: person.id, fullName: person.name }}
          className="size-7 text-[10px]"
        />
        <span className="truncate text-[14px] font-medium">{person.name}</span>
        {person.usages.length > 1 && (
          <span className="shrink-0 rounded-full bg-secondary px-1.5 text-[11px] text-muted-foreground">
            {person.usages.length} araç
          </span>
        )}
      </div>

      <ul className="flex flex-col gap-2 pl-9">
        {person.usages.map(({ vehicle, segment }) => (
          <li
            key={`${segment.assignmentId}-${segment.from}`}
            className="flex flex-col gap-1"
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <PlateBadge plate={vehicle.plate} />
              <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                {clockLabel(segment, date)}
              </span>
              {runsIntoEvening(segment, date) && (
                <span className="rounded bg-violet-100 px-1.5 text-[11px] leading-[18px] text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                  akşam
                </span>
              )}
              {segment.kind === "TEMPORARY" && (
                <span className="rounded border border-border px-1.5 text-[11px] leading-[18px] text-subtle">
                  geçici
                </span>
              )}
            </div>
            <span className="truncate text-[11px] text-muted-foreground">
              {vehicle.brandModel}
            </span>
            <PassengerLine segment={segment} />
            <div className="grid gap-2 pt-1">
              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  Açıklama
                </p>
                <p className="text-[13px] leading-snug">
                  {segment.description?.trim() || (
                    <span className="text-subtle italic">
                      Henüz açıklama girilmedi
                    </span>
                  )}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Yönetici Notu
                  </p>
                  <NoteHistoryButton vehicle={vehicle} className="ml-auto" />
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`${vehicle.plate} için yeni not ekle`}
                      onClick={() => onEditNote(segment, vehicle, person.name)}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <MessageSquarePlus className="size-3.5" aria-hidden />
                    </button>
                  )}
                </div>
                <p className="text-[13px] leading-snug">
                  {segment.note?.trim() || (
                    <span className="text-subtle italic">
                      Yönetici notu girilmedi
                    </span>
                  )}
                </p>
              </div>
            </div>
          </li>
        ))}
        {person.own.map((item) => (
          <li
            key={`${item.mode}-${item.plate ?? ""}`}
            className="flex flex-col gap-1"
          >
            <OwnTransportBadge item={item} />
            <p className="whitespace-pre-line text-[13px] leading-snug">
              {item.description}
            </p>
          </li>
        ))}
      </ul>
    </li>
  );
}

function Collapsible({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  // Haftalık rapordaki gibi küçük: ikincil bilgi, dikkat çekmesin
  if (count === 0) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
        {title}
        <span className="text-[11px]">Yok</span>
      </div>
    );
  }

  return (
    <details className="group rounded-lg border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-1 text-xs font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <span className="rounded-full bg-secondary px-1.5 text-[11px] leading-4 tabular-nums">
            {count}
          </span>
          <ChevronDown
            className="size-3.5 transition-transform group-open:rotate-180"
            aria-hidden
          />
        </span>
      </summary>
      <div className="border-t border-border p-2">{children}</div>
    </details>
  );
}