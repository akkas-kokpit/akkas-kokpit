"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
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
  departments?: string[];
  status?: string;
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
  const [activityStatus, setActivityStatus] = useState("");
  const [activityDepartment, setActivityDepartment] = useState("");
  const activityDepartments = [...new Set(items.flatMap((employee) => employee.departments ?? []))]
    .sort((a, b) => a.localeCompare(b, "tr"));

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

  const departmentOf = (employee: (typeof items)[number]) =>
    employee.departments?.filter(Boolean).slice().sort((a, b) => a.localeCompare(b, "tr"))[0];

  const sortedEmployees = [...visibleEmployees].sort((a, b) => {
    const firstDepartment = departmentOf(a);
    const secondDepartment = departmentOf(b);
    if (firstDepartment === undefined && secondDepartment !== undefined) return 1;
    if (firstDepartment !== undefined && secondDepartment === undefined) return -1;
    return (firstDepartment ?? "").localeCompare(secondDepartment ?? "", "tr") ||
      a.firstName.localeCompare(b.firstName, "tr") || a.lastName.localeCompare(b.lastName, "tr");
  });

  const activityFilterRows = sortedEmployees.filter((employee) => {
    const name = `${employee.firstName} ${employee.lastName}`.toLocaleLowerCase("tr-TR");
    return name.includes(search.trim().toLocaleLowerCase("tr-TR")) &&
      (!activityStatus || employee.status === activityStatus) &&
      (!activityDepartment || employee.departments?.includes(activityDepartment));
  });

  return (
    <section className="space-y-4">
      <header className="space-y-2.5 rounded-xl border border-[#dce8ed] dark:border-border bg-white dark:bg-card p-3">
        <h1 className="text-lg font-semibold text-[#183047] dark:text-foreground">Aktivite Takibi</h1>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Tarih" value={date} max={istanbulDate()}
            onChange={(event) => { if (event.target.value) setDate(event.target.value); }}
            className="h-10 rounded-xl border border-[#d8e2e9] dark:border-border bg-white dark:bg-card px-3 text-sm text-[#21374b] dark:text-foreground focus:border-[#228b93]" />
          <button type="button" onClick={() => setRefresh((value) => value + 1)} disabled={loading}
            className="h-10 rounded-xl border border-[#d8e2e9] dark:border-border bg-white dark:bg-card px-3 text-sm text-[#21374b] dark:text-foreground hover:bg-slate-50 dark:hover:bg-accent disabled:opacity-50">Yenile</button>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_12rem]">
          <div className="relative col-span-2 min-w-0 sm:col-span-1">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8da0af] dark:text-muted-foreground" />
            <input type="search" aria-label="Personel ara" placeholder="Personel ara (ad, soyad...)"
              value={search} onChange={(event) => setSearch(event.target.value)}
              className="h-10 w-full min-w-0 rounded-xl border border-[#d8e2e9] dark:border-border bg-white dark:bg-card pl-9 pr-3 text-sm text-[#21374b] dark:text-foreground placeholder:text-[#92a0ae] dark:placeholder:text-muted-foreground focus:border-[#228b93]" />
          </div>
          <select aria-label="Mesai durumuna göre filtrele" value={activityStatus}
            onChange={(event) => setActivityStatus(event.target.value)}
            className="h-10 w-full min-w-0 rounded-xl border border-[#d8e2e9] dark:border-border bg-white dark:bg-card px-3 text-sm text-[#21374b] dark:text-foreground focus:border-[#228b93]">
            <option value="">Tüm Durumlar</option>
            <option value="WORKING">Çalışıyor</option>
            <option value="ON_BREAK">Molada</option>
            <option value="COMPLETED">Tamamlandı</option>
            <option value="NOT_STARTED">Başlamadı</option>
          </select>
          <select aria-label="Departmana göre filtrele" value={activityDepartment}
            onChange={(event) => setActivityDepartment(event.target.value)}
            className="h-10 w-full min-w-0 rounded-xl border border-[#d8e2e9] dark:border-border bg-white dark:bg-card px-3 text-sm text-[#21374b] dark:text-foreground focus:border-[#228b93]">
            <option value="">Tüm departmanlar</option>
            {activityDepartments.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
      </header>
      {error && <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {loading && <p role="status" className="text-sm text-slate-600 dark:text-muted-foreground">Yükleniyor…</p>}
      {!loading && !error && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className="bg-slate-50 dark:bg-muted text-slate-700 dark:text-foreground">
              <tr><th scope="col" className="px-4 py-3">Personel</th><th scope="col" className="px-4 py-3">Giriş ve çıkış işlemleri</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-border">
              {activityFilterRows.map((employee) => (
                <tr key={employee.userId}>
                  <th scope="row" className="px-4 py-3 align-top font-medium">{employee.firstName} {employee.lastName}<span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-muted-foreground">{departmentOf(employee) ?? "Departman belirtilmemiş"}</span></th>
                  <td className="px-4 py-3">
                    {employee.activities?.length ? (
                      <ul className="space-y-1">
                        {employee.activities.map((activity) => (
                          <li key={activity.id} className="flex items-center gap-3">
                            <time dateTime={activity.occurredAt} className="tabular-nums text-slate-700 dark:text-foreground">{formatPdksTime(activity.occurredAt)}</time>
                            <span className={activity.kind === "AUTO_OUT" ? "font-medium text-amber-800 dark:text-amber-300" : "text-slate-900 dark:text-foreground"}>{labels[activity.kind] ?? "Mesai işlemi"}</span>
                            <span className="text-xs text-slate-600 dark:text-muted-foreground tabular-nums">
                              {activity.latitude != null && activity.longitude != null
                                ? `${activity.latitude.toFixed(6)}, ${activity.longitude.toFixed(6)}`
                                : "Konum yok"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : <span className="text-slate-500 dark:text-muted-foreground">Kayıt yok</span>}
                  </td>
                </tr>
              ))}
              {!activityFilterRows.length && <tr><td colSpan={2} className="px-4 py-4 text-slate-500 dark:text-muted-foreground">{query ? "Aramaya uygun personel bulunamadı." : "Listelenecek personel yok."}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
