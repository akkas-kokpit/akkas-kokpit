"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { formatPdksTime } from "@/lib/pdks";

const labels: Record<string, string> = {
  QR_IN: "QR ile giriş",
  REMOTE_IN: "Uzaktan mesai başladı",
  CLOCK_IN: "Mesai başladı",
  QR_OUT: "QR ile çıkış",
  AUTO_OUT: "Otomatik sonlandırıldı",
  CLOCK_OUT: "Çıkış kaydedildi",
  BUTTON_OUT: "Butonla çıkış yaptı",
};

type Employee = {
  userId: number;
  firstName: string;
  lastName: string;
  activities: { id: number; occurredAt: string; kind: string; latitude: number | null; longitude: number | null }[];
};

function istanbulDate() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export default function AktiviteTakibiPage() {
  const [date, setDate] = useState(istanbulDate);
  const [items, setItems] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase("tr-TR");
  const visibleEmployees = items.filter(({ firstName, lastName }) =>
    `${firstName} ${lastName}`.toLocaleLowerCase("tr-TR").includes(query),
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    apiFetch<{ data: { items: Employee[] } }>(
      `/pdks/admin/employees?date=${encodeURIComponent(date)}`,
      { signal: controller.signal },
    ).then(({ data }) => {
      if (!controller.signal.aborted) setItems(data.items);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Aktiviteler yüklenemedi.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [date, refresh]);

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-900">Aktivite Takibi</h1>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm">
            Personel ara
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder="Ad veya soyad" className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
          </label>
          <label className="grid gap-1 text-sm">Tarih
            <input type="date" value={date} max={istanbulDate()} onChange={(event) => {
              if (event.target.value) setDate(event.target.value);
            }} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
          </label>
          <button type="button" onClick={() => setRefresh((value) => value + 1)} disabled={loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50">Yenile</button>
        </div>
      </header>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && <p role="status" className="text-sm text-slate-600">Yükleniyor…</p>}
      {!loading && !error && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className="bg-slate-50 text-slate-700">
              <tr><th scope="col" className="px-4 py-3">Personel</th><th scope="col" className="px-4 py-3">Giriş ve çıkış işlemleri</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleEmployees.map((employee) => (
                <tr key={employee.userId}>
                  <th scope="row" className="px-4 py-3 align-top font-medium">{employee.firstName} {employee.lastName}</th>
                  <td className="px-4 py-3">
                    {employee.activities?.length ? (
                      <ul className="space-y-1">
                        {employee.activities.map((activity) => (
                          <li key={activity.id} className="flex items-center gap-3">
                            <time dateTime={activity.occurredAt} className="tabular-nums text-slate-700">{formatPdksTime(activity.occurredAt)}</time>
                            <span className={activity.kind === "AUTO_OUT" ? "font-medium text-amber-800" : "text-slate-900"}>{labels[activity.kind] ?? "Mesai işlemi"}</span>
                            <span className="text-xs text-slate-600 tabular-nums">
                              {activity.latitude != null && activity.longitude != null
                                ? `${activity.latitude.toFixed(6)}, ${activity.longitude.toFixed(6)}`
                                : "Konum yok"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : <span className="text-slate-500">Kayıt yok</span>}
                  </td>
                </tr>
              ))}
              {!visibleEmployees.length && <tr><td colSpan={2} className="px-4 py-4 text-slate-500">{query ? "Aramaya uygun personel bulunamadı." : "Listelenecek personel yok."}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
