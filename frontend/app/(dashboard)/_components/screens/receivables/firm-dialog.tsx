"use client";

import { useEffect, useRef, useState } from "react";
import { BellPlus, CalendarClock, ExternalLink, MessageCircle, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  addReceivableReminder,
  cancelReceivableReminder,
  dayLocative,
  dayPossessive,
  fetchReceivableFirm,
  fetchReceivableHistory,
  handleReceivableReply,
  KAPSO_INBOX_URL,
  OUTBOUND_LABELS,
  REPLY_ACTION_LABELS,
  sendReceivableMessages,
  formatDate,
  formatDateTime,
  formatMobile,
  formatMoney,
  MODE_LABELS,
  REMINDER_STATUS_LABELS,
  updateReceivableFirm,
  type CollectionMode,
  type ReceivableFirmDetail,
  type ReceivableHistoryItem,
  type ReceivableReminder,
  type ReceivableRow,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ErrorNote } from "../offers/offer-ui";
import { DecisionBadge } from "./decision-badge";

/**
 * Firma penceresi (Cari Borçlar'da satıra tıklayınca):
 * mesaj kuralının sonucu, tahsilat ayarı, aylık fatura tutarı, hatırlatma /
 * ödeme sözü, tahsilat geçmişi ve bakiye geçmişi.
 * Değiştirmek için "receivables:manage" izni gerekir; yoksa yalnızca görüntülenir.
 */

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

const MODE_HINTS: Record<CollectionMode, string> = {
  NORMAL: "Kurallara uyuyorsa mesaj gider",
  NO_MESSAGE: "Hiçbir koşulda otomatik mesaj gitmez (düzenli ödeyenler)",
  CALL_ONLY: "Mesaj gitmez; aranacaklar listesine düşer",
};

type ReminderType = "date" | "promise" | "monthly";

