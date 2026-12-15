"use client";

import { useState } from "react";
import { CircleCheck, Loader2, OctagonPause, TriangleAlert, X } from "lucide-react";

import { formatDateTime, stopSendJob, type SendJob } from "@/lib/receivables";
import { cn } from "@/lib/utils";

/**
 * Toplu WhatsApp gönderiminin ilerlemesi (sunucuda arka planda çalışır):
 * "Gönderiliyor: 420 / 1.150 firma · 512 mesaj · 3 hata · 20 atlandı" + Durdur.
 * Bitince sonuç ve hata/atlanan dökümü; kapatılabilir.
 */
export function SendProgress({
  job,
  canSend,
  onChanged,
  onDismiss,
}: {
  job: SendJob;
  canSend: boolean;
  onChanged: (job: SendJob) => void;
  onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = job.status === "RUNNING";
  const pct = job.total ? Math.round((job.done / job.total) * 100) : 0;
  const n = (v: number) => v.toLocaleString("tr-TR");
  const failed = job.results.filter((r) => r.kind === "failed");
  const skipped = job.results.filter((r) => r.kind === "skipped");

  const title = running
    ? job.stopRequested
      ? "Durduruluyor…"
      : "WhatsApp gönderiliyor"
    : job.status === "DONE"
      ? "Gönderim bitti"
      : job.status === "LIMIT"
        ? "Günlük WhatsApp sınırı doldu"
        : job.status === "STOPPED"
          ? "Gönderim durduruldu"
          : "Gönderim hata ile durdu";
  const tone = running
    ? "border-sky-200 bg-sky-50"
    : job.status === "DONE"
      ? "border-emerald-200 bg-emerald-50"
      : job.status === "FAILED"
        ? "border-red-300 bg-red-50"
        : "border-amber-300 bg-amber-50";

  async function stop() {
    setBusy(true);
    setError(null);
    try {
      const updated = await stopSendJob(job.id);
      if (updated) onChanged(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Durdurulamadı.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={cn("flex flex-col gap-1.5 rounded-xl border px-4 py-2.5 text-sm", tone)} aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {running ? (
          <Loader2 className="size-4 animate-spin text-sky-700" aria-hidden />
        ) : job.status === "DONE" ? (
          <CircleCheck className="size-4 text-emerald-700" aria-hidden />
        ) : (
          <TriangleAlert className="size-4 text-amber-700" aria-hidden />
        )}
        <b>{title}</b>
        <span className="tabular-nums">
          {n(job.done)} / {n(job.total)} firma · <b>{n(job.sent)}</b> mesaj
          {job.failed > 0 && <span className="text-red-700"> · {n(job.failed)} hata</span>}
          {job.skipped > 0 && ` · ${n(job.skipped)} atlandı`}
        </span>
        <span className="text-xs text-muted-foreground">
          {formatDateTime(job.createdAt)}
          {job.createdBy && ` · ${job.createdBy}`}
          {job.units.length > 0 && ` · ${job.units.join(", ")}`}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {running && canSend && !job.stopRequested && (
            <button
              type="button"
              onClick={() => void stop()}
              disabled={busy}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              <OctagonPause className="size-3.5" aria-hidden />
              Durdur
            </button>
          )}
          {!running && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Kapat"
              className="rounded-md p-1 text-muted-foreground hover:bg-black/5 hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
      <div className="h-1.5 w-full rounded-full bg-black/10">
        <div
          className={cn("h-1.5 rounded-full transition-all", running ? "bg-sky-600" : job.status === "DONE" ? "bg-emerald-600" : "bg-amber-500")}
          style={{ width: `${pct}%` }}
        />
      </div>
      {job.status === "LIMIT" && (
        <p className="text-xs">
          Son 24 saatte izin verilen sayıda kişiye mesaj gitti. Kalan {n(job.total - job.done)} firma yarın yine &quot;Mesaj
          gidecek&quot; listesinde olacak; numaranın sınırı yükselince Kural&apos;dan günlük sınırı artırabilirsiniz.
        </p>
      )}
      {job.status === "FAILED" && job.error && <p className="text-xs text-red-800">{job.error}</p>}
      {error && <p className="text-xs text-red-800">{error}</p>}
      {(failed.length > 0 || skipped.length > 0) && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Hatalar ve atlananlar</summary>
          <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
            {[...failed, ...skipped].slice(0, 200).map((r, i) => (
              <li key={i}>
                <b className={r.kind === "failed" ? "text-red-700" : undefined}>{r.title}</b>: {r.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
