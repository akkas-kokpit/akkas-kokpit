"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BellPlus,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronDown,
  ExternalLink,
  EyeOff,
  FileText,
  Info as InfoIcon,
  Loader2,
  MessageCircle,
  Paperclip,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  Reply,
  SendHorizontal,
  TriangleAlert,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  addReceivableReminder,
  cancelReceivableReminder,
  dayLocative,
  dayPossessive,
  fetchReceivableFirm,
  recordCallOutcome,
  markReceivableRepliesUnseen,
  fetchFirmHistory,
  fetchPaymentCalendar,
  paymentLabel,
  sendReceivableMedia,
  markReceivableRepliesSeen,
  sendReceivableReply,
  handleReceivableReply,
  KAPSO_INBOX_URL,
  OUTBOUND_LABELS,
  REPLY_ACTION_LABELS,
  REPLY_MEDIA_LABELS,
  canSendNow,
  sendReceivableMessages,
  requestRegistryContactDelete,
  addFirmContact,
  deleteFirmContact,
  addFirmNote,
  collectorOf,
  deleteFirmNote,
  fetchAssignments,
  updateFirmNote,
  moveFirmsCollector,
  setFirmAssignee,
  updateFirmContact,
  sendToExcelNumber,
  type AssignableUser,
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
  type DiaInfo,
  type FirmInvoice,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ErrorNote } from "../offers/offer-ui";
import { DecisionBadge } from "./decision-badge";
import { MissingActions } from "./missing-actions";
import type { DisplayRow } from "./rows";
import { PaymentCalendarStrip } from "./payment-calendar";
import { ContactsEditor } from "./contacts-editor";
import { useReceivablesLive } from "./live";
import { ReplyMediaView } from "./reply-media";
import { CollectorPicker } from "./assignment-bar";
import { NotesSection, UnsavedNoteDialog } from "./notes-section";
import { useUnsavedChangesGuard } from "../checkup/checkup-hooks";
import { formatPhone } from "@/lib/phone";

/**
 * Firma paneli (Cari Borçlar'da satıra tıklayınca sağda açılır):
 * mesaj kuralının sonucu, tahsilat ayarı, aylık fatura tutarı, hatırlatma /
 * hatırlatma, tahsilat geçmişi ve bakiye geçmişi.
 * Değiştirmek için "receivables:manage" izni gerekir; yoksa yalnızca görüntülenir.
 */

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

const MODE_HINTS: Record<CollectionMode, string> = {
  NORMAL: "Kurallara uyuyorsa mesaj gider",
  NO_MESSAGE: "Mesaj gitmez; borç kurala uyunca ara ara \"Bakiye uyarısı\" verir",
  CALL_ONLY: "Mesaj gitmez; borç kurala uyunca \"Aranacak\" listesine düşer",
};

type ReminderType = "date" | "monthly" | "every";

type Tab = "whatsapp" | "contacts" | "settings" | "notes" | "invoices" | "history";

/**
 * Sağ panel (liste yanında, sayfa kaymaz). Üstte özet, altta sekmeler:
 * WhatsApp · Ayar ve hatırlatma · Geçmiş. Sekme içeriği kendi içinde kayar.
 */
const DETAILS_KEY = "cari-borclar:firma-ayrinti";

