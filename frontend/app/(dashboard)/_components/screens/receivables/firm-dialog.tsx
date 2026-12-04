"use client";

import { useEffect, useState } from "react";
import { BellPlus, CalendarClock, ExternalLink, Info as InfoIcon, MessageCircle, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  addReceivableReminder,
  cancelReceivableReminder,
  dayLocative,
  dayPossessive,
  fetchReceivableFirm,
  fetchFirmHistory,
  fetchPaymentCalendar,
  paymentLabel,
  sendReceivableReply,
  handleReceivableReply,
  KAPSO_INBOX_URL,
  OUTBOUND_LABELS,
  REPLY_ACTION_LABELS,
  sendReceivableMessages,
  formatDay,
  formatDate,
  formatDateTime,
  formatMobile,
  formatMoney,
  MODE_LABELS,
  REMINDER_STATUS_LABELS,
  updateReceivableFirm,
  type CollectionMode,
  type ReceivableFirmDetail,
  type FirmHistoryItem,
  type PaymentCalendar,
  type ReceivableReminder,
  type ReceivableRow,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ErrorNote } from "../offers/offer-ui";
import { DecisionBadge } from "./decision-badge";
import { MissingActions } from "./missing-actions";
import type { DisplayRow } from "./rows";
import { PaymentCalendarStrip } from "./payment-calendar";

/**
 * Firma paneli (Cari Borçlar'da satıra tıklayınca sağda açılır):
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

type Tab = "whatsapp" | "settings" | "history";

/**
 * Sağ panel (liste yanında, sayfa kaymaz). Üstte özet, altta sekmeler:
 * WhatsApp · Ayar ve hatırlatma · Geçmiş. Sekme içeriği kendi içinde kayar.
 */
