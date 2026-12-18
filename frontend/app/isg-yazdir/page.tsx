"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LoaderCircle, Printer } from "lucide-react";

import RouteGuard from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  fetchIsgCalendar,
  ISG_KIND_LABEL,
  type IsgCalendar,
  type IsgEntry,
} from "@/lib/isg";

/**
 * İSG aylık ziyaret programının yazdırma / PDF sayfası (menüsüz, A4 yatay).
 * Takvimdeki "Yazdır / PDF" yeni sekmede bunu açar; sayfa yüklenince
 * tarayıcının yazdırma penceresi açılır, oradan "PDF olarak kaydet" seçilir.
 */
export default function IsgPrintPage() {
  return (
    <RouteGuard>
      <Suspense>
        <PrintView />
      </Suspense>
    </RouteGuard>
  );
}

const WEEKDAYS = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
];

function monthTitle(month: string): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1, 1)).toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function monthWeeks(month: string): string[][] {
  const [year, index] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, index - 1, 1));
  const last = new Date(Date.UTC(year, index, 0));
  const start = new Date(first);
  start.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
  const weeks: string[][] = [];
  for (
    let cursor = new Date(start);
    cursor <= last;
    cursor.setUTCDate(cursor.getUTCDate() + 7)
  ) {
    const week = WEEKDAYS.map((_, day) => {
      const date = new Date(cursor);
      date.setUTCDate(cursor.getUTCDate() + day);
      return date.toISOString().slice(0, 10);
    });
    if (week.some((date) => date.startsWith(month))) weeks.push(week);
  }
  return weeks;
}