export function FirmDialog({
  row,
  canManage,
  canSend,
  kapsoReady,
  today,
  onClose,
  onChanged,
}: {
  row: ReceivableRow | null;
  canManage: boolean;
  /** "receivables:send": tek firmaya gönder, cevabı "işlendi" yap */
  canSend: boolean;
  kapsoReady: boolean;
  today: string;
  onClose: () => void;
  /** Ayar ya da hatırlatma değişti: listedeki "mesaj" sütunu yenilensin */
  onChanged: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loaded, setLoaded] = useState<{
    firmKey: string;
    firm: ReceivableFirmDetail | null;
    history: ReceivableHistoryItem[] | null;
    error: string | null;
  } | null>(null);
  const current = row && loaded?.firmKey === row.firmKey ? loaded : null;
  const firm = current?.firm ?? null;
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (row && !dialog.open) dialog.showModal();
    else if (!row && dialog.open) dialog.close();
  }, [row]);

  useEffect(() => {
    if (!row) return;
    let cancelled = false;
    const firmKey = row.firmKey;
    Promise.all([fetchReceivableFirm(row.firmRef), fetchReceivableHistory(firmKey)])
      .then(([f, h]) => !cancelled && setLoaded({ firmKey, firm: f, history: h, error: null }))
      .catch(
        (err) =>
          !cancelled &&
          setLoaded({ firmKey, firm: null, history: null, error: errorText(err, "Firma bilgileri yüklenemedi.") }),
      );
    return () => {
      cancelled = true;
    };
  }, [row]);

  async function sendOne() {
    if (!row) return;
    setBusy(true);
    setActionError(null);
    try {
      const result = await sendReceivableMessages([row.firmRef]);
      if (result.failed.length) setActionError(`Gönderilemedi: ${result.failed[0].error}`);
      else if (result.skipped.length) setActionError(`Gönderilmedi: ${result.skipped[0].reason}`);
      const updated = await fetchReceivableFirm(row.firmRef);
      setLoaded((l) => (l && l.firmKey === row.firmKey ? { ...l, firm: updated } : l));
      onChanged();
    } catch (err) {
      setActionError(errorText(err, "Gönderilemedi."));
    } finally {
      setBusy(false);
    }
  }

  async function run(action: () => Promise<ReceivableFirmDetail>) {
    if (!row) return false;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await action();
      setLoaded((l) => (l && l.firmKey === row.firmKey ? { ...l, firm: updated } : l));
      onChanged();
      return true;
    } catch (err) {
      setActionError(errorText(err, "Kaydedilemedi."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setActionError(null);
    onClose();
  }

  const active = firm?.reminders.filter((r) => r.status === "ACTIVE") ?? [];
  const closed = firm?.reminders.filter((r) => r.status !== "ACTIVE") ?? [];

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="m-auto max-h-[92vh] w-[calc(100%-32px)] max-w-[760px] overflow-y-auto rounded-xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40"
    >
      {row && (
        <div className="flex flex-col gap-5 p-6">
          {/* Başlık */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-base font-semibold">{row.title}</h2>
              <p className="text-xs text-muted-foreground">
                {[row.unit, row.code, row.taxNumber && `VKN ${row.taxNumber}`].filter(Boolean).join(" · ") || "—"}
              </p>
              {!row.customerName && <p className="text-xs text-amber-700">Kokpit firma kaydında yok</p>}
            </div>
            <button
              type="button"
              aria-label="Kapat"
              onClick={close}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Info label="Bakiye" value={formatMoney(firm?.balance ?? row.balance)} />
            <Info
              label="Aylık fatura"
              value={firm?.monthlyAmount ? formatMoney(firm.monthlyAmount) : "Girilmemiş"}
              hint={firm?.decision.months ? `${firm.decision.months.toLocaleString("tr-TR")} aylık birikmiş` : undefined}
            />
            <Info label="WhatsApp" value={row.mobile ? formatMobile(row.mobile) : "Cep numarası yok"} />
            <div className="flex flex-col gap-1 rounded-lg border border-border px-3 py-2">
              <span className="text-xs text-muted-foreground">Mesaj</span>
              <DecisionBadge decision={firm?.decision ?? row.decision} />
            </div>
          </div>
          {(firm?.decision.reason ?? row.decision.reason) && (
            <p className="-mt-2 text-xs text-muted-foreground">{firm?.decision.reason ?? row.decision.reason}</p>
          )}

          {current?.error && <ErrorNote>{current.error}</ErrorNote>}
          {actionError && <ErrorNote>{actionError}</ErrorNote>}
          {!current && <p className="text-sm text-muted-foreground">Yükleniyor…</p>}

          {firm && (
            <>
              <WhatsAppSection
                firm={firm}
                canSend={canSend}
                kapsoReady={kapsoReady}
                busy={busy}
                onSend={() => void sendOne()}
                onHandle={(id) =>
                  run(async () => (await handleReceivableReply(id)) ?? (await fetchReceivableFirm(row.firmRef)))
                }
              />

              <SettingsSection
                key={`${row.firmRef}-${firm.mode}-${firm.modeNote}-${firm.monthlyAmount}`}
                firm={firm}
                canManage={canManage}
                busy={busy}
                onSave={(input) => run(() => updateReceivableFirm({ firmRef: row.firmRef, ...input }))}
              />

              <section className="flex flex-col gap-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <CalendarClock className="size-4" aria-hidden />
                  Hatırlatma ve ödeme sözü
                </h3>
                {active.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Açık hatırlatma yok. Müşteri &quot;şu tarihte hatırlatın&quot; ya da &quot;şu tarihte öderim&quot;
                    derse buradan ekleyin; o güne kadar bu firmaya otomatik mesaj gitmez.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {active.map((r) => (
                      <ReminderItem
                        key={r.id}
                        reminder={r}
                        canManage={canManage}
                        busy={busy}
                        onCancel={() => run(() => cancelReceivableReminder(r.id))}
                      />
                    ))}
                  </ul>
                )}
                {canManage && (
                  <ReminderForm
                    key={`${row.firmRef}-${active.length}`}
                    today={today}
                    busy={busy}
                    onAdd={(input) => run(() => addReceivableReminder({ firmRef: row.firmRef, ...input }))}
                  />
                )}
                {closed.length > 0 && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted-foreground">Kapanan hatırlatmalar ({closed.length})</summary>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {closed.map((r) => (
                        <li key={r.id} className="flex flex-wrap gap-x-2">
                          <span className="font-medium">{reminderTitle(r)}</span>
                          <span
                            className={cn(
                              r.status === "PAID" && "text-emerald-700",
                              r.status === "BROKEN" && "text-red-700",
                              r.status === "CANCELLED" && "text-muted-foreground",
                            )}
                          >
                            {REMINDER_STATUS_LABELS[r.status]}
                          </span>
                          {r.closedNote && <span className="text-muted-foreground">· {r.closedNote}</span>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>

              <section className="grid gap-5 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Bakiye geçmişi</h3>
                  {current?.history?.length ? (
                    <table className="w-full text-xs">
                      <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:py-1.5">
                        {current.history.map((h) => (
                          <tr key={h.importId}>
                            <td className="text-muted-foreground">{formatDateTime(h.importedAt)}</td>
                            <td className="text-right font-medium tabular-nums">{formatMoney(h.balance)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-xs text-muted-foreground">Kayıt yok.</p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Tahsilat geçmişi</h3>
                  {firm.logs.length ? (
                    <ul className="flex max-h-56 flex-col gap-2 overflow-y-auto text-xs">
                      {firm.logs.map((l) => (
                        <li key={l.id} className="flex flex-col">
                          <span>{l.text}</span>
                          <span className="text-muted-foreground">
                            {formatDateTime(l.createdAt)} · {l.user ?? "Otomatik (Excel / WhatsApp)"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">Henüz kayıt yok.</p>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}

function reminderTitle(r: ReceivableReminder) {
  if (r.monthlyDay) return `Her ayın ${dayLocative(r.monthlyDay)} hatırlat`;
  return `${r.kind === "PROMISE" ? "Ödeme sözü" : "Hatırlatma"}: ${formatDate(r.date!)}`;
}

function Info({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col rounded-lg border border-border px-3 py-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

/* ---------- Tahsilat ayarı + aylık tutar ---------- */

function SettingsSection({
  firm,
  canManage,
  busy,
  onSave,
}: {
  firm: ReceivableFirmDetail;
  canManage: boolean;
  busy: boolean;
  onSave: (input: { mode: CollectionMode; modeNote: string | null; monthlyAmount: number | null }) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<CollectionMode>(firm.mode);
  const [note, setNote] = useState(firm.modeNote ?? "");
  const [monthly, setMonthly] = useState(
    firm.monthlyAmount ? firm.monthlyAmount.toLocaleString("tr-TR", { maximumFractionDigits: 2 }) : "",
  );
  const [error, setError] = useState<string | null>(null);

  const parsedMonthly = monthly.trim() ? Number(monthly.replace(/\./g, "").replace(",", ".")) : null;
  const dirty =
    mode !== firm.mode || (note.trim() || null) !== firm.modeNote || parsedMonthly !== firm.monthlyAmount;

  async function save() {
    if (parsedMonthly !== null && (!Number.isFinite(parsedMonthly) || parsedMonthly <= 0)) {
      setError("Aylık fatura tutarını sayı olarak girin (ör. 1.500).");
      return;
    }
    setError(null);
    await onSave({ mode, modeNote: note.trim() || null, monthlyAmount: parsedMonthly });
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <h3 className="text-sm font-semibold">Tahsilat ayarı</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        {(Object.keys(MODE_LABELS) as CollectionMode[]).map((m) => (
          <label
            key={m}
            className={cn(
              "flex cursor-pointer flex-col gap-0.5 rounded-lg border px-3 py-2 text-xs",
              mode === m ? "border-primary ring-1 ring-primary" : "border-border",
              !canManage && "cursor-default opacity-80",
            )}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <input
                type="radio"
                name="collection-mode"
                checked={mode === m}
                disabled={!canManage}
                onChange={() => setMode(m)}
              />
              {MODE_LABELS[m]}
            </span>
            <span className="text-muted-foreground">{MODE_HINTS[m]}</span>
          </label>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">Not (neden?)</span>
          <input
            value={note}
            disabled={!canManage}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ör. her ay düzenli öder, Erkan Bey'in müşterisi"
            maxLength={500}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">Aylık fatura tutarı (TL)</span>
          <input
            inputMode="decimal"
            value={monthly}
            disabled={!canManage}
            onChange={(e) => setMonthly(e.target.value.replace(/[^\d.,]/g, ""))}
            placeholder="Ör. 1.500"
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-right text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
          />
        </label>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {canManage && (
        <div className="flex justify-end">
          <Button className="h-9 px-4" disabled={!dirty || busy} onClick={() => void save()}>
            Kaydet
          </Button>
        </div>
      )}
    </section>
  );
}

/* ---------- Hatırlatmalar ---------- */

function ReminderItem({
  reminder,
  canManage,
  busy,
  onCancel,
}: {
  reminder: ReceivableReminder;
  canManage: boolean;
  busy: boolean;
  onCancel: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm">
      <div className="flex flex-col">
        <span className="font-medium">{reminderTitle(reminder)}</span>
        <span className="text-xs text-muted-foreground">
          {reminder.monthlyDay && reminder.nextDate && `Sıradaki: ${formatDate(reminder.nextDate)} · `}
          {reminder.note && `${reminder.note} · `}
          {reminder.createdBy ?? "—"}, {formatDateTime(reminder.createdAt)} · o günkü bakiye{" "}
          {formatMoney(reminder.balanceAtStart)}
        </span>
      </div>
      {canManage && (
        <Button variant="outline" className="h-8 px-3 text-xs" disabled={busy} onClick={onCancel}>
          Kapat
        </Button>
      )}
    </li>
  );
}

function ReminderForm({
  today,
  busy,
  onAdd,
}: {
  today: string;
  busy: boolean;
  onAdd: (input: {
    kind: "REMIND" | "PROMISE";
    date?: string | null;
    monthlyDay?: number | null;
    note?: string | null;
  }) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ReminderType>("date");
  const [date, setDate] = useState("");
  const [day, setDay] = useState(5);
  const [note, setNote] = useState("");

  if (!open) {
    return (
      <Button variant="outline" className="h-9 w-fit px-3" onClick={() => setOpen(true)}>
        <BellPlus aria-hidden />
        Hatırlatma ekle
      </Button>
    );
  }

  const valid = type === "monthly" || (!!date && date >= today);

  async function submit() {
    const ok = await onAdd(
      type === "monthly"
        ? { kind: "REMIND", monthlyDay: day, note: note.trim() || null }
        : { kind: type === "promise" ? "PROMISE" : "REMIND", date, note: note.trim() || null },
    );
    if (ok) setOpen(false);
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["date", "Bu tarihte hatırlat"],
            ["promise", "Ödeme sözü verdi"],
            ["monthly", "Her ay hatırlat"],
          ] as [ReminderType, string][]
        ).map(([t, label]) => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium",
              type === t ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/50",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
        {type === "monthly" ? (
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted-foreground">Ayın kaçında?</span>
            <select
              value={day}
              onChange={(e) => setDay(Number(e.target.value))}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
            >
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Her ayın {dayPossessive(d)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted-foreground">{type === "promise" ? "Ödeyeceğini söylediği tarih" : "Hatırlatma tarihi"}</span>
            <input
              type="date"
              min={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
            />
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">Not</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="Ör. Ahmet Bey aradı, maaş sonrası ödeyecek"
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {type === "monthly"
          ? "Her ay seçilen gün hatırlatma gider; o ay borcu yoksa atlanır. Bu firmaya başka otomatik mesaj gitmez."
          : type === "promise"
            ? "O tarihe kadar mesaj gitmez. Sonraki Excel'de borç düşmüşse söz tutuldu sayılır; tarih geçip düşmemişse \"sözü tutulmadı\" olur."
            : "O tarihe kadar mesaj gitmez; o gün hatırlatma gider. Önceden ödeme gelirse kendiliğinden kapanır."}
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" className="h-9 px-3" onClick={() => setOpen(false)} disabled={busy}>
          Vazgeç
        </Button>
        <Button className="h-9 px-4" disabled={!valid || busy} onClick={() => void submit()}>
          Ekle
        </Button>
      </div>
    </div>
  );
}

/* ---------- WhatsApp: gönderilen mesajlar ve cevaplar ---------- */

type TimelineItem =
  | { kind: "out"; at: string; m: ReceivableFirmDetail["messages"][number] }
  | { kind: "in"; at: string; r: ReceivableFirmDetail["replies"][number] };

function WhatsAppSection({
  firm,
  canSend,
  kapsoReady,
  busy,
  onSend,
  onHandle,
}: {
  firm: ReceivableFirmDetail;
  canSend: boolean;
  kapsoReady: boolean;
  busy: boolean;
  onSend: () => void;
  onHandle: (id: number) => void;
}) {
  const pending = firm.replies.filter((r) => !r.handledAt);
  const timeline: TimelineItem[] = [
    ...firm.messages.map((m) => ({ kind: "out" as const, at: m.sentAt, m })),
    ...firm.replies.map((r) => ({ kind: "in" as const, at: r.receivedAt, r })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const willSend = firm.decision.status === "send" || firm.decision.status === "remind_today";

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <MessageCircle className="size-4" aria-hidden />
          WhatsApp
        </h3>
        <div className="flex gap-2">
          <a
            href={KAPSO_INBOX_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted/50"
          >
            Kapso&apos;da yanıtla
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
          {canSend && willSend && (
            <Button className="h-8 px-3 text-xs" disabled={busy || !kapsoReady} onClick={onSend}>
              Şimdi gönder
            </Button>
          )}
        </div>
      </div>

      {pending.map((r) => (
        <div
          key={r.id}
          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm"
        >
          <div className="flex flex-col">
            <span className="font-medium">
              {r.action ? `“${REPLY_ACTION_LABELS[r.action]}” butonuna bastı` : "Cevap yazdı"}
            </span>
            {r.text && !r.action && <span className="text-sm">“{r.text}”</span>}
            <span className="text-xs text-muted-foreground">
              {formatDateTime(r.receivedAt)} · +{r.phone} · Cevabı Kapso&apos;dan yazın, sonra &quot;İşlendi&quot; deyin.
            </span>
          </div>
          {canSend && (
            <Button variant="outline" className="h-8 px-3 text-xs" disabled={busy} onClick={() => onHandle(r.id)}>
              İşlendi
            </Button>
          )}
        </div>
      ))}

      {timeline.length === 0 ? (
        <p className="text-xs text-muted-foreground">Bu firmaya henüz WhatsApp mesajı gönderilmedi.</p>
      ) : (
        <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto text-xs">
          {timeline.map((item) =>
            item.kind === "out" ? (
              <li key={`o${item.m.id}`} className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground">{formatDateTime(item.m.sentAt)}</span>
                <span>
                  → Mesaj gönderildi ({formatMoney(item.m.balance)}){item.m.sentBy && ` · ${item.m.sentBy}`}
                </span>
                <span
                  className={cn(
                    "font-medium",
                    item.m.status === "READ" && "text-sky-700",
                    item.m.status === "FAILED" && "text-red-700",
                  )}
                >
                  {OUTBOUND_LABELS[item.m.status]}
                  {item.m.readAt && ` ${formatDateTime(item.m.readAt)}`}
                  {item.m.error && `: ${item.m.error}`}
                </span>
              </li>
            ) : (
              <li key={`i${item.r.id}`} className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground">{formatDateTime(item.r.receivedAt)}</span>
                <span className="text-rose-800">
                  ← {item.r.action ? REPLY_ACTION_LABELS[item.r.action] : `“${item.r.text ?? "mesaj"}”`}
                </span>
                {item.r.handledAt && (
                  <span className="text-muted-foreground">
                    · işlendi{item.r.handledBy && ` (${item.r.handledBy})`}
                  </span>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