export function FirmPanel({
  row,
  canManage,
  canSend,
  kapsoReady,
  today,
  onClose,
  onChanged,
}: {
  /** Liste satırı: seçili birimlerin toplamı ve dökümü */
  row: DisplayRow;
  canManage: boolean;
  /** "receivables:send": tek firmaya gönder, cevabı "işlendi" yap */
  canSend: boolean;
  kapsoReady: boolean;
  today: string;
  onClose: () => void;
  /** Ayar ya da hatırlatma değişti: listedeki "mesaj" sütunu yenilensin */
  onChanged: () => void;
}) {
  const [loaded, setLoaded] = useState<{
    firmKey: string;
    firm: ReceivableFirmDetail | null;
    history: FirmHistoryItem[] | null;
    calendar: PaymentCalendar | null;
    error: string | null;
  } | null>(null);
  const current = loaded?.firmKey === row.firmKey ? loaded : null;
  const firm = current?.firm ?? null;
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("whatsapp");

  useEffect(() => {
    let cancelled = false;
    const firmKey = row.firmKey;
    Promise.all([
      fetchReceivableFirm(row.firmRef),
      fetchFirmHistory(row.firmRef),
      // Takvim yüklenemezse panel yine açılır
      fetchPaymentCalendar(row.firmRef).catch(() => null),
    ])
      .then(([f, h, c]) => !cancelled && setLoaded({ firmKey, firm: f, history: h, calendar: c, error: null }))
      .catch(
        (err) =>
          !cancelled &&
          setLoaded({
            firmKey,
            firm: null,
            history: null,
            calendar: null,
            error: errorText(err, "Firma bilgileri yüklenemedi."),
          }),
      );
    return () => {
      cancelled = true;
    };
  }, [row.firmKey, row.firmRef]);

  async function sendOne() {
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

  const active = firm?.reminders.filter((r) => r.status === "ACTIVE") ?? [];
  const closed = firm?.reminders.filter((r) => r.status !== "ACTIVE") ?? [];
  const pendingReplies = firm?.replies.filter((r) => !r.handledAt).length ?? 0;
  const decision = firm?.decision ?? row.decision;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Başlık ve özet: sabit */}
      <div className="flex flex-col gap-2 border-b border-border px-5 pt-5 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col">
            <h2 className="truncate text-base font-semibold" title={row.title}>
              {row.title}
            </h2>
            <p className="truncate text-[11px] text-muted-foreground">
              {[
                row.unit ?? "grup şirketi belirtilmemiş",
                row.code,
                row.taxNumber && `VKN ${row.taxNumber}`,
              ]
                .filter(Boolean)
                .join(" · ") || "—"}
              {!row.customerName && <span className="text-amber-700"> · Kokpit firma kaydında yok</span>}
            </p>
          </div>
          <button
            type="button"
            aria-label="Kapat"
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {row.parts && row.parts.length > 1 && (
          <p className="text-[11px] text-muted-foreground">
            {row.parts.map((p) => `${p.unit ?? "–"} ${formatMoney(p.balance)}`).join(" · ")}
          </p>
        )}
        <MissingNotice
          row={row}
          canAct={canSend}
          busy={busy}
          onError={setActionError}
          onDone={(text) => {
            setActionError(null);
            onChanged();
            return text;
          }}
        />
        <FirmInsights row={row} />
        <PaymentCalendarStrip calendar={current ? current.calendar : undefined} />
        <div className="grid grid-cols-3 gap-1.5 text-xs">
          {firm && Math.abs(firm.balance - row.balance) > 0.5 ? (
            // Birim seçiliyken: seçili birimlerin bakiyesi + firmanın toplamı
            <Info label="Bakiye (seçili grup şirketi)" value={formatMoney(row.balance)} hint={`Tüm grup şirketleri: ${formatMoney(firm.balance)}`} />
          ) : (
            <Info label="Bakiye" value={formatMoney(firm?.balance ?? row.balance)} />
          )}
          <Info
            label="Aylık fatura"
            value={firm?.monthlyAmount ? formatMoney(firm.monthlyAmount) : "Girilmemiş"}
            hint={firm?.decision.months ? `${firm.decision.months.toLocaleString("tr-TR")} aylık` : undefined}
          />
          <Info label="WhatsApp" value={row.mobile ? formatMobile(row.mobile) : "Cep yok"} />
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
          <DecisionBadge decision={decision} />
          {decision.reason && <span className="text-muted-foreground">{decision.reason}</span>}
        </div>
        {current?.error && <ErrorNote>{current.error}</ErrorNote>}
        {actionError && <ErrorNote>{actionError}</ErrorNote>}
      </div>

      {/* Sekmeler */}
      <div className="sticky top-0 z-10 flex border-b border-border bg-card px-4 text-xs">
        <TabButton active={tab === "whatsapp"} onClick={() => setTab("whatsapp")} badge={pendingReplies} badgeTone="danger">
          WhatsApp
        </TabButton>
        <TabButton active={tab === "settings"} onClick={() => setTab("settings")} badge={active.length}>
          Ayar ve hatırlatma
        </TabButton>
        <TabButton active={tab === "history"} onClick={() => setTab("history")}>
          Geçmiş
        </TabButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {!current && <p className="text-xs text-muted-foreground">Yükleniyor…</p>}

        {firm && tab === "whatsapp" && (
          <WhatsAppSection
            firm={firm}
            canSend={canSend}
            kapsoReady={kapsoReady}
            busy={busy}
            onSend={() => void sendOne()}
            onHandle={(id) => run(async () => (await handleReceivableReply(id)) ?? (await fetchReceivableFirm(row.firmRef)))}
            onReply={(text) => run(() => sendReceivableReply(row.firmRef, text))}
          />
        )}

        {firm && tab === "settings" && (
          <div className="flex flex-col gap-4">
            <SettingsSection
              key={`${row.firmRef}-${firm.mode}-${firm.modeNote}-${firm.monthlyAmount}`}
              firm={firm}
              canManage={canManage}
              busy={busy}
              onSave={(input) => run(() => updateReceivableFirm({ firmRef: row.firmRef, ...input }))}
            />

            <section className="flex flex-col gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold">
                <CalendarClock className="size-3.5" aria-hidden />
                Hatırlatma ve ödeme sözü
              </h3>
              {active.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Açık hatırlatma yok. Müşteri &quot;şu tarihte hatırlatın&quot; ya da &quot;şu tarihte öderim&quot;
                  derse ekleyin; o güne kadar otomatik mesaj gitmez.
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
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
                <details className="text-[11px]">
                  <summary className="cursor-pointer text-muted-foreground">Kapanan hatırlatmalar ({closed.length})</summary>
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {closed.map((r) => (
                      <li key={r.id} className="flex flex-wrap gap-x-2">
                        <span className="font-medium">{reminderTitle(r)}</span>
                        <span
                          className={cn(
                            r.status === "PAID" && "text-emerald-700",
                            r.status === "BROKEN" && "text-red-700",
                            (r.status === "CANCELLED" || r.status === "SENT") && "text-muted-foreground",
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
          </div>
        )}

        {firm && tab === "history" && (
          <div className="flex flex-col gap-4">
            <section className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold">Bakiye geçmişi</h3>
              {current?.history?.length ? (
                <table className="w-full text-[11px]">
                  <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:py-1">
                    {current.history.map((h, i) => {
                      const older = current.history?.[i + 1];
                      const diff = older ? Math.round((h.balance - older.balance) * 100) / 100 : null;
                      return (
                        <tr key={h.importId}>
                          <td className="text-muted-foreground">{formatDateTime(h.importedAt)}</td>
                          <td className="text-muted-foreground">
                            {h.units.length > 1 && h.units.map((u) => `${u.unit ?? "–"} ${formatMoney(u.balance)}`).join(" · ")}
                          </td>
                          <td className="text-right font-medium tabular-nums">
                            {formatMoney(h.balance)}
                            {diff !== null && diff !== 0 && (
                              <span className={cn("ml-1", diff < 0 ? "text-emerald-700" : "text-red-700")}>
                                {diff < 0 ? "↓" : "↑"}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <p className="text-[11px] text-muted-foreground">Kayıt yok.</p>
              )}
            </section>
            <section className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold">Tahsilat geçmişi</h3>
              {firm.logs.length ? (
                <ul className="flex flex-col gap-1.5 text-[11px]">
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
                <p className="text-[11px] text-muted-foreground">Henüz kayıt yok.</p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  badge,
  badgeTone,
  children,
}: {
  active: boolean;
  onClick: () => void;
  badge?: number;
  badgeTone?: "danger";
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-2 font-medium transition-colors",
        active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
      {!!badge && (
        <span
          className={cn(
            "rounded-full px-1.5 text-[10px] font-semibold",
            badgeTone === "danger" ? "bg-rose-600 text-white" : "bg-muted text-foreground",
          )}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

function reminderTitle(r: ReceivableReminder) {
  if (r.monthlyDay) return `Her ayın ${dayLocative(r.monthlyDay)} hatırlat`;
  return `${r.kind === "PROMISE" ? "Ödeme sözü" : "Hatırlatma"}: ${formatDate(r.date!)}`;
}

function Info({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-lg border border-border px-2 py-1.5">
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <span className="truncate font-semibold tabular-nums">{value}</span>
      {hint && <span className="text-[10px] text-muted-foreground">{hint}</span>}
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
    <section className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <h3 className="text-xs font-semibold">Tahsilat ayarı</h3>
      <div className="grid gap-1.5">
        {(Object.keys(MODE_LABELS) as CollectionMode[]).map((m) => (
          <label
            key={m}
            className={cn(
              "flex cursor-pointer flex-col rounded-lg border px-2.5 py-1.5 text-[11px]",
              mode === m ? "border-primary ring-1 ring-primary" : "border-border",
              !canManage && "cursor-default opacity-80",
            )}
          >
            <span className="flex items-center gap-2 text-xs font-medium">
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
      <div className="grid grid-cols-[1fr_110px] gap-2">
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
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap gap-1.5">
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
              "rounded-full border px-2.5 py-1 text-[11px] font-medium",
              type === t ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/50",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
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
  onReply,
}: {
  firm: ReceivableFirmDetail;
  canSend: boolean;
  kapsoReady: boolean;
  busy: boolean;
  onSend: () => void;
  onHandle: (id: number) => void;
  onReply: (text: string) => Promise<boolean>;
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
              {formatDateTime(r.receivedAt)} · +{r.phone} · Aşağıdan ya da Kapso&apos;dan cevap yazınca kendiliğinden işlenir;
              cevap gerekmiyorsa &quot;İşlendi&quot; deyin.
            </span>
          </div>
          {canSend && (
            <Button variant="outline" className="h-8 px-3 text-xs" disabled={busy} onClick={() => onHandle(r.id)}>
              İşlendi
            </Button>
          )}
        </div>
      ))}

      {canSend && (
        <ReplyBox
          key={firm.replies[0]?.id ?? "yok"}
          until={firm.replyWindowUntil}
          hasReplies={firm.replies.length > 0}
          disabled={busy || !kapsoReady}
          onReply={onReply}
        />
      )}

      {timeline.length === 0 ? (
        <p className="text-xs text-muted-foreground">Bu firmaya henüz WhatsApp mesajı gönderilmedi.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-[11px]">
          {timeline.map((item) =>
            item.kind === "out" ? (
              <li key={`o${item.m.id}`} className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground">{formatDateTime(item.m.sentAt)}</span>
                {item.m.manual ? (
                  <span className="text-sky-900">
                    → {item.m.sentBy ? `Kokpit'ten yazıldı (${item.m.sentBy})` : "Kapso'dan yazıldı"}: “{item.m.text ?? "mesaj"}”
                  </span>
                ) : (
                  <span>
                    → Şablon gönderildi{item.m.balance !== null && ` (${formatMoney(item.m.balance)})`}
                    {item.m.sentBy && ` · ${item.m.sentBy}`}
                  </span>
                )}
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

/* ---------- Geçmişten çıkarım ---------- */

function FirmInsights({ row }: { row: ReceivableRow }) {
  const unpaid = paymentLabel(row.payment);
  const c = row.firm.contact;
  const items: { text: string; tone: string }[] = [];
  if (unpaid) {
    items.push({
      text: `${unpaid[0].toLocaleUpperCase("tr-TR")}${unpaid.slice(1)}${
        row.payment?.lastPaymentAt ? ` (son ödeme ${formatDate(row.payment.lastPaymentAt)})` : ""
      }`,
      tone: (row.payment?.months ?? 0) >= 3 ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900",
    });
  } else if (row.payment?.lastPaymentAt) {
    items.push({ text: `Son ödeme görüldü: ${formatDate(row.payment.lastPaymentAt)}`, tone: "bg-emerald-50 text-emerald-800" });
  }
  if (c.sent > 0) {
    items.push({
      text:
        c.replies === 0
          ? `${c.sent} mesaj gitti (${c.read} okundu), hiç dönüş yok`
          : `${c.sent} mesaj · ${c.replies} cevap${c.lastReplyAt ? `, son ${formatDateTime(c.lastReplyAt)}` : ""}${
              c.unanswered ? ` · son ${c.unanswered} mesaja dönüş yok` : ""
            }`,
      tone: c.replies === 0 ? "bg-slate-100 text-slate-700" : "bg-sky-50 text-sky-900",
    });
  }
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((i) => (
        <span key={i.text} className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-medium", i.tone)}>
          {i.text}
        </span>
      ))}
    </div>
  );
}

/* ---------- Kokpit'ten cevap (WhatsApp 24 saat kuralı) ---------- */

function ReplyBox({
  until,
  hasReplies,
  disabled,
  onReply,
}: {
  until: string | null;
  hasReplies: boolean;
  disabled: boolean;
  onReply: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  // Kalan süre açılışta bir kez hesaplanır
  const [openedAt] = useState(() => Date.now());
  const open = !!until;
  const hours = until ? Math.max(0, Math.floor((Date.parse(until) - openedAt) / 3_600_000)) : 0;

  // Bilgi notu: WhatsApp'ın 24 saat kuralı (engel değil, bilgilendirme)
  const info = open
    ? `Cevap yazabilirsiniz: müşterinin son mesajından sonra 24 saat serbest mesaj gönderilebilir (${
        hours > 0 ? `${hours} saat` : "1 saatten az"
      } kaldı). Gönderince bekleyen cevaplar işlenir.`
    : hasReplies
      ? "Müşterinin son mesajının üzerinden 24 saat geçti. WhatsApp bu süreden sonra yalnızca onaylı şablona izin veriyor; firma yeniden yazınca buradan cevap verebilirsiniz."
      : "Firma henüz WhatsApp'tan yazmadı. WhatsApp, müşteri yazdıktan sonraki 24 saat içinde serbest mesaja izin veriyor; o zamana kadar yalnızca şablon gönderilebilir.";

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
      <p className="flex items-start gap-1.5 rounded-md bg-sky-50 px-2 py-1.5 text-[11px] text-sky-900">
        <InfoIcon className="mt-px size-3.5 shrink-0" aria-hidden />
        {info}
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={4000}
        disabled={!open}
        placeholder={open ? "Müşteriye cevap yazın…" : "Firma yazınca açılır"}
        className="resize-none rounded-md border border-input bg-background px-2 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      />
      <div className="flex justify-end">
        <Button
          className="h-7 px-3 text-xs"
          disabled={!open || disabled || !text.trim()}
          onClick={async () => {
            if (await onReply(text)) setText("");
          }}
        >
          Gönder
        </Button>
      </div>
    </div>
  );
}

/** Son yüklemede olmayan (eski) bakiyeler: kontrol edilene kadar mesaj gitmez */
function MissingNotice({
  row,
  canAct,
  busy,
  onDone,
  onError,
}: {
  row: DisplayRow;
  canAct: boolean;
  busy: boolean;
  onDone: (note: string) => string;
  onError: (message: string) => void;
}) {
  const [note, setNote] = useState<string | null>(null);
  const old = row.parts.filter((p) => p.missing);
  if (!old.length && !note) return null;
  const unchecked = old.some((p) => !p.confirmed && p.balance > 0);
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-lg border p-2.5 text-xs",
        unchecked ? "border-amber-300 bg-amber-50 text-amber-950" : "border-border bg-muted/40",
      )}
    >
      {note && <p className="font-medium text-emerald-800">{note}</p>}
      {old.length > 0 && (
        <>
          <p className="font-semibold">{unchecked ? "Son yüklenen Excel'de yok: kontrol edin" : "Son yüklenen Excel'de yoktu"}</p>
          <ul className="flex flex-col gap-0.5">
            {old.map((p, i) => (
              <li key={i}>
                {p.unit ?? "Grup şirketi yok"} · <b>{formatMoney(p.balance)}</b> · son görüldüğü dosya {formatDay(p.seenAt)}
                {p.confirmed && (p.balance > 0 ? " · borç devam ediyor (onaylandı)" : " · ödendi, bakiye sıfırlandı")}
              </li>
            ))}
          </ul>
        </>
      )}
      {unchecked && (
        <>
          <p className="text-[11px]">
            DİA&apos;da bakın: borç sürüyorsa &quot;Borç devam ediyor&quot; (mesaj gidebilir), ödendiyse &quot;Ödedi&quot;
            (bakiye 0 olur). Firma hiçbir durumda silinmez.
          </p>
          {canAct && (
            <MissingActions
              row={row}
              units={null}
              disabled={busy}
              size="md"
              onError={onError}
              onDone={(text) => setNote(onDone(text))}
            />
          )}
        </>
      )}
    </div>
  );
}
