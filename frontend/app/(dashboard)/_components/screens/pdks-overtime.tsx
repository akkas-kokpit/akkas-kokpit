"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { getPdksActionLocation } from "@/lib/pdks-location";
import { formatPdksDuration, type PdksToday } from "@/lib/pdks";

type OvertimeRequest = {
  id: number;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  sessionId: number | null;
};

type OvertimeData = {
  mine: OvertimeRequest | null;
  pending: Array<OvertimeRequest & { user: { firstName: string; lastName: string } }>;
};

export function PdksOvertime({
  today, onChanged,
}: {
  today?: PdksToday;
  onChanged?: () => Promise<void>;
}) {
  const [data, setData] = useState<OvertimeData>();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const managerView = today === undefined;
  const endpoint = managerView ? "/pdks/overtime/requests" : "/pdks/overtime";

  const refresh = useCallback(async () => {
    const result = await apiFetch<{ data: OvertimeData }>(endpoint);
    setData(result.data);
  }, [endpoint]);

  useEffect(() => {
    const reload = () => void refresh().catch(() => {
      setError("Ek mesai talepleri yüklenemedi.");
    });
    reload();
    const timer = window.setInterval(reload, 30_000);
    return () => window.clearInterval(timer);
  }, [refresh, today?.date]);

  async function submit(path: string, body?: object) {
    setBusy(true);
    setError(undefined);
    try {
      const payload = path === "/pdks/overtime/start" ? await getPdksActionLocation() : body;
      await apiFetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload && JSON.stringify(payload),
      });
      await Promise.all([refresh(), onChanged?.()]);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Ek mesai işlemi yapılamadı.");
    } finally {
      setBusy(false);
    }
  }

  const mine = data?.mine;
  const targetReached = today !== undefined && today.netSeconds >= today.dailyTargetMinutes * 60;
  const pending = data?.pending ?? [];

  const buttonClass = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50";

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      {!managerView && <h2 className="text-sm font-semibold text-slate-900">Ek Mesai Talebi</h2>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!managerView && data && !targetReached && !mine && (
        <p className="text-sm text-slate-600">8 saat 40 dakika net çalışma tamamlandığında ek mesai talebi gönderebilirsiniz.</p>
      )}
      {!data && !error && <p role="status" className="text-sm text-slate-600">Yükleniyor…</p>}
      {managerView && data && !pending.length && (
        <p className="text-sm text-slate-600">Bugün ekibinizde onay bekleyen ek mesai talebi yok.</p>
      )}
      {!managerView && data && targetReached && !mine && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          void submit("/pdks/overtime", { reason });
        }}>
          <label className="grid min-w-0 flex-1 gap-1 text-sm">
            Ek mesai gerekçesi
            <input required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <button type="submit" disabled={busy || !reason.trim()} className={buttonClass}>Ek Mesai Talep Et</button>
        </form>
      )}
      {mine?.status === "PENDING" && <p className="text-sm">Yönetici onayı bekleniyor.</p>}
      {mine?.status === "REJECTED" && <p className="text-sm">Ek mesai talebiniz reddedildi.</p>}
      {mine?.status === "APPROVED" && mine.sessionId === null && (
        <button type="button" disabled={busy || today?.activeSessionId !== null}
          className={buttonClass} onClick={() => void submit("/pdks/overtime/start")}>Ek Mesaiye Başla</button>
      )}
      {mine?.sessionId != null && <p className="text-sm">
        {mine.sessionId === today?.activeSessionId ? "Onaylı ek mesai devam ediyor." : "Onaylı ek mesai tamamlandı."}
        {" · "}{formatPdksDuration(today?.approvedOvertimeSeconds ?? 0)}
      </p>}
      {pending.length > 0 && (
        <ul className="space-y-2" aria-label="Onay bekleyen ek mesai talepleri">
          {pending.map((request) => (
            <li key={request.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2">
              <p className="min-w-0 flex-1 break-words text-sm">
                <strong>{request.user.firstName} {request.user.lastName}</strong>
                <span className="block">{request.reason}</span>
              </p>
              <button type="button" disabled={busy} className={buttonClass}
                onClick={() => void submit(`/pdks/overtime/${request.id}/decision`, { approved: true })}>Onayla</button>
              <button type="button" disabled={busy} className={buttonClass}
                onClick={() => void submit(`/pdks/overtime/${request.id}/decision`, { approved: false })}>Reddet</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