export function FirmPanel({
  row,
  canManage,
  canSend,
  kapsoReady,
  today,
  viewAll = false,
  collectors = [],
  guardRef,
  compact = false,
  onClose,
  onChanged,
}: {
  /** Gelen kutusu: üst özet kısa (takvim ve son not "Ayrıntılar"da), sohbet kalan yüksekliği doldurur */
  compact?: boolean;
  /** Kaydedilmemiş not varken panel dışından gelen kapatma / başka firma açma bunu çağırır */
  guardRef?: React.MutableRefObject<((proceed: () => void) => void) | null>;
  /** Var olan Tahsilat Takibi değerleri (taşıma önerileri) */
  collectors?: string[];
  /** Liste satırı: seçili birimlerin toplamı ve dökümü */
  row: DisplayRow;
  canManage: boolean;
  /** "Tüm tahsilatları gör": firmaya sorumlu atayabilir */
  viewAll?: boolean;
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
  // WhatsApp yazışmaları yalnız "WhatsApp mesajı gönder" yetkisiyle görünür
  const [tab, setTab] = useState<Tab>(canSend ? "whatsapp" : "contacts");
  // Yazılıp kaydedilmemiş not: panel kapanırken, başka firma ya da sayfa açılırken sorulur
  const [noteDraft, setNoteDraft] = useState("");
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const noteDirty = noteDraft.trim().length > 0;
  const router = useRouter();
  useUnsavedChangesGuard(noteDirty, (href) => setPendingLeave(() => () => router.push(href)));
  useEffect(() => {
    if (!guardRef) return;
    guardRef.current = noteDirty ? (proceed) => setPendingLeave(() => proceed) : null;
    return () => {
      guardRef.current = null;
    };
  }, [noteDirty, guardRef]);
  const guard = (proceed: () => void) => (noteDirty ? setPendingLeave(() => proceed) : proceed());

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

  // WhatsApp sohbeti açıkken bekleyen cevap varsa "gördüm" kaydı: Bugün → Cevap verdi'de alta iner.
  // Sohbet açıkken yeni cevap düşerse o da görülmüş sayılır.
  const seenFor = useRef<string | null>(null);
  const latestPending = firm?.replies.find((r) => !r.handledAt)?.id ?? null;
  const hasPending = latestPending !== null;
  useEffect(() => {
    const key = `${row.firmRef}:${latestPending}`;
    if (tab !== "whatsapp" || !hasPending || seenFor.current === key) return;
    seenFor.current = key;
    const firmKey = row.firmKey;
    markReceivableRepliesSeen(row.firmRef)
      .then(async (count) => {
        if (!count) return;
        onChanged();
        const updated = await fetchReceivableFirm(row.firmRef);
        setLoaded((l) => (l && l.firmKey === firmKey ? { ...l, firm: updated } : l));
      })
      .catch(() => undefined);
  }, [tab, hasPending, latestPending, row.firmRef, row.firmKey, onChanged]);

  // Canlı: sohbet açıkken yeni mesaj, tik ya da başkasının "işlendi"si sayfa yenilenmeden gelir
  useReceivablesLive(canSend && tab === "whatsapp", () => {
    const firmKey = row.firmKey;
    fetchReceivableFirm(row.firmRef)
      .then((updated) => setLoaded((l) => (l && l.firmKey === firmKey ? { ...l, firm: updated } : l)))
      .catch(() => undefined);
  });

  async function sendOne(force = false) {
    setBusy(true);
    setActionError(null);
    try {
      const result = await sendReceivableMessages([row.firmRef], null, force);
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

  // "Okunmadı yap": açık kalırsa hemen yeniden "gördü" sayılacağı için panel kapanır (WhatsApp gibi)
  async function markUnread() {
    setBusy(true);
    setActionError(null);
    try {
      await markReceivableRepliesUnseen(row.firmRef);
      onChanged();
      onClose();
    } catch (err) {
      setActionError(errorText(err, "İşaretlenemedi."));
    } finally {
      setBusy(false);
    }
  }

  const active = firm?.reminders.filter((r) => r.status === "ACTIVE") ?? [];
  const closed = firm?.reminders.filter((r) => r.status !== "ACTIVE") ?? [];
  const pendingReplies = firm?.replies.filter((r) => !r.handledAt).length ?? 0;
  // Üst özet: kısa (varsayılan) ya da ayrıntılı; seçim bu tarayıcıda hatırlanır
  const [details, setDetails] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(DETAILS_KEY) === "1";
    } catch {
      return false;
    }
  });
  function toggleDetails() {
    setDetails((v) => {
      try {
        window.localStorage.setItem(DETAILS_KEY, v ? "0" : "1");
      } catch {
        /* depolama kapalı */
      }
      return !v;
    });
  }
  const decision = firm?.decision ?? row.decision;
  // Mesajın gideceği numara: firma ayrıntısı yüklendiyse oradan (öncelikli kişi değişince hemen güncellenir)
  const waMobile = firm ? firm.mobile : row.mobile;
  const waContact = firm?.contacts?.find((c) => c.isPrimary) ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Başlık ve özet: sabit */}
      <div className="flex flex-col gap-1.5 border-b border-border px-5 pt-3 pb-2">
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
            onClick={() => guard(onClose)}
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
        {details && <FirmInsights row={row} />}
        {(!compact || details) && (
          <PaymentCalendarStrip calendar={current ? current.calendar : undefined} compact={!details} />
        )}
        {details ? (
          <>
            <div className="grid grid-cols-3 gap-1.5 text-xs">
              {firm && Math.abs(firm.balance - row.balance) > 0.5 ? (
                // Birim seçiliyken: seçili birimlerin bakiyesi + firmanın toplamı
                <Info label="Bakiye (seçili grup şirketi)" value={formatMoney(row.balance)} hint={`Tüm grup şirketleri: ${formatMoney(firm.balance)}`} />
              ) : (
                <Info label="Bakiye" value={formatMoney(firm?.balance ?? row.balance)} />
              )}
              <Info
                label="Aylık fatura"
                value={
                  firm?.monthlyAmount
                    ? formatMoney(firm.monthlyAmount)
                    : row.invoiceMonthly
                      ? `${formatMoney(row.invoiceMonthly)} (faturalardan)`
                      : "Girilmemiş"
                }
                hint={
                  row.oldestUnpaid
                    ? `En eski ödenmemiş fatura ${formatDate(row.oldestUnpaid)}${row.carryOver ? " · devreden borç var" : ""}`
                    : firm?.decision.months
                      ? `${firm.decision.months.toLocaleString("tr-TR")} aylık`
                      : undefined
                }
              />
              <Info
                label="WhatsApp"
                value={waMobile ? formatMobile(waMobile) : "Cep yok"}
                hint={waContact ? `${waContact.name || "isimsiz"} · öncelikli kişi` : waMobile ? "Excel'deki numara" : undefined}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
              <DecisionBadge decision={decision} />
              {decision.reason && <span className="text-muted-foreground">{decision.reason}</span>}
              <LastMessageInfo row={row} label={decision.label} />
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span>
              <span className="text-muted-foreground">Bakiye </span>
              <b className="tabular-nums">{formatMoney(row.balance)}</b>
              {firm && Math.abs(firm.balance - row.balance) > 0.5 && (
                <span className="text-muted-foreground"> (tümü {formatMoney(firm.balance)})</span>
              )}
            </span>
            <span>
              <span className="text-muted-foreground">Aylık </span>
              <b className="tabular-nums">
                {firm?.monthlyAmount
                  ? formatMoney(firm.monthlyAmount)
                  : row.invoiceMonthly
                    ? formatMoney(row.invoiceMonthly)
                    : "—"}
              </b>
            </span>
            <span title={waContact ? `${waContact.name || "isimsiz"} · öncelikli kişi` : waMobile ? "Excel'deki numara" : undefined}>
              <span className="text-muted-foreground">WhatsApp </span>
              <b className="tabular-nums">{waMobile ? formatMobile(waMobile) : "cep yok"}</b>
              {waContact?.name && <span className="text-muted-foreground"> · {waContact.name}</span>}
            </span>
            <span title={decision.reason ?? undefined}>
              <DecisionBadge decision={decision} />
            </span>
            <LastMessageInfo row={row} label={decision.label} />
          </div>
        )}
        {firm?.notes?.[0] && (!compact || details) && (
          <button
            type="button"
            onClick={() => setTab("notes")}
            className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-1 text-left text-[11px] hover:bg-amber-50"
            title="Bütün notlar"
          >
            <span className="shrink-0 font-semibold text-amber-900">Son not:</span>
            <span className={cn("flex-1", details ? "line-clamp-2" : "line-clamp-1")}>{firm.notes[0].text}</span>
            <span className="shrink-0 text-muted-foreground">
              {firm.notes[0].user ?? ""} · {formatDay(firm.notes[0].createdAt.slice(0, 10))}
            </span>
          </button>
        )}
        {details && !!firm?.dia?.length && <DiaInfoRow dia={firm.dia} />}
        <button
          type="button"
          onClick={() => toggleDetails()}
          className="flex w-fit items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          aria-expanded={details}
        >
          {details ? "Kısalt" : compact ? "Ayrıntılar (takvim, son not, kartlar)" : "Ayrıntılar (takvim, kartlar, DİA bilgisi)"}
          <ChevronDown className={cn("size-3.5 transition-transform", details && "rotate-180")} aria-hidden />
        </button>
        {current?.error && <ErrorNote>{current.error}</ErrorNote>}
        {actionError && <ErrorNote>{actionError}</ErrorNote>}
      </div>

      {/* Sekmeler */}
      <div className="sticky top-0 z-10 flex border-b border-border bg-card px-4 text-xs">
        {canSend && (
          <TabButton active={tab === "whatsapp"} onClick={() => setTab("whatsapp")} badge={pendingReplies} badgeTone="danger">
            WhatsApp
          </TabButton>
        )}
        <TabButton
          active={tab === "contacts"}
          onClick={() => setTab("contacts")}
          badge={firm?.contacts?.length ?? 0}
          badgeTone={firm && !firm.mobile ? "danger" : undefined}
        >
          İletişim
        </TabButton>
        <TabButton active={tab === "settings"} onClick={() => setTab("settings")} badge={active.length}>
          {canSend ? "Ayar ve hatırlatma" : "Ayar"}
        </TabButton>
        <TabButton active={tab === "notes"} onClick={() => setTab("notes")} badge={firm?.notes?.length ?? 0}>
          Notlar
        </TabButton>
        {!!firm?.invoices?.length && (
          <TabButton active={tab === "invoices"} onClick={() => setTab("invoices")} badge={firm.invoices.length}>
            Faturalar
          </TabButton>
        )}
        <TabButton active={tab === "history"} onClick={() => setTab("history")}>
          Geçmiş
        </TabButton>
      </div>

      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto",
          compact && tab === "whatsapp" ? "flex flex-col px-4 py-2" : "px-5 py-3",
        )}
      >
        {!current && <p className="text-xs text-muted-foreground">Yükleniyor…</p>}

        {firm && canSend && tab === "whatsapp" && (
          <WhatsAppSection
            fill={compact}
            firm={firm}
            canSend={canSend}
            kapsoReady={kapsoReady}
            busy={busy}
            unreachable={row.firm.contact.unreachable ?? 0}
            onSend={(force) => void sendOne(force)}
            onHandle={(id) => run(async () => (await handleReceivableReply(id)) ?? (await fetchReceivableFirm(row.firmRef)))}
            onReply={(text, replyTo) => run(() => sendReceivableReply(row.firmRef, text, replyTo))}
            onSendFile={(file, caption, replyTo) => run(() => sendReceivableMedia(row.firmRef, file, caption, replyTo))}
            onIncomingCall={(outcome, note) => run(() => recordCallOutcome(row.firmRef, outcome, note, true))}
            onMarkUnread={() => void markUnread()}
            onOpenContacts={() => setTab("contacts")}
          />
        )}

        {firm && tab === "contacts" && (
          <ContactsEditor
            firm={firm}
            excelPhone={row.phoneRaw}
            canEdit
            busy={busy}
            onAdd={(input) => run(() => addFirmContact({ firmRef: row.firmRef, ...input }))}
            onUpdate={(id, input) => run(() => updateFirmContact(id, input))}
            onDelete={(id) => run(() => deleteFirmContact(id))}
            onUseExcel={() => run(() => sendToExcelNumber(row.firmRef))}
            onRequestDelete={async (contactId, reason) => {
              let approvers = 0;
              const ok = await run(async () => {
                const result = await requestRegistryContactDelete(contactId, row.firmRef, reason);
                approvers = result.approverCount;
                return result.firm;
              });
              return ok ? { approverCount: approvers } : null;
            }}
          />
        )}

        {firm && tab === "notes" && (
          <NotesSection
            notes={firm.notes ?? []}
            draft={noteDraft}
            onDraft={setNoteDraft}
            busy={busy}
            canDeleteAll={viewAll}
            onAdd={async (text) => {
              const ok = await run(() => addFirmNote(row.firmRef, text));
              if (ok) setNoteDraft("");
              return ok;
            }}
            onUpdate={(id, text) => run(() => updateFirmNote(id, text))}
            onDelete={(id) => run(() => deleteFirmNote(id))}
          />
        )}

        {firm && tab === "settings" && (
          <div className="flex flex-col gap-4">
            <AssigneeSection
              firm={firm}
              collector={collectorOf(row) || null}
              diaCollector={row.dia?.collector?.trim() || null}
              moved={!!row.movedCollector}
              collectors={collectors}
              rowAssignee={row.assignee ?? null}
              canAssign={viewAll}
              busy={busy}
              onSave={(userId) => run(() => setFirmAssignee(row.firmRef, userId))}
              onMove={(collector) =>
                run(async () => {
                  await moveFirmsCollector([row.firmRef], collector);
                  return fetchReceivableFirm(row.firmRef);
                })
              }
            />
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
                Hatırlatma
              </h3>
              {firm.mode !== "NORMAL" && (
                <p className="rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                  Bu firma &quot;{MODE_LABELS[firm.mode]}&quot; ayarlı: hatırlatma yalnız WhatsApp mesajı alan firmalarda
                  çalışır. Ayarı &quot;Normal&quot;e çevirince eklenenler yeniden geçerli olur.
                </p>
              )}
              {active.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Açık hatırlatma yok. Müşteri &quot;şu tarihte hatırlatın&quot; derse ekleyin; o güne kadar otomatik
                  mesaj gitmez.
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

        {firm && tab === "invoices" && (
          <InvoiceList invoices={firm.invoices ?? []} from={firm.invoicesFrom ?? null} balance={row.balance} />
        )}

        {firm && tab === "history" && (
          <div className="flex flex-col gap-4">
            <BalanceHistory history={current?.history ?? []} />
            <section className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold">İşlem geçmişi</h3>
              <p className="-mt-1 text-[10px] text-muted-foreground">Mesajlar, notlar, sözler, taşımalar</p>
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
                <p className="text-[11px] text-muted-foreground">Henüz işlem yok.</p>
              )}
            </section>
          </div>
        )}
      </div>
      <UnsavedNoteDialog
        open={pendingLeave !== null}
        busy={busy}
        onCancel={() => setPendingLeave(null)}
        onDiscard={() => {
          const proceed = pendingLeave;
          setNoteDraft("");
          setPendingLeave(null);
          proceed?.();
        }}
        onSave={async () => {
          const proceed = pendingLeave;
          if (await run(() => addFirmNote(row.firmRef, noteDraft))) {
            setNoteDraft("");
            setPendingLeave(null);
            proceed?.();
          } else {
            // Kaydedilemedi: hata panelde görünür, kullanıcı karar versin
            setPendingLeave(null);
            setTab("notes");
          }
        }}
      />
    </div>
  );
}

