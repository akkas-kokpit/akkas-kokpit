"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CircleAlert, Mail, Phone, Search, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PersonAvatar } from "@/components/person-avatar";
import { useSessionUser } from "@/components/auth/route-guard";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";
import { formatTime } from "@/lib/daily-entries";
import { leaveTypeLabel, type LeaveType } from "@/lib/my-teams";
import {
  fetchMyTeam,
  type MyTeam,
  type MyTeamLeave,
  type MyTeamMember,
  type MyTeamOverview,
} from "@/lib/my-team";
import {
  updateWorkLocation,
  WORK_LOCATION_LABELS,
  WORK_TYPE_LABELS,
  type WorkLocation,
} from "@/lib/personnel";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Sabitler ve yardımcılar                                             */
/* ------------------------------------------------------------------ */

/** Ekranda bu sırayla görünür */
const MODELS: WorkLocation[] = ["OFFICE", "HYBRID", "REMOTE", "FIELD"];

/** Çalışma modeli noktasının rengi (tasarım sistemi: petrol → turkuaz) */
const MODEL_DOT: Record<WorkLocation, string> = {
  OFFICE: "bg-primary",
  HYBRID: "bg-ring",
  REMOTE: "bg-chart-3",
  FIELD: "bg-chart-4",
};

/** Model kutularındaki açıklama */
const MODEL_HINT: Record<WorkLocation, string> = {
  OFFICE: "Her gün ofiste",
  HYBRID: "Ofis ve uzaktan",
  REMOTE: "Evden çalışır",
  FIELD: "Sahada çalışır",
};

/** Filtre: bir model, belirlenmemişler ya da hepsi */
type Filter = WorkLocation | "NONE" | "ALL";

/** Canlı durumun ne sıklıkla yenileneceği */
const REFRESH_MS = 2 * 60 * 1000;

function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`;
}

/** Türkçe büyük/küçük harf farkı olmadan arama */
function fold(text: string): string {
  return text.toLocaleLowerCase("tr-TR");
}

function nowHm(): string {
  return new Date().toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}

/** "Yıllık izin · öğleden sonra" gibi */
function leaveText(leave: MyTeamLeave): string {
  const type = leave.type ? leaveTypeLabel(leave.type as LeaveType) : "İzinli";
  if (leave.period === "MORNING") return `${type} · öğleden önce`;
  if (leave.period === "AFTERNOON") return `${type} · öğleden sonra`;
  if (leave.period === "HOURS") return `${type} · ${leave.startTime}–${leave.endTime}`;
  return type;
}

/** Giriş beklenmeyen çalışma modelleri: giriş yoksa uyarı çıkmaz */
function entryExpected(member: MyTeamMember): boolean {
  return member.workLocation !== "REMOTE" && member.workLocation !== "FIELD";
}

/* ------------------------------------------------------------------ */
/* Bugünkü durum                                                       */
/* ------------------------------------------------------------------ */

type Today = {
  main: string;
  /** Aynı satırda, soluk: "çalışıyor", "molada", "çıktı 18:03" */
  short: string | null;
  /** Fareyle üstüne gelince görünen ayrıntı */
  sub: string | null;
  dot: string;
  late: number;
  /** Özet sayımı için */
  kind: "IN" | "OUT" | "MISSING" | "LEAVE" | "NOT_EXPECTED" | "UNTRACKED";
};

function todayOf(member: MyTeamMember, now: string): Today {
  const a = member.attendance;

  if (a?.firstClockIn) {
    const how = a.isRemote ? "Uzaktan giriş" : "Ofis girişi";
    const state =
      a.status === "ON_BREAK"
        ? "molada"
        : a.status === "WORKING"
          ? "çalışıyor"
          : a.lastClockOut
            ? `çıktı ${formatTime(a.lastClockOut)}`
            : null;
    const working = a.status === "WORKING" || a.status === "ON_BREAK";
    return {
      main: `${formatTime(a.firstClockIn)} girdi`,
      short: [state, a.isRemote ? "uzaktan" : null].filter(Boolean).join(" · ") || null,
      sub: state ? `${how} · ${state}` : how,
      dot: a.status === "ON_BREAK" ? "bg-warning" : working ? "bg-ring" : "bg-subtle",
      late: a.lateMinutes,
      kind: working ? "IN" : "OUT",
    };
  }

  if (member.leave) {
    return { main: "İzinli", short: null, sub: leaveText(member.leave), dot: "bg-input", late: 0, kind: "LEAVE" };
  }

  if (!a) {
    return { main: "—", short: null, sub: "ÇSYS takibinde değil", dot: "bg-border", late: 0, kind: "UNTRACKED" };
  }

  if (!entryExpected(member)) {
    const where = member.workLocation === "FIELD" ? "Sahada" : "Home office";
    return { main: "Giriş yok", short: member.workLocation === "FIELD" ? "sahada" : "home office", sub: `${where} · giriş beklenmiyor`, dot: "bg-input", late: 0, kind: "NOT_EXPECTED" };
  }

  const start = a.shiftStart ?? member.shiftStart;
  return {
    main: "Henüz girmedi",
    short: null,
    sub: start ? `Mesai ${start}'${start <= now ? "te başladı" : "te başlıyor"}` : null,
    dot: "bg-destructive",
    late: 0,
    kind: "MISSING",
  };
}

