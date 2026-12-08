"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Mail,
  Phone,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { PersonAvatar } from "@/components/person-avatar";
import {
  addDays,
  formatDayLong,
  formatTime,
  relativeDayLabel,
} from "@/lib/daily-entries";
import {
  fetchMyTeams,
  type MyTeam,
  type MyTeamMember,
  type MyTeamsOverview,
} from "@/lib/my-teams";
import { cn } from "@/lib/utils";

function fullName(person: MyTeamMember): string {
  return `${person.firstName} ${person.lastName}`;
}

/**
 * Ekibim: yöneticinin yönettiği ekipler ve üyeleri.
 * Her üyenin o gün rapor gönderip göndermediği görünür; rapor içeriği görünmez.
 */
export function MyTeamsScreen() {
  const [data, setData] = useState<MyTeamsOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async (date?: string) => {
    const requestId = ++requestRef.current;
    setIsLoading(true);

    try {
      const result = await fetchMyTeams(date);
      if (requestId !== requestRef.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (requestId === requestRef.current) {
        setError(err instanceof Error ? err.message : "Ekipler yüklenemedi.");
      }
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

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
      <div className="flex flex-col gap-3" aria-busy="true">
        <div className="h-12 rounded-lg bg-card motion-safe:animate-pulse" />
        <div className="h-64 rounded-xl bg-card motion-safe:animate-pulse" />
      </div>
    );
  }

  const isToday = data.date === data.today;
  const relative = relativeDayLabel(data.date, data.today);

  // Aynı kişi birden fazla ekipte olabilir; özet kişi başına sayılır.
  const people = new Map<number, MyTeamMember>();
  data.teams.forEach((team) =>
    team.members.forEach((member) => people.set(member.id, member)),
  );
  const total = people.size;
  const sent = [...people.values()].filter((p) => p.reportCount > 0).length;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Ekibim</h1>
          {total > 0 && (
            <span className="text-sm tabular-nums">
              <span className="font-semibold">{sent}</span>
              <span className="text-muted-foreground">
                /{total} kişi rapor gönderdi
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            aria-label="Önceki gün"
            onClick={() => void load(addDays(data.date, -1))}
            className="size-10 sm:size-8"
          >
            <ChevronLeft aria-hidden />
          </Button>
          <span className="flex min-w-[150px] flex-col items-center px-2 text-center leading-tight">
            <span className="text-sm font-medium capitalize">
              {formatDayLong(data.date)}
            </span>
            {relative && (
              <span className="text-xs text-muted-foreground">{relative}</span>
            )}
          </span>
          <Button
            variant="outline"
            aria-label="Sonraki gün"
            disabled={isToday}
            onClick={() => void load(addDays(data.date, 1))}
            className="size-10 sm:size-8"
          >
            <ChevronRight aria-hidden />
          </Button>
          {!isToday && (
            <Button
              variant="outline"
              onClick={() => void load()}
              className="h-10 px-3 sm:h-8"
            >
              Bugün
            </Button>
          )}
        </div>
      </header>

      {error && (
        <p className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      {data.teams.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-16 text-center text-sm text-muted-foreground">
          <Users className="size-7 text-subtle" aria-hidden />
          Yönettiğin bir ekip yok.
        </div>
      ) : (
        <div
          aria-busy={isLoading}
          className={cn(
            "grid gap-4 transition-opacity lg:grid-cols-2",
            isLoading && "opacity-60",
          )}
        >
          {data.teams.map((team) => (
            <TeamCard key={team.id} team={team} isToday={isToday} />
          ))}
        </div>
      )}
    </div>
  );
}

function TeamCard({ team, isToday }: { team: MyTeam; isToday: boolean }) {
  const sent = team.members.filter((m) => m.reportCount > 0).length;

  // Göndermeyenler üstte: yöneticinin önce onları görmesi için
  const members = [...team.members].sort(
    (a, b) =>
      Number(a.reportCount > 0) - Number(b.reportCount > 0) ||
      fullName(a).localeCompare(fullName(b), "tr"),
  );

  return (
    <section
      aria-label={team.name}
      className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Users className="size-4 text-muted-foreground" aria-hidden />
          {team.name}
        </h2>
        <span className="text-xs text-muted-foreground tabular-nums">
          {sent}/{team.members.length} gönderdi
        </span>
      </header>

      {members.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">
          Bu ekipte henüz üye yok.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {members.map((member) => (
            <li
              key={member.id}
              className="flex items-center gap-3 px-4 py-2"
            >
              <PersonAvatar
                person={{ id: member.id, firstName: member.firstName, lastName: member.lastName }}
                className="size-7 bg-secondary text-[11px] text-foreground"
              />

              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                {fullName(member)}
                {member.id === team.manager?.id && (
                  <span className="ml-1 text-xs font-normal text-muted-foreground">
                    (Yönetici)
                  </span>
                )}
              </span>

              {member.reportCount > 0 ? (
                <span className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-px text-[11px] font-medium text-emerald-700 tabular-nums dark:text-emerald-300">
                  Gönderdi · {formatTime(member.lastSubmittedAt!)}
                  {member.reportCount > 1 && ` · ${member.reportCount} rapor`}
                </span>
              ) : (
                <span className="shrink-0 rounded bg-warning-muted px-1.5 py-px text-[11px] font-medium text-warning">
                  {isToday ? "Henüz göndermedi" : "Göndermedi"}
                </span>
              )}

              <span className="flex shrink-0 items-center">
                {member.phone && (
                  <a
                    href={`tel:${member.phone}`}
                    aria-label={`${fullName(member)} kişisini ara`}
                    title={member.phone}
                    className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Phone className="size-3.5" aria-hidden />
                  </a>
                )}
                <a
                  href={`mailto:${member.email}`}
                  aria-label={`${fullName(member)} kişisine e-posta gönder`}
                  title={member.email}
                  className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Mail className="size-3.5" aria-hidden />
                </a>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}