/**
 * Son giden mesaj: durum etiketi başka bir şey söylerken ("Geri aranacak", "Bekliyor"…) mesajın
 * gittiği kaybolmasın. Durum zaten "Gönderildi: …" ise tekrar yazılmaz.
 */
function LastMessageInfo({ row, label }: { row: ReceivableRow; label: string }) {
  const m = row.firm.lastMessage;
  if (!m || label.startsWith("Gönderildi")) return null;
  return (
    <span className="text-[11px] text-muted-foreground">
      Son mesaj: {formatDateTime(m.sentAt)} ·{" "}
      <span className={cn(m.status === "FAILED" ? "text-red-700" : m.status === "READ" ? "text-sky-700" : undefined)}>
        {OUTBOUND_LABELS[m.status].toLocaleLowerCase("tr-TR")}
      </span>
    </span>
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
  if (r.everyMonths) return `${r.everyMonths} ayda bir hatırlat`;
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
          {(reminder.monthlyDay || reminder.everyMonths) && reminder.nextDate && `Sıradaki: ${formatDate(reminder.nextDate)} · `}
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
    kind: "REMIND";
    date?: string | null;
    monthlyDay?: number | null;
    everyMonths?: number | null;
    note?: string | null;
  }) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ReminderType>("date");
  const [date, setDate] = useState("");
  const [day, setDay] = useState(5);
  const [every, setEvery] = useState(3);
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
        : type === "every"
          ? { kind: "REMIND", date, everyMonths: every, note: note.trim() || null }
          : { kind: "REMIND", date, note: note.trim() || null },
    );
    if (ok) setOpen(false);
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["date", "Bu tarihte hatırlat"],
            ["monthly", "Her ay hatırlat"],
            ["every", "Birkaç ayda bir hatırlat"],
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
      <div className={cn("grid gap-2", type === "every" ? "sm:grid-cols-[150px_150px_1fr]" : "sm:grid-cols-[150px_1fr]")}>
        {type === "every" && (
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted-foreground">Kaç ayda bir?</span>
            <select
              value={every}
              onChange={(e) => setEvery(Number(e.target.value))}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
            >
              {[2, 3, 4, 6, 12].map((n) => (
                <option key={n} value={n}>
                  {n === 12 ? "Yılda bir (12 ay)" : `${n} ayda bir`}
                </option>
              ))}
            </select>
          </label>
        )}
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
            <span className="text-muted-foreground">{type === "every" ? "İlk hatırlatma" : "Hatırlatma tarihi"}</span>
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
            placeholder="Ör. Ahmet Bey aradı, ayın 20'sinde hatırlatın dedi"
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {type === "monthly"
          ? "Her ay seçilen gün hatırlatma gider; o ay borcu yoksa atlanır. Bu firmaya başka otomatik mesaj gitmez."
          : type === "every"
            ? `İlk hatırlatma seçilen gün, sonra ${every} ayda bir aynı gün gider; borcu yoksa atlanır. Aradaki aylarda bu firmaya başka otomatik mesaj gitmez.`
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
  | { kind: "in"; at: string; r: ReceivableFirmDetail["replies"][number] }
  | { kind: "note"; at: string; l: ReceivableFirmDetail["logs"][number] };

/** Sohbette gösterilen firma geçmişi kayıtları: aramalar, numara değişikliği, bakiye uyarısı */
const CHAT_NOTE = /^(Arandı:|WhatsApp'tan aradı:|Cep numarası|Bakiye uyarısı)/;

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

/** WhatsApp'taki gibi tikler: gönderildi ✓, iletildi ✓✓, okundu mavi ✓✓ */
function Ticks({ status }: { status: ReceivableFirmDetail["messages"][number]["status"] }) {
  if (status === "FAILED") return <TriangleAlert className="size-3.5 text-red-600" aria-label="İletilemedi" />;
  if (status === "SENT") return <Check className="size-3.5 text-slate-400" aria-label="Gönderildi" />;
  return <CheckCheck className={cn("size-3.5", status === "READ" ? "text-sky-500" : "text-slate-400")} aria-label={OUTBOUND_LABELS[status]} />;
}

/** WhatsApp sohbet görünümü: eskiden yeniye, gün ayraçlı; aramalar ortada not olarak */
/** Balonun içindeki metnin kısa hali (alıntı için) */
function quoteOf(item: TimelineItem): ChatQuote | null {
  if (item.kind === "out") {
    if (!item.m.wamid) return null;
    const text = item.m.media
      ? `${item.m.media.type === "image" ? "📷" : "📄"} ${item.m.media.name ?? "Dosya"}${item.m.text ? ` · ${item.m.text}` : ""}`
      : item.m.manual
        ? (item.m.text ?? "")
        : `Bakiye hatırlatma şablonu${item.m.balance !== null ? ` · ${formatMoney(item.m.balance)}` : ""}`;
    return { wamid: item.m.wamid, from: "us", text };
  }
  if (item.kind === "in" && item.r.wamid && !item.r.reaction) {
    const text = item.r.action
      ? REPLY_ACTION_LABELS[item.r.action]
      : item.r.media
        ? `${item.r.media.type === "image" ? "📷 Görsel" : `📄 ${item.r.media.name ?? "Belge"}`}${item.r.text && !item.r.media.guessed ? ` · ${item.r.text}` : ""}`
        : (item.r.text ?? "");
    return { wamid: item.r.wamid, from: "customer", text };
  }
  return null;
}

/** Balonun yanındaki "Yanıtla" düğmesi (üzerine gelince görünür) */
function QuoteButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Alıntılayarak yanıtla"
      aria-label="Alıntılayarak yanıtla"
      className="flex size-7 shrink-0 items-center justify-center self-center rounded-full bg-white/80 text-slate-500 opacity-0 shadow-sm transition-opacity hover:text-slate-900 focus-visible:opacity-100 group-hover:opacity-100"
    >
      <Reply className="size-4" aria-hidden />
    </button>
  );
}

