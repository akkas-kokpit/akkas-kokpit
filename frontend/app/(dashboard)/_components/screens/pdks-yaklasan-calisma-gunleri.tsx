"use client";

import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";

import { fetchMyPdksSpecialDays, type PdksMySpecialDay } from "@/lib/pdks-special-days";

const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

function dayText(day: PdksMySpecialDay, today: string) {
  if (day.date === today) return "Bugün";
  const text = new Date(`${day.date}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
  return `${text} ${WEEKDAYS[day.weekday]}`;
}

/**
 * Mesai Takibim: kişinin yaklaşan özel çalışma günleri (ör. cumartesi mesaisi).
 * Yoksa hiçbir şey göstermez.
 */
export function PdksYaklasanCalismaGunleri() {
  const [days, setDays] = useState<PdksMySpecialDay[]>([]);

  useEffect(() => {
    let alive = true;
    fetchMyPdksSpecialDays()
      .then((result) => { if (alive) setDays(result); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  if (days.length === 0) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());

  return (
    <section className="flex items-start gap-2 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs text-teal-900 dark:border-teal-800 dark:bg-teal-950/30 dark:text-teal-100">
      <CalendarPlus className="mt-0.5 size-4 shrink-0 text-teal-700 dark:text-teal-300" aria-hidden />
      <div className="min-w-0">
        <p className="font-semibold">Özel çalışma {days.length > 1 ? "günleri" : "günü"}</p>
        <ul className="mt-0.5 flex flex-col gap-0.5">
          {days.map((day) => (
            <li key={day.id}>
              <span className="font-medium">{dayText(day, today)}</span>{" "}
              <span className="tabular-nums">{day.startTime}–{day.endTime}</span>
              <span className="text-teal-800/80 dark:text-teal-200/80"> · {day.breakText}{day.note ? ` · ${day.note}` : ""}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