/* ------------------------------------------------------------------ */
/* Ekran                                                               */
/* ------------------------------------------------------------------ */

/**
 * Ekibim: yöneticinin ekipleri. Kalıcı bilgiler (unvan, çalışma modeli,
 * mesai, çalışma şekli) ve bugünün canlı mesai durumu. Tarih seçilmez:
 * geçmiş günler kişinin Tüm Personel Takibi sayfasında.
 * Yönetici yalnız kendi ekiplerini, Admin bütün ekipleri ve "Ekipsiz"i görür.
 */
export function EkibimScreen() {
  const [data, setData] = useState<MyTeamOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState<Set<number>>(new Set());
  const [now, setNow] = useState(nowHm);
  const requestRef = useRef(0);

  const user = useSessionUser();
  // Tüm Personel Takibi: ekip yöneticisine otomatik açık, yalnız kendi ekibi
  const canOpenAttendance = !!user && hasPermission(user, "pdks:admin");

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    try {
      const result = await fetchMyTeam();
      if (requestId !== requestRef.current) return;
      setData(result);
      setNow(nowHm());
      setError(null);
    } catch (err) {
      if (requestId === requestRef.current) {
        setError(err instanceof Error ? err.message : "Ekipler yüklenemedi.");
      }
    }
  }, []);

  // İlk açılış, birkaç dakikada bir ve sekmeye dönünce yenilenir (canlı durum)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    const onFocus = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [load]);

  const teams = useMemo(() => data?.teams ?? [], [data]);
  const team: MyTeam | undefined =
    teams.find((item) => item.id === teamId) ?? teams[0];

  const searching = query.trim().length > 0;

  /** Arama varken bütün ekiplerde (kişi bir kez), yoksa seçili ekipte */
  const people = useMemo(() => {
    if (!searching) return team?.members ?? [];
    const q = fold(query.trim());
    const seen = new Map<number, MyTeamMember>();
    for (const t of teams) {
      for (const m of t.members) {
        if (!seen.has(m.id) && fold(fullName(m)).includes(q)) seen.set(m.id, m);
      }
    }
    return [...seen.values()];
  }, [searching, query, team, teams]);

  const rows = people.filter((m) =>
    filter === "ALL" ? true : filter === "NONE" ? !m.workLocation : m.workLocation === filter,
  );

  /* -------- Kaydetme -------- */

  /** Kişi birden fazla ekipte olabilir: her ekipte aynı değer görünür */
  const applyLocal = useCallback((ids: number[], value: WorkLocation | null) => {
    const set = new Set(ids);
    setData((current) =>
      current && {
        ...current,
        teams: current.teams.map((t) => ({
          ...t,
          members: t.members.map((m) => (set.has(m.id) ? { ...m, workLocation: value } : m)),
        })),
      },
    );
  }, []);

  const save = useCallback(
    async (members: MyTeamMember[], value: WorkLocation | null) => {
      if (members.length === 0) return;
      const ids = members.map((m) => m.id);
      const before = new Map(members.map((m) => [m.id, m.workLocation]));
      applyLocal(ids, value);
      setSaving((s) => new Set([...s, ...ids]));
      setNotice(null);

      const results = await Promise.allSettled(ids.map((id) => updateWorkLocation(id, value)));
      const failed = ids.filter((_, i) => results[i].status === "rejected");
      // Kaydedilemeyenler eski değerine döner
      for (const id of failed) applyLocal([id], before.get(id) ?? null);

      setSaving((s) => {
        const next = new Set(s);
        ids.forEach((id) => next.delete(id));
        return next;
      });

      if (failed.length > 0) {
        const first = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
        const reason = first.reason instanceof Error ? first.reason.message : "";
        setError(
          failed.length === ids.length
            ? reason || "Çalışma modeli kaydedilemedi."
            : `${failed.length} kişinin çalışma modeli kaydedilemedi. ${reason}`,
        );
      } else {
        setError(null);
        if (ids.length > 1) {
          setNotice(`${ids.length} kişinin çalışma modeli ${value ? WORK_LOCATION_LABELS[value] : "boş"} yapıldı.`);
        }
      }
    },
    [applyLocal],
  );

  /* -------- Seçim -------- */

  const visibleIds = rows.map((m) => m.id);
  const allChecked = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const selectedMembers = people.filter((m) => selected.has(m.id));

  const toggle = (id: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((s) => {
      const next = new Set(s);
      visibleIds.forEach((id) => (allChecked ? next.delete(id) : next.add(id)));
      return next;
    });

  const pickTeam = (id: number) => {
    setTeamId(id);
    setSelected(new Set());
    setQuery("");
  };

  /* -------- Yükleniyor / hata / boş -------- */

  if (!data) {
    if (error) {
      return (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-warning-border bg-warning-muted p-5 text-warning">
          <p className="flex items-start gap-2.5">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </p>
          <Button variant="outline" onClick={() => void load()}>
            Tekrar dene
          </Button>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <div className="h-14 rounded-lg bg-card motion-safe:animate-pulse" />
        <div className="h-24 rounded-xl bg-card motion-safe:animate-pulse" />
        <div className="h-96 rounded-xl bg-card motion-safe:animate-pulse" />
      </div>
    );
  }

  if (teams.length === 0 || !team) {
    return (
      <div className="flex flex-col gap-4">
        <ScreenHeader query={query} onQuery={setQuery} disabled />
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-16 text-center text-sm text-muted-foreground">
          <Users className="size-7 text-subtle" aria-hidden />
          Yönettiğin bir ekip yok.
        </div>
      </div>
    );
  }

  /* -------- Özetler -------- */

  const countModel = (key: Filter) =>
    people.filter((m) => (key === "NONE" ? !m.workLocation : m.workLocation === key)).length;

  const todays = people.map((m) => todayOf(m, now));
  const todayIn = todays.filter((t) => t.kind === "IN").length;
  const todayLate = todays.filter((t) => t.late > 0).length;
  const todayMissing = todays.filter((t) => t.kind === "MISSING").length;
  const todayLeave = todays.filter((t) => t.kind === "LEAVE").length;
  const showRail = teams.length > 1;
  // Kimsede olmayan bilgi için boş "—" sütunu gösterilmez
  const showToday = people.some((m) => m.attendance || m.leave);
  const showShift = people.some((m) => m.shiftStart && m.shiftEnd);
  const showWorkType = people.some((m) => m.workType);
  const month = data.today.slice(0, 7);

  return (
    <div className="flex flex-col gap-4">
      <ScreenHeader query={query} onQuery={setQuery} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" role="group" aria-label="Çalışma modeline göre süz">
        {([...MODELS, "NONE"] as Filter[]).map((key) => {
          const count = countModel(key);
          const warn = key === "NONE";
          const active = filter === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(active ? "ALL" : key)}
              className={cn(
                "flex flex-col gap-1 rounded-xl border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                active
                  ? "border-primary ring-1 ring-primary"
                  : warn && count > 0
                    ? "border-warning-border"
                    : "border-border hover:border-input",
                warn && count > 0 ? "bg-warning-muted" : "bg-card",
              )}
            >
              <span className="flex items-center gap-2 text-sm font-medium">
                <span
                  className={cn("size-2 rounded-full", key === "NONE" ? "bg-warning" : MODEL_DOT[key as WorkLocation])}
                  aria-hidden
                />
                {key === "NONE" ? "Belirlenmemiş" : WORK_LOCATION_LABELS[key as WorkLocation]}
              </span>
              <span className="font-mono text-2xl leading-8 font-medium tabular-nums">{count}</span>
              <span className="text-xs text-muted-foreground">
                {key === "NONE" ? (count > 0 ? "Seçim bekliyor" : "Hepsi belirlendi") : MODEL_HINT[key as WorkLocation]}
              </span>
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-border bg-accent px-3 py-2 text-sm">
          <Check className="size-4 shrink-0 text-ring" aria-hidden />
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-start gap-4">
        {showRail && (
          <nav
            aria-label="Ekipler"
            className="flex w-full flex-col gap-1 rounded-xl border border-border bg-card p-3 lg:w-[240px] lg:shrink-0"
          >
            <p className="mx-2 mt-1 mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Ekipler
            </p>
            {teams.map((t) => {
              const done = t.members.filter((m) => m.workLocation).length;
              const size = t.members.length;
              const active = !searching && t.id === team.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => pickTeam(t.id)}
                  className={cn(
                    "flex w-full flex-col gap-2 rounded-lg px-2.5 py-2.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    active ? "bg-accent" : "hover:bg-secondary",
                  )}
                >
                  <span className="flex items-center justify-between gap-2 text-sm font-medium">
                    <span className="truncate">{t.name}</span>
                    <span className="shrink-0 font-mono text-xs font-normal text-muted-foreground tabular-nums">
                      {done}/{size}
                    </span>
                  </span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-secondary">
                    <span
                      className={cn("block h-full rounded-full", done === size ? "bg-ring" : "bg-primary")}
                      style={{ width: `${size ? Math.round((done / size) * 100) : 0}%` }}
                    />
                  </span>
                </button>
              );
            })}
          </nav>
        )}

        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-border px-5 py-4">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-lg font-semibold">
                {searching ? `"${query.trim()}" için sonuçlar` : team.name}
              </h2>
              <p className="text-[13px] text-muted-foreground">
                {searching
                  ? `Bütün ekiplerde ${people.length} kişi`
                  : [team.manager ? `Yönetici: ${team.manager.fullName}` : null, `${people.length} kişi`]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
              {showToday && (
                <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <span className="size-2 rounded-full bg-ring ring-[3px] ring-accent" aria-hidden />
                    Bugün · <span className="font-mono">{now}</span>
                  </span>
                  <span>
                    <strong className="font-semibold">{todayIn}</strong> mesaide
                  </span>
                  {todayLate > 0 && (
                    <span className="text-warning">
                      <strong className="font-semibold">{todayLate}</strong> geç geldi
                    </span>
                  )}
                  {todayMissing > 0 && (
                    <span className="text-warning">
                      <strong className="font-semibold">{todayMissing}</strong> henüz girmedi
                    </span>
                  )}
                  {todayLeave > 0 && (
                    <span className="text-muted-foreground">
                      <strong className="font-semibold">{todayLeave}</strong> izinli
                    </span>
                  )}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Çalışma modeline göre süz">
              {(
                [
                  ["ALL", "Tümü"],
                  ...MODELS.map((k) => [k, WORK_LOCATION_LABELS[k]] as const),
                  ["NONE", "Belirlenmemiş"],
                ] as [Filter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => setFilter(filter === key ? "ALL" : key)}
                  className={cn(
                    "inline-flex h-8 items-center rounded-full border px-3.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    filter === key
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-card hover:bg-secondary",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {selectedMembers.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 bg-primary px-4 py-2 text-primary-foreground">
              <span className="text-sm font-medium">{selectedMembers.length} kişi seçildi</span>
              <span className="text-[13px] text-sidebar-foreground">Çalışma modelini ata:</span>
              <div className="flex flex-wrap gap-1.5">
                {MODELS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      void save(selectedMembers, key);
                      setSelected(new Set());
                    }}
                    className="h-7 rounded-md border border-sidebar-border bg-sidebar-accent px-3 text-[13px] font-medium hover:bg-sidebar-accent/80 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
                  >
                    {WORK_LOCATION_LABELS[key]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="ml-auto h-8 px-2 text-[13px] text-sidebar-foreground underline focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
              >
                Seçimi kaldır
              </button>
            </div>
          )}

          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              {people.length === 0
                ? searching
                  ? "Bu isimde kimse bulunamadı."
                  : "Bu ekipte henüz kimse yok."
                : "Bu filtrede kimse yok."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-muted/40 text-left text-[13px] font-semibold text-muted-foreground">
                    <th scope="col" className="w-12 border-b border-border py-3 pl-5">
                      <input
                        type="checkbox"
                        aria-label="Listedekilerin hepsini seç"
                        checked={allChecked}
                        onChange={toggleAll}
                        className="size-4 accent-primary"
                      />
                    </th>
                    <th scope="col" className="border-b border-border px-3 py-3">Çalışan</th>
                    {showToday && <th scope="col" className="border-b border-border px-3 py-3">Bugün</th>}
                    <th scope="col" className="border-b border-border px-3 py-3">Çalışma modeli</th>
                    {showShift && <th scope="col" className="border-b border-border px-3 py-3">Mesai</th>}
                    {showWorkType && <th scope="col" className="border-b border-border px-3 py-3">Çalışma şekli</th>}
                    <th scope="col" className="border-b border-border py-3 pr-5 pl-3 text-right">İletişim</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((member, index) => (
                    <MemberRow
                      key={member.id}
                      member={member}
                      today={todayOf(member, now)}
                      isManager={!searching && member.id === team.manager?.id}
                      last={index === rows.length - 1}
                      checked={selected.has(member.id)}
                      onToggle={() => toggle(member.id)}
                      saving={saving.has(member.id)}
                      onChange={(value) => void save([member], value)}
                      showToday={showToday}
                      showShift={showShift}
                      showWorkType={showWorkType}
                      attendanceHref={
                        canOpenAttendance && member.attendance
                          ? `/csys/personel-takibi/${member.id}?ay=${month}`
                          : null
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Parçalar                                                            */
/* ------------------------------------------------------------------ */

function ScreenHeader({
  query,
  onQuery,
  disabled = false,
}: {
  query: string;
  onQuery: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Ekibim</h1>
        <p className="text-sm text-muted-foreground">
          Ekiplerinin çalışma modelini buradan belirlersin; bugün kimin mesaide olduğunu da görürsün.
        </p>
      </div>
      {!disabled && (
        <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-card px-3 focus-within:ring-2 focus-within:ring-ring sm:w-80">
          <Search className="size-4 shrink-0 text-subtle" aria-hidden />
          <span className="sr-only">Kişi ara</span>
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Kişi ara"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
          />
        </label>
      )}
    </header>
  );
}

function MemberRow({
  member,
  today,
  isManager,
  last,
  checked,
  onToggle,
  saving,
  onChange,
  attendanceHref,
  showToday,
  showShift,
  showWorkType,
}: {
  member: MyTeamMember;
  today: Today;
  isManager: boolean;
  last: boolean;
  checked: boolean;
  onToggle: () => void;
  saving: boolean;
  onChange: (value: WorkLocation | null) => void;
  attendanceHref: string | null;
  showToday: boolean;
  showShift: boolean;
  showWorkType: boolean;
}) {
  const name = fullName(member);
  const cell = cn("px-3 py-3 align-middle", !last && "border-b border-border");

  const todayContent = (
    <span className="flex flex-col gap-0.5 text-left">
      <span className="flex items-center gap-2 whitespace-nowrap">
        <span className={cn("size-2 shrink-0 rounded-full", today.dot)} aria-hidden />
        <span className="font-medium">{today.main}</span>
        {today.late > 0 && (
          <span className="rounded-md border border-warning-border bg-warning-muted px-1.5 text-xs leading-5 font-semibold text-warning">
            Geç {today.late} dk
          </span>
        )}
      </span>
      {today.sub && <span className="pl-4 text-[13px] text-muted-foreground">{today.sub}</span>}
    </span>
  );

  return (
    <tr className="hover:bg-muted/30">
      <td className={cn(cell, "pr-0 pl-5")}>
        <input
          type="checkbox"
          aria-label={`${name}: seç`}
          checked={checked}
          onChange={onToggle}
          className="size-4 accent-primary"
        />
      </td>

      <td className={cell}>
        <div className="flex min-w-0 items-center gap-3">
          <PersonAvatar
            person={{ id: member.id, firstName: member.firstName, lastName: member.lastName }}
            className="size-9 bg-secondary text-xs font-semibold text-primary"
          />
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-2">
              <span className="truncate font-medium">{name}</span>
              {isManager && (
                <span className="shrink-0 rounded-md bg-accent px-1.5 text-xs leading-5 font-semibold text-primary">
                  Yönetici
                </span>
              )}
            </span>
            {member.jobTitle && <span className="truncate text-[13px] text-muted-foreground">{member.jobTitle}</span>}
          </span>
        </div>
      </td>

      {showToday && (
      <td className={cell}>
        {attendanceHref ? (
          <Link
            href={attendanceHref}
            title="Mesai ayrıntıları"
            className="inline-flex rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:[&_.font-medium]:underline"
          >
            {todayContent}
          </Link>
        ) : (
          <div className="inline-flex">{todayContent}</div>
        )}
      </td>
      )}

      <td className={cell}>
        <label className="relative inline-flex items-center">
          <span className="sr-only">{name}: çalışma modeli</span>
          <span
            className={cn(
              "pointer-events-none absolute left-3 size-2 rounded-full",
              member.workLocation ? MODEL_DOT[member.workLocation] : "bg-warning",
            )}
            aria-hidden
          />
          <select
            value={member.workLocation ?? ""}
            disabled={saving}
            onChange={(e) => onChange((e.target.value || null) as WorkLocation | null)}
            className={cn(
              "h-9 w-[180px] cursor-pointer appearance-none rounded-lg border pr-8 pl-7 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
              member.workLocation ? "border-input bg-card" : "border-warning-border bg-warning-muted",
            )}
          >
            <option value="">Belirlenmemiş</option>
            {MODELS.map((key) => (
              <option key={key} value={key}>
                {WORK_LOCATION_LABELS[key]}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 size-4 text-muted-foreground" aria-hidden />
        </label>
      </td>

      {showShift && (
        <td className={cn(cell, "font-mono text-[13px] whitespace-nowrap tabular-nums")}>
          {member.shiftStart && member.shiftEnd ? `${member.shiftStart} – ${member.shiftEnd}` : "—"}
        </td>
      )}

      {showWorkType && (
        <td className={cn(cell, "text-[13px] whitespace-nowrap text-muted-foreground")}>
          {member.workType ? WORK_TYPE_LABELS[member.workType] : "—"}
        </td>
      )}

      <td className={cn(cell, "pr-5 text-right")}>
        <span className="inline-flex gap-1">
          {member.phone && (
            <a
              href={`tel:${member.phone}`}
              aria-label={`${name} kişisini ara`}
              title={member.phone}
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Phone className="size-4" aria-hidden />
            </a>
          )}
          <a
            href={`mailto:${member.email}`}
            aria-label={`${name} kişisine e-posta gönder`}
            title={member.email}
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Mail className="size-4" aria-hidden />
          </a>
        </span>
      </td>
    </tr>
  );
}
