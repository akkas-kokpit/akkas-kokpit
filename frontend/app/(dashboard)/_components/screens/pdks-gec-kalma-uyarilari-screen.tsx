"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlarmClock, Loader2, RefreshCw } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import {
  fetchLateAlerts,
  formatLateMinutes,
  formatPdksTime,
  markLateAlertsSeen,
  type PdksLateAlert,
} from "@/lib/pdks";

import { hasPermission } from "../../_lib/permissions";

const WEEKDAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
const dateTime = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul",
});

function dayLabel(date: string) {
  const [, m, d] = date.split("-");
  return `${d}.${m} ${WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]}`;
}

function weekLabel(weekStart: string) {
  const [, m, d] = weekStart.split("-");
  return `${d}.${m} haftası`;
}

/**
 * Geç Kalma Uyarıları: haftada 2'den fazla geç kalan personel için Erkan Bey'e
 * ve bölüm yöneticisine düşen uyarılar. Sayfa açılınca hepsi görüldü sayılır.
 */
export function PdksGecKalmaUyarilariScreen() {
  const user = useSessionUser();
  const canOpenReport = hasPermission(user, "pdks:admin");
  const [alerts, setAlerts] = useState<PdksLateAlert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchLateAlerts()
      .then((list) => {
        if (cancelled) return;
        setAlerts(list);
        setError(null);
        // Liste geldikten sonra görüldü işaretlenir; yeni olanlar bu açılışta vurgulu kalır
        if (list.some((alert) => !alert.seenAt)) void markLateAlertsSeen().catch(() => {});
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Uyarılar yüklenemedi.");
      });
    return () => { cancelled = true; };
  }, [reload]);

  return (
    <main className="w-full min-w-0 space-y-3 pb-6 text-[#142b43] dark:text-foreground">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
              <AlarmClock className="h-4 w-4" />
            </span>
            Geç Kalma Uyarıları
          </h1>
          <p className="mt-1 text-xs text-[#60748b] dark:text-muted-foreground">
            Bir hafta içinde 2 kereden fazla geç kalan personel. Uyarı, kişinin bölüm yöneticisine ve Erkan Bey&apos;e gelir.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setReload((n) => n + 1)}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-[#07616a] px-3 text-xs font-medium text-white hover:bg-[#064e56]"
        >
          <RefreshCw className="h-4 w-4" /> Yenile
        </button>
      </header>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {!alerts && !error && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#dce6eb] bg-white p-10 text-sm text-[#60748b] dark:border-border dark:bg-card">
          <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
        </div>
      )}

      {alerts?.length === 0 && (
        <div className="rounded-xl border border-[#dce6eb] bg-white p-10 text-center text-sm text-[#60748b] dark:border-border dark:bg-card">
          Son 60 günde geç kalma uyarısı yok.
        </div>
      )}

      {alerts && alerts.length > 0 && (
        <ul className="space-y-2">
          {alerts.map((alert) => {
            const name = `${alert.employee.firstName} ${alert.employee.lastName}`;
            const total = alert.days.reduce((sum, day) => sum + day.minutes, 0);
            const isNew = !alert.seenAt;
            return (
              <li
                key={alert.id}
                className={`rounded-xl border bg-white p-3 shadow-sm dark:bg-card ${isNew ? "border-amber-300 dark:border-amber-700" : "border-[#dce6eb] dark:border-border"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {isNew && (
                        <span className="mr-1.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Yeni</span>
                      )}
                      {name} bu hafta {alert.lateCount}. kez geç kaldı
                    </p>
                    <p className="mt-0.5 text-xs text-[#60748b] dark:text-muted-foreground">
                      {[alert.employee.departments.join(", "), weekLabel(alert.weekStart), `Toplam gecikme ${formatLateMinutes(total)}`, dateTime.format(new Date(alert.createdAt))]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {canOpenReport && (
                    <Link
                      href={`/csys/personel-takibi/${alert.employee.id}?ay=${alert.days[alert.days.length - 1]?.date.slice(0, 7) ?? alert.weekStart.slice(0, 7)}`}
                      className="rounded-md border border-[#b9dde3] px-2 py-1 text-xs font-semibold text-[#07616a] hover:bg-[#e9f5f7] dark:border-border dark:text-primary dark:hover:bg-accent"
                    >
                      Aylık Rapor
                    </Link>
                  )}
                </div>

                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[360px] text-xs">
                    <thead className="text-left text-[11px] text-[#7c8da0] dark:text-muted-foreground">
                      <tr>
                        <th className="py-1 pr-3 font-medium">Gün</th>
                        <th className="py-1 pr-3 font-medium">Mesai</th>
                        <th className="py-1 pr-3 font-medium">Giriş</th>
                        <th className="py-1 font-medium">Gecikme</th>
                      </tr>
                    </thead>
                    <tbody>
                      {alert.days.map((day) => (
                        <tr key={day.date} className="border-t border-[#eef2f5] dark:border-border">
                          <td className="py-1.5 pr-3 tabular-nums">{dayLabel(day.date)}</td>
                          <td className="py-1.5 pr-3 tabular-nums text-[#60748b] dark:text-muted-foreground">{day.shiftStart}</td>
                          <td className="py-1.5 pr-3 font-medium tabular-nums">{formatPdksTime(day.clockIn)}</td>
                          <td className="py-1.5 font-semibold tabular-nums text-amber-700 dark:text-amber-300">{formatLateMinutes(day.minutes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
