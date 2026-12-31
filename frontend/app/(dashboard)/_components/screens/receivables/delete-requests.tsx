"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Trash2, X } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  decideContactDeleteRequest,
  fetchContactDeleteCount,
  fetchContactDeleteRequests,
  type ContactDeleteRequest,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

const SOURCE_LABEL = { VISIT: "Ziyaret", CHECKUP: "Check-Up", MANUAL: "Elle", CARI: "DİA cari kartı" } as const;
const STATUS_LABEL = { PENDING: "Bekliyor", APPROVED: "Onaylandı · silindi", REJECTED: "Reddedildi" } as const;
const when = (iso: string) => new Date(iso).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

/**
 * Cari Borçlar başlığında "Silme talepleri" düğmesi: yalnız "Tahsilat: firma kişisi silme onayı" yetkisiyle.
 * Bildirimdeki bağlantı (?silme-talepleri=1) paneli kendiliğinden açar.
 */
export function DeleteRequestsButton({ onDecided }: { onDecided?: () => void }) {
  return (
    <Suspense fallback={null}>
      <DeleteRequestsInner onDecided={onDecided} />
    </Suspense>
  );
}

function DeleteRequestsInner({ onDecided }: { onDecided?: () => void }) {
  const search = useSearchParams();
  const [open, setOpen] = useState(() => search.get("silme-talepleri") === "1");
  const [count, setCount] = useState<number | null>(null);

  const refreshCount = useCallback(() => {
    fetchContactDeleteCount()
      .then(setCount)
      .catch(() => setCount(null));
  }, []);
  useEffect(() => {
    refreshCount();
  }, [refreshCount]);

  return (
    <>
      <Button
        variant="outline"
        className={cn("h-8 px-3 text-xs", count ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100" : "")}
        onClick={() => setOpen(true)}
        title="Firma kaydındaki kişiler için açılan silme talepleri"
      >
        <Trash2 aria-hidden />
        Silme talepleri{count ? ` (${count})` : ""}
      </Button>
      {open && (
        <SidePanel label="Kişi silme talepleri" onClose={() => setOpen(false)} size="lg">
          <RequestsPanel
            onDecided={() => {
              refreshCount();
              onDecided?.();
            }}
          />
        </SidePanel>
      )}
    </>
  );
}

function RequestsPanel({ onDecided }: { onDecided: () => void }) {
  const [tab, setTab] = useState<"pending" | "done">("pending");
  const [rows, setRows] = useState<ContactDeleteRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchContactDeleteRequests(tab === "done")
      .then((r) => {
        if (!alive) return;
        setRows(r);
        setError(null);
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : "Talepler alınamadı."));
    return () => {
      alive = false;
    };
  }, [tab, reload]);

  async function decide(row: ContactDeleteRequest, approve: boolean) {
    setBusyId(row.id);
    setError(null);
    try {
      await decideContactDeleteRequest(row.id, approve, notes[row.id]?.trim() || undefined);
      setReload((n) => n + 1);
      onDecided();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-5 text-sm">
      <p className="text-xs text-muted-foreground">
        Cari Borçlar → İletişim&apos;te firma kaydındaki bir kişiyi silmek isteyenlerin talepleri. <strong>Onayla</strong> kişiyi firma
        kaydından siler (müşteri ziyareti, Check-Up ve teklif önerilerinden de kalkar); <strong>Reddet</strong> kişiyi yerinde bırakır.
        Talep eden sonuçtan haberdar edilir.
      </p>
      <div className="flex gap-1" role="tablist">
        {(["pending", "done"] as const).map((key) => (
          <Button
            key={key}
            role="tab"
            aria-selected={tab === key}
            variant={tab === key ? "default" : "outline"}
            className="h-7 px-3 text-xs"
            onClick={() => {
              setRows(null);
              setTab(key);
            }}
          >
            {key === "pending" ? "Onay bekleyenler" : "Sonuçlananlar"}
          </Button>
        ))}
      </div>
      {error && <p className="rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">{error}</p>}
      {rows === null && !error && <p className="text-xs text-muted-foreground">Yükleniyor…</p>}
      {rows?.length === 0 && (
        <p className="text-xs text-muted-foreground">{tab === "pending" ? "Onay bekleyen talep yok." : "Henüz sonuçlanan talep yok."}</p>
      )}
      <ul className="flex flex-col gap-2">
        {rows?.map((r) => (
          <li key={r.id} className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{r.contactName}</span>
              <span className="text-xs text-muted-foreground">{r.firmTitle ?? r.firmRef}</span>
              <span className="ml-auto text-[11px] text-muted-foreground">{SOURCE_LABEL[r.source]}</span>
            </div>
            {(r.contactPhone || r.contactEmail) && (
              <div className="flex flex-wrap gap-x-3 text-xs">
                {r.contactPhone && <span className="tabular-nums">{r.contactPhone}</span>}
                {r.contactEmail && <span className="text-sky-700">{r.contactEmail}</span>}
              </div>
            )}
            <div className="text-xs">
              <span className="text-muted-foreground">
                {r.requestedBy ?? "Bir kullanıcı"} · {when(r.requestedAt)} ·{" "}
              </span>
              Neden: <strong className="font-medium">{r.reason ?? "-"}</strong>
            </div>
            {r.status === "PENDING" ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  maxLength={300}
                  value={notes[r.id] ?? ""}
                  onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                  placeholder="Not (isteğe bağlı; ret nedeni gibi)"
                  aria-label={`${r.contactName} için not`}
                  className="h-8 min-w-48 flex-1 rounded-md border border-input bg-background px-2 text-xs"
                />
                <Button className="h-8 px-3 text-xs" variant="destructive" disabled={busyId !== null} onClick={() => void decide(r, true)}>
                  <Check aria-hidden />
                  {busyId === r.id ? "İşleniyor…" : "Onayla, sil"}
                </Button>
                <Button className="h-8 px-3 text-xs" variant="outline" disabled={busyId !== null} onClick={() => void decide(r, false)}>
                  <X aria-hidden />
                  Reddet
                </Button>
              </div>
            ) : (
              <div className="text-xs">
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 font-medium",
                    r.status === "APPROVED" ? "bg-red-50 text-red-800" : "bg-muted text-muted-foreground",
                  )}
                >
                  {STATUS_LABEL[r.status]}
                </span>{" "}
                <span className="text-muted-foreground">
                  {r.decidedBy ?? ""} {r.decidedAt ? `· ${when(r.decidedAt)}` : ""}
                  {r.decisionNote ? ` · ${r.decisionNote}` : ""}
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
