"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { CalendarPlus, CircleAlert, LoaderCircle, Pencil, Plus, Trash2, Users, X } from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createPdksSpecialDay,
  deletePdksSpecialDay,
  fetchPdksSpecialDays,
  updatePdksSpecialDay,
  type PdksSpecialDay,
  type PdksSpecialDayBreakMode,
  type PdksSpecialDayInput,
  type PdksSpecialDaysResponse,
} from "@/lib/pdks-special-days";
import { cn } from "@/lib/utils";
import { Segmented } from "./reports-screen";

const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

function dayLabel(date: string) {
  const day = new Date(`${date}T12:00:00Z`);
  const text = day.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return { text, weekday: WEEKDAYS[day.getUTCDay()] };
}

function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} dk`;
  return rest ? `${hours} sa ${rest} dk` : `${hours} sa`;
}

function breakLabel(day: Pick<PdksSpecialDay, "breakMode" | "breakStart" | "breakEnd">) {
  if (day.breakMode === "NORMAL") return "Normal molalar";
  if (day.breakMode === "CUSTOM") return `Mola ${day.breakStart}–${day.breakEnd}`;
  return "Mola yok";
}

/** Bugünden sonraki ilk cumartesi (bugün cumartesiyse bugün) */
function nextSaturday(today: string) {
  const day = new Date(`${today}T12:00:00Z`);
  const add = (6 - day.getUTCDay() + 7) % 7;
  return new Date(day.getTime() + add * 86_400_000).toISOString().slice(0, 10);
}

const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

/** Normal planlı molalar (backend SCHEDULED_BREAKS ile aynı) */
const NORMAL_BREAKS: Array<[number, number]> = [
  [600, 605], [660, 665], [740, 780], [870, 875], [960, 965], [1050, 1055],
];

function netMinutesOf(input: Pick<PdksSpecialDayInput, "startTime" | "endTime" | "breakMode" | "breakStart" | "breakEnd">) {
  if (!/^\d{2}:\d{2}$/.test(input.startTime) || !/^\d{2}:\d{2}$/.test(input.endTime)) return null;
  const start = toMinutes(input.startTime);
  const end = toMinutes(input.endTime);
  if (end <= start) return null;
  const breaks: Array<[number, number]> =
    input.breakMode === "NORMAL" ? NORMAL_BREAKS
    : input.breakMode === "CUSTOM" && input.breakStart && input.breakEnd ? [[toMinutes(input.breakStart), toMinutes(input.breakEnd)]]
    : [];
  const breakMinutes = breaks.reduce((total, [from, to]) => total + Math.max(0, Math.min(end, to) - Math.max(start, from)), 0);
  return end - start - breakMinutes;
}

/* ---------- Ekran ---------- */

/**
 * ÇSYS > Özel Çalışma Günleri. Ayda 1–2 cumartesi gibi normalde tatil olan
 * günlerde çalışma: tüm şirket ya da seçilen ekipler için saat ve mola. O
 * kişiler için gün iş günü sayılır (hedef, geç kalma, gelmedi); diğerleri için
 * tatil kalır. Kayıt açılınca ekiplere uygulama bildirimi gider.
 */
export function PdksOzelCalismaGunleriScreen() {
  const [data, setData] = useState<PdksSpecialDaysResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PdksSpecialDay | "new" | null>(null);
  const { toasts, showToast, dismissToast } = useToasts();

  const load = useCallback(async () => {
    try {
      setData(await fetchPdksSpecialDays());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Çalışma günleri yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  function confirmDelete(day: PdksSpecialDay) {
    const { text, weekday } = dayLabel(day.date);
    const upcoming = data ? day.date >= data.today : false;
    showToast({
      kind: "confirm",
      danger: true,
      title: `${text} ${weekday} silinsin mi?`,
      description: upcoming
        ? "O gün yeniden normal tatil sayılır. İlgili kişilere iptal bildirimi gider."
        : "O gün yeniden normal tatil sayılır; o günkü hedef ve geç kalma hesapları kalkar.",
      actionLabel: "Sil",
      onAction: () => void (async () => {
        try {
          await deletePdksSpecialDay(day.id);
          await load();
          showToast({ kind: "success", title: "Çalışma günü silindi." });
        } catch (err) {
          showToast({ kind: "error", title: err instanceof Error ? err.message : "Silinemedi." });
        }
      })(),
    });
  }

  const today = data?.today ?? "";
  const upcoming = (data?.items ?? []).filter((day) => day.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = (data?.items ?? []).filter((day) => day.date < today);

  function renderRow(day: PdksSpecialDay) {
    if (editing !== "new" && editing?.id === day.id && data) {
      return (
        <li key={day.id} className="p-2">
          <SpecialDayForm
            day={day}
            data={data}
            onCancel={() => setEditing(null)}
            onSave={async (input) => {
              await updatePdksSpecialDay(day.id, input);
              await load();
              setEditing(null);
              showToast({ kind: "success", title: "Çalışma günü güncellendi." });
            }}
          />
        </li>
      );
    }
    const { text, weekday } = dayLabel(day.date);
    const isPast = day.date < today;
    return (
      <li key={day.id} className={cn("flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5", isPast && "opacity-70")}>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
            <span>{text} {weekday}</span>
            <span className="tabular-nums text-teal-700 dark:text-teal-300">{day.startTime}–{day.endTime}</span>
            {day.date === today && (
              <span className="rounded bg-amber-500 px-1 text-[9px] font-bold uppercase text-white">Bugün</span>
            )}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            <span>{breakLabel(day)}</span>
            <span>·</span>
            <span>Hedef {formatMinutes(day.netMinutes)}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Users className="size-3" aria-hidden />
              {day.allTeams ? "Tüm şirket" : day.teams.join(", ")}
            </span>
            {day.note && (
              <>
                <span>·</span>
                <span className="italic">{day.note}</span>
              </>
            )}
          </p>
        </div>
        <div className="flex gap-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(day)} className="h-7 gap-1 px-2 text-xs">
            <Pencil className="size-3.5" aria-hidden /> Düzenle
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => confirmDelete(day)}
            className="h-7 gap-1 px-2 text-xs text-red-600 hover:text-red-700 dark:text-red-400"
          >
            <Trash2 className="size-3.5" aria-hidden /> Sil
          </Button>
        </div>
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-1.5 text-base font-semibold tracking-tight sm:text-lg">
            <span className="flex size-6 items-center justify-center rounded-full bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300">
              <CalendarPlus className="size-3.5" aria-hidden />
            </span>
            Özel Çalışma Günleri
          </h1>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Cumartesi gibi normalde tatil olan bir günde çalışılacaksa buradan ekleyin. Seçilen kişiler için o gün iş günü
            sayılır: hedef bu saatlerden hesaplanır, geç kalma bu saate göre aranır, gelmeyen &quot;gelmedi&quot; görünür.
            Seçilmeyenler için gün tatil kalır. Kayıt açılınca ilgili kişilere uygulama bildirimi gider.
          </p>
        </div>
        {editing !== "new" && data && (
          <Button type="button" onClick={() => setEditing("new")} className="h-7 gap-1 px-2.5 text-xs">
            <Plus className="size-3.5" aria-hidden /> Yeni çalışma günü
          </Button>
        )}
      </header>

      {editing === "new" && data && (
        <SpecialDayForm
          data={data}
          onCancel={() => setEditing(null)}
          onSave={async (input) => {
            await createPdksSpecialDay(input);
            await load();
            setEditing(null);
            showToast({ kind: "success", title: "Çalışma günü eklendi, ilgili kişilere bildirim gönderildi." });
          }}
        />
      )}

      {error ? (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden /> {error}
        </p>
      ) : !data ? (
        <p className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden /> Yükleniyor…
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-1">
            <h2 className="text-xs font-semibold text-muted-foreground">Yaklaşan ({upcoming.length})</h2>
            {upcoming.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-card px-3 py-5 text-center text-xs text-muted-foreground">
                Yaklaşan özel çalışma günü yok.
              </div>
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {upcoming.map(renderRow)}
              </ul>
            )}
          </section>
          {past.length > 0 && (
            <section className="flex flex-col gap-1">
              <h2 className="text-xs font-semibold text-muted-foreground">Geçmiş ({past.length})</h2>
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {past.map(renderRow)}
              </ul>
            </section>
          )}
        </>
      )}

      <Toaster toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

/* ---------- Form ---------- */

function SpecialDayForm({ day, data, onSave, onCancel }: {
  day?: PdksSpecialDay;
  data: PdksSpecialDaysResponse;
  onSave: (input: PdksSpecialDayInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [date, setDate] = useState(day?.date ?? nextSaturday(data.today));
  const [startTime, setStartTime] = useState(day?.startTime ?? "09:00");
  const [endTime, setEndTime] = useState(day?.endTime ?? "14:00");
  const [breakMode, setBreakMode] = useState<PdksSpecialDayBreakMode>(day?.breakMode ?? "NONE");
  const [breakStart, setBreakStart] = useState(day?.breakStart ?? "12:00");
  const [breakEnd, setBreakEnd] = useState(day?.breakEnd ?? "12:30");
  const [scope, setScope] = useState<"ALL" | "TEAMS">(day && !day.allTeams ? "TEAMS" : "ALL");
  const [teamIds, setTeamIds] = useState<number[]>(day?.teamIds ?? []);
  const [note, setNote] = useState(day?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const input: PdksSpecialDayInput = {
    date,
    startTime,
    endTime,
    breakMode,
    breakStart: breakMode === "CUSTOM" ? breakStart : null,
    breakEnd: breakMode === "CUSTOM" ? breakEnd : null,
    allTeams: scope === "ALL",
    teamIds: scope === "ALL" ? [] : teamIds,
    note: note.trim() || null,
  };
  const net = netMinutesOf(input);
  const weekday = useMemo(() => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? dayLabel(date).weekday : ""), [date]);

  function toggleTeam(id: number) {
    setTeamIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Tarih seçin.");
    if (net === null) return setError("Bitiş saati başlangıçtan sonra olmalı.");
    if (breakMode === "CUSTOM" && (!breakStart || !breakEnd || breakEnd <= breakStart)) return setError("Mola saatlerini kontrol edin.");
    if (scope === "TEAMS" && teamIds.length === 0) return setError("En az bir ekip seçin.");
    setSaving(true);
    setError(null);
    try {
      await onSave(input);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-lg border border-teal-300 bg-card p-2.5 shadow-sm dark:border-teal-800">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-sm font-semibold">{day ? "Çalışma gününü düzenle" : "Yeni çalışma günü"}</h2>
        <Button type="button" variant="ghost" size="icon" aria-label="Kapat" onClick={onCancel} className="size-7">
          <X className="size-4" aria-hidden />
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-medium">
          <span>Tarih {weekday && <span className="font-normal text-muted-foreground">· {weekday}</span>}</span>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 text-xs" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Başlangıç
          <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="h-8 text-xs" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Bitiş
          <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="h-8 text-xs" />
        </label>
      </div>

      <div className="mt-2 flex flex-col gap-1">
        <span className="text-xs font-medium">Mola</span>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Mola"
            value={breakMode}
            options={[
              { value: "NONE", label: "Mola yok" },
              { value: "NORMAL", label: "Normal molalar" },
              { value: "CUSTOM", label: "Bu güne özel mola" },
            ]}
            onChange={setBreakMode}
          />
          {breakMode === "CUSTOM" && (
            <span className="flex items-center gap-1 text-xs">
              <Input type="time" aria-label="Mola başlangıcı" value={breakStart} onChange={(e) => setBreakStart(e.target.value)} className="h-8 w-[6.5rem] text-xs" />
              –
              <Input type="time" aria-label="Mola bitişi" value={breakEnd} onChange={(e) => setBreakEnd(e.target.value)} className="h-8 w-[6.5rem] text-xs" />
            </span>
          )}
        </div>
        {breakMode === "NORMAL" && (
          <p className="text-[11px] text-muted-foreground">Hafta içindeki planlı molalar (öğle arası ve 5 dakikalıklar) bu saatlere denk gelenler düşülür.</p>
        )}
      </div>

      <div className="mt-2 flex flex-col gap-1">
        <span className="text-xs font-medium">Kimler çalışacak</span>
        <Segmented
          label="Kimler çalışacak"
          value={scope}
          options={[
            { value: "ALL", label: "Tüm şirket" },
            { value: "TEAMS", label: "Seçilen ekipler" },
          ]}
          onChange={setScope}
        />
        {scope === "TEAMS" && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {data.teams.map((team) => {
              const selected = teamIds.includes(team.id);
              return (
                <button
                  key={team.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleTeam(team.id)}
                  className={cn(
                    "h-7 rounded-md border px-2 text-xs transition-colors",
                    selected
                      ? "border-teal-600 bg-teal-600 font-medium text-white"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {team.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <label className="mt-2 flex flex-col gap-1 text-xs font-medium">
        <span>Açıklama <span className="font-normal text-muted-foreground">(isteğe bağlı, bildirimde görünür)</span></span>
        <Input value={note} maxLength={100} placeholder="Örn. Yıl sonu sayımı" onChange={(e) => setNote(e.target.value)} className="h-8 text-xs" />
      </label>

      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {net !== null ? <>Günlük hedef: <span className="font-semibold text-foreground">{formatMinutes(net)}</span></> : "Saatleri kontrol edin."}
        </p>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" onClick={onCancel} className="h-7 px-2.5 text-xs">Vazgeç</Button>
          <Button type="submit" disabled={saving} className="h-7 px-2.5 text-xs">
            {saving && <LoaderCircle className="size-3.5 animate-spin" aria-hidden />}
            {day ? "Kaydet" : "Ekle ve bildir"}
          </Button>
        </div>
      </div>
    </form>
  );
}