function PrintView() {
  const params = useSearchParams();
  const month = params.get("ay") ?? new Date().toISOString().slice(0, 7);
  const expertId = Number(params.get("uzman")) || null;
  const [data, setData] = useState<IsgCalendar | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchIsgCalendar(month, expertId)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        // Yazı tipleri ve logo yüklensin, sonra yazdırma penceresi
        setTimeout(() => window.print(), 600);
      })
      .catch(
        (err) =>
          !cancelled &&
          setError(
            err instanceof ApiError ? err.message : "Program yüklenemedi.",
          ),
      );
    return () => {
      cancelled = true;
    };
  }, [month, expertId]);

  const firmById = useMemo(
    () => new Map((data?.firms ?? []).map((firm) => [firm.id, firm])),
    [data],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, IsgEntry[]>();
    for (const entry of [...(data?.entries ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.id - b.id,
    )) {
      map.set(entry.date, [...(map.get(entry.date) ?? []), entry]);
    }
    return map;
  }, [data]);
  const notes = useMemo(
    () => new Map((data?.dayNotes ?? []).map((note) => [note.date, note])),
    [data],
  );

  if (error) return <p className="p-8 text-sm text-destructive">{error}</p>;
  if (!data) {
    return (
      <p className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
        Program hazırlanıyor…
      </p>
    );
  }

  const visits = data.entries.filter((entry) => entry.kind === "VISIT");
  const ownFirms = data.firms.filter(
    (firm) => firm.isOwn && firm.status === "ACTIVE",
  );
  const planned = (firmId: number) =>
    visits.filter(
      (entry) => entry.firmId === firmId && entry.status !== "MISSED",
    ).length;
  const done = (firmId: number) =>
    visits.filter((entry) => entry.firmId === firmId && entry.status === "DONE")
      .length;

  return (
    <div className="isg-print mx-auto max-w-[1100px] bg-white p-6 text-[11px] text-slate-900">
      <style>{`
        @page { size: A4 landscape; margin: 10mm; }
        @media print {
          html, body { background: #fff !important; }
          .no-print { display: none !important; }
          .isg-print { padding: 0 !important; max-width: none !important; }
          .page-break { break-before: page; }
          tr, td { break-inside: avoid; }
        }
        .isg-print { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      `}</style>

      <div className="no-print mb-4 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
        <span>
          Yazdırma penceresinde hedef olarak “PDF olarak kaydet”i
          seçebilirsiniz.
        </span>
        <Button size="sm" onClick={() => window.print()}>
          <Printer aria-hidden />
          Yazdır / PDF
        </Button>
      </div>

      <header className="mb-3 flex items-end justify-between gap-4 border-b-2 border-[#0b3b4c] pb-2">
        <div>
          <p className="text-[10px] font-semibold tracking-widest text-[#2a9399] uppercase">
            İş Sağlığı ve Güvenliği
          </p>
          <h1 className="text-lg font-bold text-[#0b3b4c]">
            OSGB Firmaları Aylık Ziyaret Programı
          </h1>
          <p className="text-xs">
            <span className="font-semibold">
              {data.expert?.name ?? "Uzman"}
            </span>{" "}
            · <span className="capitalize">{monthTitle(month)}</span> ·{" "}
            {visits.filter((v) => v.status !== "MISSED").length} ziyaret ·{" "}
            {ownFirms.length} firma
          </p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/akkas-group-logo.png"
          alt="Akkaş Group"
          className="h-12 w-auto"
        />
      </header>

      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            {WEEKDAYS.map((day) => (
              <th
                key={day}
                className="border border-slate-300 bg-[#e2eef1] px-1.5 py-1 text-left font-semibold"
              >
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(month).map((week) => (
            <tr key={week[0]}>
              {week.map((date) => {
                if (!date.startsWith(month))
                  return (
                    <td
                      key={date}
                      className="border border-slate-300 bg-slate-100"
                    />
                  );
                const region = notes.get(date)?.text;
                const companion = notes.get(date)?.companion;
                return (
                  <td
                    key={date}
                    className="h-20 border border-slate-300 px-1.5 py-1 align-top"
                  >
                    <div className="mb-0.5 flex items-baseline gap-1.5">
                      <span className="font-bold text-[#0b3b4c]">
                        {new Date(`${date}T00:00:00Z`).toLocaleDateString(
                          "tr-TR",
                          {
                            day: "numeric",
                            month: "long",
                            weekday: "long",
                            timeZone: "UTC",
                          },
                        )}
                      </span>
                      {companion && (
                        <span className="truncate text-[9px] font-bold text-teal-700 uppercase">
                          {companion}
                        </span>
                      )}
                    </div>
                    {region && (
                      <div className="mb-0.5 truncate text-[9px] font-semibold text-slate-500 uppercase">
                        {region}
                      </div>
                    )}
                    <ul className="space-y-0.5">
                      {(byDay.get(date) ?? []).map((entry) => (
                        <li
                          key={entry.id}
                          className={
                            entry.kind !== "VISIT"
                              ? "text-slate-500 italic"
                              : entry.status === "MISSED"
                                ? "text-red-700 line-through"
                                : ""
                          }
                        >
                          {entry.kind === "VISIT"
                            ? (firmById.get(entry.firmId ?? 0)?.displayName ??
                              "Firma")
                            : `${ISG_KIND_LABEL[entry.kind]}${entry.note ? `: ${entry.note}` : ""}`}
                          {entry.withPhysician && (
                            <span className="ml-1 font-semibold text-sky-800">
                              DR
                            </span>
                          )}
                          {entry.status === "DONE" && (
                            <span className="ml-1 text-emerald-700">✓</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-1.5 text-[9px] text-slate-500">
        DR: işyeri hekimiyle birlikte · ✓ gidildi · üstü çizili: gidilmedi ·{" "}
        {data.plan
          ? `Yöneticiye gönderildi: ${new Date(data.plan.submittedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" })}`
          : "Henüz yöneticiye gönderilmedi"}{" "}
        · Akkaş Kokpit
      </p>

      <section className="page-break mt-6">
        <h2 className="mb-2 text-sm font-bold text-[#0b3b4c]">Firma listesi</h2>
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-[#e2eef1] text-left">
              {[
                "Firma",
                "İlçe",
                "İşyeri hekimi",
                "Aylık gereken",
                "Planlanan",
                "Gidilen",
              ].map((label) => (
                <th
                  key={label}
                  className="border border-slate-300 px-1.5 py-1 font-semibold"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ownFirms.map((firm) => {
              const count = planned(firm.id);
              return (
                <tr key={firm.id}>
                  <td className="border border-slate-300 px-1.5 py-0.5">
                    {firm.displayName}
                    {firm.name !== firm.displayName && (
                      <span className="block text-[9px] text-slate-500">
                        {firm.name}
                      </span>
                    )}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-0.5">
                    {firm.district ?? ""}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-0.5">
                    {firm.physicianName ?? ""}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-0.5 text-center">
                    {firm.monthlyVisits}
                  </td>
                  <td
                    className={`border border-slate-300 px-1.5 py-0.5 text-center ${count < firm.monthlyVisits ? "font-bold text-amber-700" : ""}`}
                  >
                    {count}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-0.5 text-center">
                    {done(firm.id)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