function ChatView({
  items,
  fill = false,
  quotes,
  onQuote,
}: {
  items: TimelineItem[];
  /** Kalan yüksekliği doldur (gelen kutusu) */
  fill?: boolean;
  /** Alıntılanan mesajların özeti (wamid → kimden + metin) */
  quotes: Record<string, { from: "us" | "customer"; text: string }>;
  /** Verilirse balonların yanında "Yanıtla" düğmesi çıkar */
  onQuote?: (quote: ChatQuote) => void;
}) {
  // Yalnız sohbet kutusu en alta kayar (panelin kendisi kaymaz)
  // Görsel sonradan yüklenip boy uzayınca da en altta kalır (kullanıcı yukarı kaydırmadıysa)
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    stick.current = true;
    el.scrollTop = el.scrollHeight;
  }, [items.length]);
  useEffect(() => {
    const el = box.current;
    const inner = list.current;
    if (!el || !inner || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);
  // Alıntıya tıklayınca o mesaja kaydır ve kısa süre vurgula
  const goTo = (wamid: string) => {
    const el = box.current?.querySelector<HTMLElement>(`[data-wamid="${CSS.escape(wamid)}"]`);
    if (!el) return;
    stick.current = false;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("ring-2", "ring-amber-400");
    window.setTimeout(() => el.classList.remove("ring-2", "ring-amber-400"), 1600);
  };
  const quoteBox = (wamid: string | null | undefined) => {
    if (!wamid) return null;
    const q = quotes[wamid];
    return (
      <QuoteBox
        quote={{ wamid, from: q?.from ?? "customer", text: q?.text ?? "Önceki bir mesaj" }}
        onClick={() => goTo(wamid)}
        className="mb-1"
      />
    );
  };
  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
      className={cn(
        "min-h-40 overflow-y-auto rounded-lg border border-border bg-[#efeae2] p-3 dark:bg-muted/40",
        fill ? "!shrink flex-1" : "max-h-[max(280px,calc(100dvh-420px))]",
      )}
    >
      <ol ref={list} className="flex flex-col gap-1.5">
        {items.map((item, i) => {
          const day = dayLabel(item.at);
          const sep = i === 0 || dayLabel(items[i - 1].at) !== day;
          const key = item.kind === "out" ? `o${item.m.id}` : item.kind === "in" ? `i${item.r.id}` : `n${item.l.id}`;
          return (
            <li key={key} className="flex flex-col gap-1.5">
              {sep && (
                <span className="mx-auto my-1 rounded-md bg-white/90 px-2 py-0.5 text-[10px] font-medium text-slate-600 shadow-sm dark:bg-background">
                  {day}
                </span>
              )}
              {item.kind === "out" ? (
                <div className="group ml-auto flex max-w-[85%] items-start gap-1">
                {onQuote && quoteOf(item) && <QuoteButton onClick={() => onQuote(quoteOf(item)!)} />}
                <div
                  data-wamid={item.m.wamid ?? undefined}
                  className="min-w-0 rounded-lg rounded-tr-none bg-[#d9fdd3] px-2.5 py-1.5 text-xs text-slate-900 shadow-sm transition-shadow"
                >
                  {quoteBox(item.m.replyTo)}
                  {item.m.media ? (
                    <div className="flex flex-col gap-1">
                      <ReplyMediaView replyId={item.m.id} media={item.m.media} sent />
                      {item.m.text && <p className="whitespace-pre-wrap">{item.m.text}</p>}
                    </div>
                  ) : item.m.manual ? (
                    <p className="whitespace-pre-wrap">{item.m.text ?? "mesaj"}</p>
                  ) : (
                    <p>
                      <span className="font-medium">Bakiye hatırlatma şablonu</span>
                      {item.m.balance !== null && ` · ${formatMoney(item.m.balance)}`}
                      <span className="block text-[10px] text-slate-500">{item.m.templateName}</span>
                    </p>
                  )}
                  {item.m.error && <p className="text-[10px] text-red-700">{item.m.error}</p>}
                  <span className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                    {item.m.manual ? (item.m.sentBy ? `Kokpit · ${item.m.sentBy}` : "Kapso") : item.m.sentBy}
                    <span>{timeLabel(item.m.sentAt)}</span>
                    <Ticks status={item.m.status} />
                  </span>
                </div>
                </div>
              ) : item.kind === "in" && item.r.reaction ? (
                // Emoji tepkisi: WhatsApp'taki gibi küçük etiket, cevap sayılmaz
                <span
                  className="mr-auto inline-flex items-center gap-1 rounded-full border border-border bg-white px-2 py-0.5 text-[11px] text-slate-600 shadow-sm"
                  title="Müşteri mesajımıza emojiyle tepki verdi (cevap sayılmaz)"
                >
                  <span className="text-sm leading-none">{item.r.reaction}</span>
                  tepki verdi · {timeLabel(item.r.receivedAt)}
                </span>
              ) : item.kind === "in" ? (
                <div className="group mr-auto flex max-w-[85%] items-start gap-1">
                <div
                  data-wamid={item.r.wamid}
                  className="min-w-0 rounded-lg rounded-tl-none bg-white px-2.5 py-1.5 text-xs text-slate-900 shadow-sm transition-shadow"
                >
                  {quoteBox(item.r.replyTo)}
                  {item.r.otherFirm && (
                    <span className="block text-[10px] font-medium text-sky-700">{item.r.otherFirm} mesajına (aynı numara)</span>
                  )}
                  {item.r.action ? (
                    <span className="inline-block rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-medium text-sky-800">
                      {REPLY_ACTION_LABELS[item.r.action]}
                    </span>
                  ) : item.r.media ? (
                    <div className="flex flex-col gap-1">
                      <ReplyMediaView replyId={item.r.id} media={item.r.media} />
                      {item.r.text && !item.r.media.guessed && <p className="whitespace-pre-wrap">{item.r.text}</p>}
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap">{item.r.text ?? "mesaj"}</p>
                  )}
                  <span className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                    {item.r.handledAt ? (
                      `işlendi${item.r.handledBy ? ` · ${item.r.handledBy}` : ""}`
                    ) : (
                      <>
                        <b className="text-rose-700">işlenmedi</b>
                        {!!item.r.seenBy?.length && (
                          <span title={item.r.seenBy.map((x) => `${x.name} · ${formatDateTime(x.at)}`).join("\n")}>
                            · gördü: {item.r.seenBy.map((x) => x.name.split(" ")[0]).join(", ")}
                          </span>
                        )}
                      </>
                    )}
                    <span>{timeLabel(item.r.receivedAt)}</span>
                  </span>
                </div>
                {onQuote && quoteOf(item) && <QuoteButton onClick={() => onQuote(quoteOf(item)!)} />}
                </div>
              ) : (
                <span className="mx-auto flex max-w-[90%] items-center gap-1 rounded-md bg-[#fff5c4] px-2 py-1 text-center text-[11px] text-slate-700 shadow-sm">
                  {item.l.text.startsWith("WhatsApp'tan aradı: açılamadı") ? (
                    <PhoneMissed className="size-3 shrink-0 text-red-600" aria-hidden />
                  ) : item.l.text.startsWith("WhatsApp'tan aradı:") ? (
                    <PhoneIncoming className="size-3 shrink-0" aria-hidden />
                  ) : item.l.text.startsWith("Arandı:") ? (
                    <Phone className="size-3 shrink-0" aria-hidden />
                  ) : (
                    <InfoIcon className="size-3 shrink-0" aria-hidden />
                  )}
                  {item.l.text.replace(/ \(sıraya dönüş [^)]*\)$/, "")}
                  <span className="text-[10px] text-slate-500">
                    · {item.l.user ? `${item.l.user} · ` : ""}
                    {timeLabel(item.l.createdAt)}
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function WhatsAppSection({
  fill = false,
  firm,
  canSend,
  kapsoReady,
  busy,
  unreachable,
  onOpenContacts,
  onSend,
  onHandle,
  onReply,
  onSendFile,
  onIncomingCall,
  onMarkUnread,
}: {
  firm: ReceivableFirmDetail;
  canSend: boolean;
  kapsoReady: boolean;
  busy: boolean;
  unreachable: number;
  /** "İletişim" sekmesine geç */
  onOpenContacts: () => void;
  onSend: (force?: boolean) => void;
  onHandle: (id: number) => void;
  onReply: (text: string, replyTo: string | null) => Promise<boolean>;
  onSendFile: (file: File, caption: string, replyTo: string | null) => Promise<boolean>;
  /** Müşteri WhatsApp'tan aradı (arama telefondaki WhatsApp Business'a gelir; burada kaydedilir) */
  onIncomingCall?: (outcome: IncomingOutcome, note: string) => Promise<boolean>;
  /** "Okunmadı yap": sohbet yeniden "Görülmedi" olur (panel kapanır) */
  onMarkUnread?: () => void;
  /** Kalan yüksekliği doldur (gelen kutusu) */
  fill?: boolean;
}) {
  const pending = firm.replies.filter((r) => !r.handledAt);
  /** Alıntıyla yanıt: ↩ ile seçilen mesaj */
  const [quote, setQuote] = useState<ChatQuote | null>(null);
  const canQuote = canSend && !!firm.replyWindowUntil && kapsoReady;
  // Numara = sohbet: "İşlendi" o numaranın bekleyen hepsini işler; numara başına tek kart (en son gelen)
  const pendingByPhone = [...new Set(pending.map((r) => r.phone))].map((phone) => {
    const list = pending.filter((r) => r.phone === phone);
    return { r: list[0], count: list.length };
  });
  const timeline: TimelineItem[] = [
    ...firm.messages.map((m) => ({ kind: "out" as const, at: m.sentAt, m })),
    ...firm.replies.map((r) => ({ kind: "in" as const, at: r.receivedAt, r })),
    ...firm.logs.filter((l) => CHAT_NOTE.test(l.text)).map((l) => ({ kind: "note" as const, at: l.createdAt, l })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const willSend = canSendNow(firm.decision);
  const [confirmForce, setConfirmForce] = useState(false);
  const [callOpen, setCallOpen] = useState(false);

  return (
    <section className={cn("flex flex-col gap-2", fill && "min-h-0 flex-1 [&>*]:shrink-0")}>
      <div className={cn("flex flex-wrap items-center gap-2", fill ? "justify-end" : "justify-between")}>
        <h3 className={cn("flex items-center gap-2 text-sm font-semibold", fill && "sr-only")}>
          <MessageCircle className="size-4" aria-hidden />
          WhatsApp
        </h3>
        <div className="flex gap-2">
          {canSend && onIncomingCall && !callOpen && (
            <Button
              variant="outline"
              className="h-8 px-3 text-xs"
              disabled={busy}
              title="Müşteri WhatsApp'tan aradıysa kaydedin: arama Kokpit'e gelmez (numara telefondaki WhatsApp Business'ta açık)"
              onClick={() => setCallOpen(true)}
            >
              <PhoneIncoming className="mr-1 size-3.5" aria-hidden />
              WhatsApp&apos;tan aradı
            </Button>
          )}
          {canSend && onMarkUnread && firm.replies.length > 0 && (
            <Button
              variant="outline"
              className="h-8 px-3 text-xs"
              disabled={busy}
              title="WhatsApp'taki gibi: sohbet yeniden &quot;Görülmedi&quot; olur, listede yeşil görünür (herkes için)"
              onClick={onMarkUnread}
            >
              <EyeOff className="mr-1 size-3.5" aria-hidden />
              Okunmadı yap
            </Button>
          )}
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
            <Button className="h-8 px-3 text-xs" disabled={busy || !kapsoReady} onClick={() => onSend()}>
              Şimdi gönder
            </Button>
          )}
          {canSend && firm.decision.canForce && !confirmForce && (
            <Button
              variant="outline"
              className="h-8 px-3 text-xs"
              disabled={busy || !kapsoReady}
              title="Son mesajın üzerinden bekleme süresi dolmadı; gerekirse yine de gönderebilirsiniz"
              onClick={() => setConfirmForce(true)}
            >
              Beklemeyi kaldır
            </Button>
          )}
        </div>
      </div>

      {canSend && onIncomingCall && callOpen && (
        <IncomingCallForm
          busy={busy}
          onCancel={() => setCallOpen(false)}
          onSave={async (outcome, note) => {
            if (await onIncomingCall(outcome, note)) setCallOpen(false);
          }}
        />
      )}

      {canSend && firm.decision.canForce && confirmForce && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>
            Son mesaj {firm.decision.label.replace("Gönderildi: ", "")} tarihinde gitti. Bekleme süresini yok sayıp şimdi
            yeniden göndermek istiyor musunuz? (Kural yine bakılır: hafta sonu, cevap, eski bakiye varsa gitmez.)
          </span>
          <span className="flex gap-2">
            <Button variant="outline" className="h-7 px-2 text-xs" disabled={busy} onClick={() => setConfirmForce(false)}>
              Vazgeç
            </Button>
            <Button
              className="h-7 px-2 text-xs"
              disabled={busy || !kapsoReady}
              onClick={() => {
                setConfirmForce(false);
                onSend(true);
              }}
            >
              Evet, gönder
            </Button>
          </span>
        </div>
      )}

      {!firm.mobile && (
        <p className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          Cep numarası yok: mesaj gitmez.
          <button type="button" onClick={onOpenContacts} className="font-medium text-amber-900 underline">
            İletişim sekmesinden numara ekleyin
          </button>
        </p>
      )}

      {firm.decision.weekend && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          Hafta sonu WhatsApp mesajı gitmez; bu firmanın mesajı pazartesi gider.
        </p>
      )}

      {unreachable >= 3 && (
        <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
          <b>{unreachable} kez ulaşılamadı:</b> arka arkaya aranıp ulaşılamadı. Numarayı kontrol edin ya da başka yoldan
          ulaşın.
        </p>
      )}


      {pendingByPhone.map(({ r, count }) => (
        <div
          key={r.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs"
          title="Aşağıdan ya da Kapso'dan cevap yazınca kendiliğinden işlenir; cevap gerekmiyorsa &quot;İşlendi&quot; deyin."
        >
          <div className="flex flex-col">
            <span className="font-medium">
              {count > 1 && <span className="mr-1 rounded bg-rose-600 px-1.5 text-[10px] font-semibold text-white">{count} cevap</span>}
              {r.action
                ? `“${REPLY_ACTION_LABELS[r.action]}” butonuna bastı`
                : r.media
                  ? `${REPLY_MEDIA_LABELS[r.media.type]} gönderdi`
                  : "Cevap yazdı"}
            </span>
            {r.text && !r.action && !r.media?.guessed && !fill && <span className="line-clamp-2">“{r.text}”</span>}
            <span className={cn("text-[11px] text-muted-foreground", fill && "hidden")}>
              {formatDateTime(r.receivedAt)} · {formatPhone(`+${r.phone}`)}
              {r.otherFirm && ` · ${r.otherFirm} mesajına cevap (aynı numara)`}
            </span>
          </div>
          {canSend && (
            <Button variant="outline" className="h-7 px-2.5 text-xs" disabled={busy} onClick={() => onHandle(r.id)}>
              İşlendi
            </Button>
          )}
        </div>
      ))}

      {timeline.length === 0 ? (
        <p className="text-xs text-muted-foreground">Bu firmaya henüz WhatsApp mesajı gönderilmedi.</p>
      ) : (
        <ChatView items={timeline} fill={fill} quotes={firm.quotes ?? {}} onQuote={canQuote ? setQuote : undefined} />
      )}

      {canSend && (
        <ReplyBox
          slim={fill}
          until={firm.replyWindowUntil}
          hasReplies={firm.replies.length > 0}
          disabled={busy || !kapsoReady}
          quote={quote}
          onClearQuote={() => setQuote(null)}
          onReply={onReply}
          onSendFile={onSendFile}
        />
      )}


      {!!firm.sharedWith?.length && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <b>Ortak numara:</b> bu cep numarası {firm.sharedWith.join(", ")} firmalarında da kayıtlı. WhatsApp&apos;taki
          gibi tek sohbet sayılır: bu numaradan gelen cevap hepsini &quot;Cevap verdi&quot; yapar, birinde işlenince
          hepsinde işlenir.
        </p>
      )}
    </section>
  );
}

/**
 * Müşteri WhatsApp'tan aradı: numara telefondaki WhatsApp Business'ta da açık olduğu için arama
 * Kokpit'e gelmez; açan kişi buradan yazar. Sohbette 📞 satırı olur, firma 7 gün mesaj listesine girmez.
 */
type IncomingOutcome = "talked" | "paid_claim" | "missed";

function IncomingCallForm({
  busy,
  onCancel,
  onSave,
}: {
  busy: boolean;
  onCancel: () => void;
  onSave: (outcome: IncomingOutcome, note: string) => void;
}) {
  const [outcome, setOutcome] = useState<IncomingOutcome>("talked");
  const [note, setNote] = useState("");
  const options: { value: IncomingOutcome; label: string }[] = [
    { value: "talked", label: "Konuşuldu" },
    { value: "paid_claim", label: "Ödedim dedi" },
    { value: "missed", label: "Açamadım, geri aranacak" },
  ];
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(outcome, note);
      }}
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <PhoneIncoming className="size-3.5" aria-hidden />
        Müşteri WhatsApp&apos;tan aradı
      </p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Görüşme sonucu">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={outcome === o.value}
            onClick={() => setOutcome(o.value)}
            className={cn(
              "h-7 rounded-full border px-3 font-medium",
              outcome === o.value
                ? "border-emerald-600 bg-emerald-600 text-white"
                : "border-border bg-card text-foreground hover:bg-muted",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <label className="sr-only" htmlFor="incoming-call-note">
        Görüşme notu
      </label>
      <textarea
        id="incoming-call-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        rows={2}
        placeholder={outcome === "missed" ? "Not (isteğe bağlı) Örn. öğleden sonra aradı" : "Ne konuşuldu? (isteğe bağlı) Örn. 15 Ocak'ta ödeyecek"}
        className="w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-xs"
      />
      <p className="text-[11px] text-muted-foreground">
        {outcome === "missed"
          ? "Firma Bugün → Aranacaklar'a geçer (\"Geri aranacak\"); geri arayıp sonucu girene kadar orada kalır, mesaj gitmez."
          : outcome === "paid_claim"
            ? "Firma 7 gün mesaj listesine girmez; bu sürede Excel'de ödemeyi kontrol edin."
            : "Firma 7 gün mesaj listesine girmez; bekleyen WhatsApp cevabı varsa işlenmiş sayılır."}
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="h-7 px-2.5 text-xs" disabled={busy} onClick={onCancel}>
          Vazgeç
        </Button>
        <Button type="submit" className="h-7 px-2.5 text-xs" disabled={busy}>
          Kaydet
        </Button>
      </div>
    </form>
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

const FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt";
const FILE_OK = /\.(pdf|jpe?g|png|docx?|xlsx?|pptx?|txt)$/i;
const IS_IMAGE = /\.(jpe?g|png)$/i;
/** Tek seferde en fazla bu kadar dosya (her biri ayrı WhatsApp mesajı olarak gider) */
const MAX_FILES = 10;

const fileSize = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

/** Alıntıyla yanıt: yanıtlanan mesaj */
export type ChatQuote = { wamid: string; from: "us" | "customer"; text: string };

/** Alıntı kutusu (WhatsApp'taki gibi sol çizgili): balonun içinde ve yazı kutusunun üstünde */
function QuoteBox({ quote, onClick, className }: { quote: ChatQuote; onClick?: () => void; className?: string }) {
  const body = (
    <>
      <span className={cn("block text-[10px] font-semibold", quote.from === "us" ? "text-emerald-700" : "text-violet-700")}>
        {quote.from === "us" ? "Siz" : "Müşteri"}
      </span>
      <span className="line-clamp-2 whitespace-pre-wrap text-[11px] text-slate-600">{quote.text || "mesaj"}</span>
    </>
  );
  const cls = cn(
    "block w-full rounded-md border-l-4 bg-black/5 px-2 py-1 text-left",
    quote.from === "us" ? "border-emerald-500" : "border-violet-500",
    className,
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "hover:bg-black/10")} title="Alıntılanan mesaja git">
      {body}
    </button>
  ) : (
    <span className={cls}>{body}</span>
  );
}

/** Seçilen dosyanın küçük önizlemesi (görselse resim, değilse dosya simgesi) */
function FileThumb({ file }: { file: File }) {
  const url = useMemo(() => (IS_IMAGE.test(file.name) ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="size-10 shrink-0 rounded object-cover" />
  ) : (
    <span className="flex size-10 shrink-0 items-center justify-center rounded bg-red-50 text-red-700">
      <FileText className="size-5" aria-hidden />
    </span>
  );
}

/**
 * WhatsApp gibi yazma çubuğu: solda ataç, ortada büyüyen yazı kutusu, sağda gönder.
 * Enter gönderir (Shift+Enter alt satır). Dosya: ataç (birden çok seçilebilir), sürükle-bırak
 * ya da Ctrl+V ile ekran görüntüsü. Her dosya ayrı mesaj olarak sırayla gider; yazılan metin
 * ilk dosyanın açıklaması olur. Alıntı seçildiyse ilk mesaj o mesaja yanıt olarak gider.
 */
function ReplyBox({
  slim = false,
  until,
  hasReplies,
  disabled,
  quote,
  onClearQuote,
  onReply,
  onSendFile,
}: {
  until: string | null;
  hasReplies: boolean;
  disabled: boolean;
  quote: ChatQuote | null;
  onClearQuote: () => void;
  onReply: (text: string, replyTo: string | null) => Promise<boolean>;
  onSendFile: (file: File, caption: string, replyTo: string | null) => Promise<boolean>;
  /** Kısa görünüm (gelen kutusu): alttaki ipucu satırı yalnız gönderirken görünür */
  slim?: boolean;
}) {
  const [text, setText] = useState("");
  /** Seçilen dosyalar: sırayla ayrı mesaj olarak gider */
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // Kalan süre dakikada bir güncellenir (pencere açık kalsa da doğru kalsın)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const open = !!until;
  const hours = until ? Math.max(0, Math.floor((Date.parse(until) - now) / 3_600_000)) : 0;
  const canWrite = open && !disabled && !sending;

  // Alıntı seçilince yazı kutusuna geç
  useEffect(() => {
    if (quote) input.current?.focus();
  }, [quote]);

  // Yazı kutusu yazdıkça büyür (en fazla ~6 satır)
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [text]);

  const addFiles = (list: File[]) => {
    setFileError(null);
    if (!list.length) return;
    const errors: string[] = [];
    const ok: File[] = [];
    for (const f of list) {
      if (!FILE_OK.test(f.name)) {
        errors.push(`${f.name}: bu tür gönderilemez (PDF, Word, Excel, PowerPoint, metin, JPG, PNG).`);
      } else if (f.size > (IS_IMAGE.test(f.name) ? 5 : 16) * 1024 * 1024) {
        errors.push(IS_IMAGE.test(f.name) ? `${f.name}: görsel en fazla 5 MB olabilir.` : `${f.name}: dosya en fazla 16 MB olabilir.`);
      } else {
        ok.push(f);
      }
    }
    setFiles((prev) => {
      const merged = [...prev, ...ok.filter((f) => !prev.some((p) => p.name === f.name && p.size === f.size))];
      if (merged.length > MAX_FILES) errors.push(`Tek seferde en fazla ${MAX_FILES} dosya gönderilebilir.`);
      return merged.slice(0, MAX_FILES);
    });
    if (errors.length) setFileError(errors.join(" "));
    input.current?.focus();
  };

  async function send() {
    if (!canWrite || (!files.length && !text.trim())) return;
    setSending(true);
    setFileError(null);
    try {
      if (!files.length) {
        if (await onReply(text, quote?.wamid ?? null)) {
          setText("");
          onClearQuote();
        }
        return;
      }
      // Dosyalar sırayla: açıklama ve alıntı yalnız ilkinde. Biri gönderilemezse kalanlar seçili kalır.
      const queue = [...files];
      setProgress({ done: 0, total: queue.length });
      for (let i = 0; i < queue.length; i++) {
        const ok = await onSendFile(queue[i], i === 0 ? text : "", i === 0 ? (quote?.wamid ?? null) : null);
        if (!ok) {
          setFiles(queue.slice(i));
          if (i > 0) {
            setText("");
            onClearQuote();
          }
          return;
        }
        if (i === 0) {
          setText("");
          onClearQuote();
        }
        setProgress({ done: i + 1, total: queue.length });
      }
      setFiles([]);
    } finally {
      setSending(false);
      setProgress(null);
      input.current?.focus();
    }
  }

  // Kapalıyken: neden yazılamadığı
  if (!open) {
    return (
      <p className="flex items-start gap-1.5 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
        <InfoIcon className="mt-px size-3.5 shrink-0" aria-hidden />
        {hasReplies
          ? "Müşterinin son mesajının üzerinden 24 saat geçti. WhatsApp bu süreden sonra yalnızca onaylı şablona izin veriyor; firma yeniden yazınca buradan cevap ve dosya gönderebilirsiniz."
          : "Firma henüz WhatsApp'tan yazmadı. Müşteri yazdıktan sonraki 24 saat içinde buradan cevap ve dosya gönderebilirsiniz; o zamana kadar yalnızca şablon gider."}
      </p>
    );
  }

  return (
    <div
      className={cn(
        "relative flex flex-col gap-1.5 rounded-xl border bg-[#f0f2f5] p-2 dark:bg-muted/40",
        dragging ? "border-emerald-500 ring-2 ring-emerald-400" : "border-border",
      )}
      onDragOver={(e) => {
        if (!canWrite || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (canWrite) addFiles([...(e.dataTransfer.files ?? [])]);
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-emerald-50/90 text-sm font-medium text-emerald-800">
          Dosyaları buraya bırakın
        </div>
      )}

      <p
        className="px-1 text-[10px] text-muted-foreground"
        title="WhatsApp, müşterinin son mesajından sonraki 24 saat içinde serbest mesaj ve dosyaya izin verir. Gönderince bekleyen cevaplar işlenir."
      >
        Cevap ve dosya gönderebilirsiniz · {hours > 0 ? `${hours} saat` : "1 saatten az"} kaldı
      </p>

      {quote && (
        <div className="flex items-start gap-1.5 rounded-lg bg-background p-1.5">
          <QuoteBox quote={quote} className="min-w-0 flex-1" />
          <button
            type="button"
            onClick={onClearQuote}
            disabled={sending}
            className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Alıntıyı kaldır"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {files.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-lg border border-border bg-background p-1.5">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}-${i}`} className="flex items-center gap-2">
              <FileThumb file={f} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium" title={f.name}>
                  {f.name}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {fileSize(f.size)}
                  {i === 0 && text.trim() ? " · yazdığınız metin bu dosyanın altına gider" : ""}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                disabled={sending}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={`${f.name} dosyasını kaldır`}
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
          {files.length > 1 && (
            <li className="px-1 text-[10px] text-muted-foreground">
              {files.length} dosya, WhatsApp&apos;taki gibi ayrı mesajlar olarak sırayla gider.
            </li>
          )}
        </ul>
      )}
      {fileError && <p className="px-1 text-[11px] font-medium text-red-700">{fileError}</p>}

      <div className="flex items-end gap-1.5">
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={FILE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={!canWrite || files.length >= MAX_FILES}
          onClick={() => fileInput.current?.click()}
          title={`Dosya ekle (birden çok seçebilirsiniz, en fazla ${MAX_FILES}): PDF, Word, Excel, görsel. Sürükleyip bırakabilir ya da ekran görüntüsünü Ctrl+V ile yapıştırabilirsiniz.`}
          aria-label="Dosya ekle"
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
        >
          <Paperclip className="size-5" aria-hidden />
        </button>
        <textarea
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter gönderir, Shift+Enter alt satır; Esc alıntıyı kaldırır
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            } else if (e.key === "Escape" && quote) {
              e.preventDefault();
              onClearQuote();
            }
          }}
          onPaste={(e) => {
            // Ekran görüntüsü yapıştırma (birden çok olabilir)
            const images = [...e.clipboardData.items]
              .filter((i) => i.kind === "file" && /^image\/(png|jpe?g)$/.test(i.type))
              .map((i) => i.getAsFile())
              .filter((f): f is File => !!f);
            if (!images.length) return;
            e.preventDefault();
            const stamp = new Date().toLocaleString("sv-SE").replace(/[^0-9]/g, "").slice(0, 12);
            addFiles(
              images.map(
                (img, i) =>
                  new File([img], `ekran-goruntusu-${stamp}${images.length > 1 ? `-${i + 1}` : ""}.${img.type === "image/png" ? "png" : "jpg"}`, {
                    type: img.type,
                  }),
              ),
            );
          }}
          rows={1}
          maxLength={files.length ? 1024 : 4000}
          disabled={!canWrite}
          placeholder={files.length ? "Açıklama ekleyin (isteğe bağlı)" : quote ? "Yanıtınızı yazın" : "Mesaj yazın"}
          className="max-h-[132px] min-h-9 flex-1 resize-none rounded-2xl border-0 bg-background px-3.5 py-2 text-sm leading-5 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60"
        />
        <button
          type="button"
          disabled={!canWrite || (!files.length && !text.trim())}
          onClick={() => void send()}
          title={files.length > 1 ? `${files.length} dosyayı gönder (Enter)` : files.length ? "Dosyayı gönder (Enter)" : "Gönder (Enter)"}
          aria-label={files.length ? "Dosyaları gönder" : "Gönder"}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-emerald-600/40"
        >
          {sending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <SendHorizontal className="size-4" aria-hidden />}
        </button>
      </div>
      <p className={cn("px-1 text-[10px] text-muted-foreground", slim && !progress && "hidden")}>
        {progress
          ? `Gönderiliyor: ${progress.done} / ${progress.total}`
          : "Enter: gönder · Shift+Enter: alt satır · mesajın yanındaki ↩ ile alıntılayarak yanıtlayın · dosyaları sürükleyip bırakabilir ya da Ctrl+V ile yapıştırabilirsiniz"}
      </p>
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
          <p className="font-semibold">{unchecked ? "Son yüklenen listede yok: mesaj gitmez" : "Son yüklenen listede yoktu"}</p>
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

/** WhatsApp numarası: Kokpit'ten girilen numara Excel'dekinin yerine geçer (sonraki yüklemelerde de) */
/** Firmanın sorumlusu: Tahsilat Takibi ataması ya da firmaya özel kişi */
function AssigneeSection({
  firm,
  collector,
  diaCollector,
  moved,
  collectors,
  rowAssignee,
  canAssign,
  busy,
  onSave,
  onMove,
}: {
  firm: ReceivableFirmDetail;
  /** Geçerli Tahsilat Takibi (taşındıysa yeni değer) */
  collector: string | null;
  diaCollector: string | null;
  moved: boolean;
  collectors: string[];
  rowAssignee: { id: number; name: string; via: "firm" | "collector" } | null;
  canAssign: boolean;
  busy: boolean;
  onSave: (userId: number | null) => Promise<boolean>;
  onMove: (collector: string | null) => Promise<boolean>;
}) {
  const [target, setTarget] = useState("");
  const [users, setUsers] = useState<AssignableUser[] | null>(null);
  useEffect(() => {
    if (!canAssign) return;
    let cancelled = false;
    fetchAssignments()
      .then((d) => !cancelled && setUsers(d.users))
      .catch(() => !cancelled && setUsers([]));
    return () => {
      cancelled = true;
    };
  }, [canAssign]);
  const own = firm.assignee ?? null;
  /** Seçilen ama kaydedilmemiş sorumlu ("" = atanmamış / tahsilat atamasına göre) */
  const [pick, setPick] = useState<string | null>(null);
  const picked = pick ?? String(own?.id ?? "");
  const dirty = picked !== String(own?.id ?? "");
  const viaCollector = !own && rowAssignee?.via === "collector" ? rowAssignee : null;

  return (
    <section className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2 text-xs">
      <h3 className="font-semibold">Tahsilat takibi ve sorumlu</h3>
      <p>
        <span className="text-muted-foreground">Tahsilat takibi: </span>
        <b className="font-medium">{collector ?? "boş"}</b>
        {moved && (
          <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] text-sky-800">
            Kokpit&apos;te taşındı · DİA&apos;da {diaCollector ?? "boş"}
          </span>
        )}
      </p>
      {canAssign && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (target.trim() && (await onMove(target))) setTarget("");
          }}
        >
          <label className="text-muted-foreground" htmlFor="firm-collector">
            Başka tahsilata taşı
          </label>
          <CollectorPicker
            id="firm-collector"
            value={target}
            onChange={setTarget}
            collectors={collectors.filter((c) => c !== collector)}
            disabled={busy}
          />
          <Button type="submit" variant="outline" className="h-8 px-2 text-xs" disabled={busy || !target.trim()}>
            Taşı
          </Button>
          {moved && (
            <Button type="button" variant="outline" className="h-8 px-2 text-xs" disabled={busy} onClick={() => void onMove(null)}>
              DİA&apos;daki değere dön
            </Button>
          )}
        </form>
      )}
      <p className="text-muted-foreground">
        {own
          ? `Bu firmaya özel: ${own.name}`
          : viaCollector
            ? `${viaCollector.name} · Tahsilat takibi “${collector}” ataması`
            : collector
              ? `“${collector}” henüz kimseye atanmadı`
              : "Tahsilat takibi boş; firmaya bir kişi atayın"}
      </p>
      {canAssign && (
        <label className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground" title="Tahsilat takibini değiştirmeden yalnız bu firmayı bir kişiye verir. Taşımada gerekmez.">
            Firmaya özel sorumlu <span className="text-[10px]">(gerekirse)</span>
          </span>
          <select
            value={picked}
            disabled={busy || users === null}
            onChange={(e) => setPick(e.target.value)}
            className={cn(
              "h-8 min-w-48 rounded-md border bg-background px-2 text-xs",
              dirty ? "border-sky-400 ring-1 ring-sky-400" : "border-input",
            )}
          >
            <option value="">{collector ? "Tahsilat takibi atamasına göre" : "Atanmamış"}</option>
            {(users ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          {dirty && (
            <>
              <Button
                className="h-8 px-3 text-xs"
                disabled={busy}
                onClick={async () => {
                  if (await onSave(picked ? Number(picked) : null)) setPick(null);
                }}
              >
                Kaydet
              </Button>
              <Button variant="outline" className="h-8 px-3 text-xs" disabled={busy} onClick={() => setPick(null)}>
                Vazgeç
              </Button>
            </>
          )}
        </label>
      )}
    </section>
  );
}

/* ---------- Bakiye geçmişi: her yüklemede bakiye ve ne kadar değiştiği ---------- */

/**
 * Yüklemeler arası bakiye düşüşü = gelen ödeme, artış = yeni borç (fatura).
 * Üstte özet: toplam gelen ödeme, son ödeme tarihi.
 */
function BalanceHistory({ history }: { history: FirmHistoryItem[] }) {
  const rows = history.map((h, i) => {
    const older = history[i + 1];
    const diff = older ? Math.round((h.balance - older.balance) * 100) / 100 : null;
    return { ...h, diff };
  });
  const payments = rows.filter((r) => r.diff !== null && r.diff < -0.5);
  const paidTotal = Math.round(payments.reduce((t, r) => t - (r.diff ?? 0), 0) * 100) / 100;
  const lastPaid = payments[0];
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold">Bakiye geçmişi</h3>
      {rows.length ? (
        <>
          <p className="rounded-lg border border-border bg-muted/30 px-3 py-1.5 text-[11px]">
            {payments.length ? (
              <>
                Yüklemeler arasında gelen ödeme:{" "}
                <b className="text-emerald-700 dark:text-emerald-400">{formatMoney(paidTotal)}</b>
                {" · "}son ödeme {formatDay(lastPaid.importedAt)} yüklemesinde ({formatMoney(-(lastPaid.diff ?? 0))})
              </>
            ) : rows.length > 1 ? (
              "Yüklemeler arasında ödeme görülmedi (bakiye düşmedi)."
            ) : (
              "İlk yükleme: ödeme, sonraki yüklemelerde bakiye düşünce görünür."
            )}
          </p>
          <table className="w-full text-[11px]">
            <thead className="text-[10px] text-muted-foreground">
              <tr className="[&>th]:pb-1 [&>th]:font-normal">
                <th className="text-left">Yükleme</th>
                <th className="text-right">Bakiye</th>
                <th className="text-right">Değişim</th>
              </tr>
            </thead>
            <tbody className="[&>tr]:border-t [&_td]:py-1">
              {rows.map((h) => (
                <tr key={h.importId}>
                  <td>
                    <span className="text-muted-foreground">{formatDateTime(h.importedAt)}</span>
                    {h.units.filter((u) => Math.abs(u.balance) > 0.005).length > 1 && (
                      <span className="block text-[10px] text-muted-foreground">
                        {h.units
                          .filter((u) => Math.abs(u.balance) > 0.005)
                          .map((u) => `${u.unit ?? "–"} ${formatMoney(u.balance)}`)
                          .join(" · ")}
                      </span>
                    )}
                  </td>
                  <td className="text-right font-medium tabular-nums">{formatMoney(h.balance)}</td>
                  <td className="text-right tabular-nums">
                    {h.diff === null ? (
                      <span className="text-muted-foreground">ilk yükleme</span>
                    ) : h.diff < -0.5 ? (
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">
                        ↓ {formatMoney(-h.diff)} ödeme geldi
                      </span>
                    ) : h.diff > 0.5 ? (
                      <span className="text-red-700 dark:text-red-400">↑ {formatMoney(h.diff)} yeni borç</span>
                    ) : (
                      <span className="text-muted-foreground">değişmedi</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="text-[11px] text-muted-foreground">Kayıt yok.</p>
      )}
    </section>
  );
}

/* ---------- DİA bilgileri ve açık faturalar (yalnız gösterilir) ---------- */

/** Tahsilat Takibi, Müşteri Durumu… DİA'dan geldiği gibi; kurala bağlı değil */
function DiaInfoRow({ dia }: { dia: { unit: string | null; info: DiaInfo }[] }) {
  const many = dia.length > 1;
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px]">
      {dia.map(({ unit, info }) => {
        const items: [string, string][] = [];
        if (info.collector) items.push(["Tahsilat takibi", info.collector]);
        if (info.customerStatus) items.push(["Müşteri durumu", info.customerStatus]);
        if (info.workStatus) items.push(["Çalışma durumu", info.workStatus]);
        if (info.callStatus) items.push(["Arama durumu", info.callStatus]);
        if (info.yearCollected !== null && info.yearCollected !== undefined) items.push(["Yıl içi tahsil", formatMoney(info.yearCollected)]);
        if (info.nearDue) items.push(["Yakın vadeli", formatMoney(info.nearDue)]);
        if (info.invoiceStatus) items.push(["Fatura durumu", info.invoiceStatus]);
        return (
          <div key={unit ?? ""} className="flex flex-wrap gap-x-3 gap-y-0.5">
            {many && <b>{unit ?? "Grup şirketi yok"}:</b>}
            {items.map(([k, v]) => (
              <span key={k}>
                <span className="text-muted-foreground">{k}:</span> <span className="font-medium">{v}</span>
              </span>
            ))}
          </div>
        );
      })}
      <span className="text-[10px] text-muted-foreground">DİA&apos;daki bilgiler; mesaj kuralını etkilemez.</span>
    </div>
  );
}

/** DİA'daki vadesi geçmiş (ödenmemiş) faturalar, Excel'deki gibi */
function InvoiceList({ invoices, from, balance }: { invoices: FirmInvoice[]; from: string | null; balance: number }) {
  const many = new Set(invoices.map((i) => i.unit ?? "")).size > 1;
  const total = invoices.reduce((t, i) => t + i.left, 0);
  const isCarry = (i: FirmInvoice) => i.type.toLocaleUpperCase("tr-TR") === "AF";
  return (
    <section className="flex flex-col gap-2">
      {from ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Son yüklenen liste özet (fatura satırı yok). Faturalar <b>{formatDate(from.slice(0, 10))}</b> tarihli ayrıntılı
          DİA listesinden.
          {balance < total - 1 && (
            <>
              {" "}
              O listede açık fatura toplamı {formatMoney(total)}, güncel bakiye {formatMoney(balance)}:{" "}
              <b>{formatMoney(total - balance)} ödeme gelmiş</b>. Hangi faturaların kapandığı yeni ayrıntılı listeyle
              belli olur; şimdilik hepsi açık görünüyor.
            </>
          )}
          {balance > total + 1 && (
            <>
              {" "}
              O listede açık fatura toplamı {formatMoney(total)}, güncel bakiye {formatMoney(balance)}:{" "}
              <b>borç {formatMoney(balance - total)} artmış</b>. Bu listeden sonra kesilen faturalar burada görünmez.
            </>
          )}
        </p>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          Son yüklenen DİA Excel&apos;indeki vadesi geçmiş, ödenmemiş faturalar. Tamamı ödenen faturalar DİA listesinde
          olmadığı için burada görünmez.
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 text-[11px] text-muted-foreground">
            <tr>
              {many && <th className="px-2 py-1.5 text-left font-medium">Şirket</th>}
              <th className="px-2 py-1.5 text-left font-medium">Tür</th>
              <th className="px-2 py-1.5 text-left font-medium">Tarih</th>
              <th className="px-2 py-1.5 text-left font-medium">Fatura no</th>
              <th className="px-2 py-1.5 text-right font-medium">Tutar</th>
              <th className="px-2 py-1.5 text-right font-medium">Tahsil edilen</th>
              <th className="px-2 py-1.5 text-right font-medium">Kalan</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((i, n) => (
              <tr key={n} className={cn("border-t border-border", isCarry(i) && "bg-amber-50/60")}>
                {many && <td className="px-2 py-1">{i.unit ?? "—"}</td>}
                <td className="px-2 py-1">{isCarry(i) ? "Devreden (AF)" : i.type || "—"}</td>
                <td className="px-2 py-1 tabular-nums">{i.date ? formatDate(i.date) : "—"}</td>
                <td className="px-2 py-1 font-mono text-[11px]">{i.no ?? "—"}</td>
                <td className="px-2 py-1 text-right tabular-nums">{i.amount !== null ? formatMoney(i.amount) : "—"}</td>
                <td className={cn("px-2 py-1 text-right tabular-nums", i.paid ? "text-emerald-700" : "text-muted-foreground")}>
                  {i.paid !== null ? formatMoney(i.paid) : "—"}
                </td>
                <td className="px-2 py-1 text-right font-medium tabular-nums">{formatMoney(i.left)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border bg-muted/30 font-semibold">
              <td className="px-2 py-1.5" colSpan={many ? 6 : 5}>
                Toplam ({invoices.length} kalem)
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">{formatMoney(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
