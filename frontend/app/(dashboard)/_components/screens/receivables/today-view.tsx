"use client";

import { useMemo, useState } from "react";
import { CalendarCheck, Check, ExternalLink, MessageCircle, PanelRightOpen, Phone, PhoneOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  addReceivableReminder,
  formatDate,
  formatDateTime,
  formatMobile,
  formatMoney,
  KAPSO_INBOX_URL,
  monthShort,
  OUTBOUND_LABELS,
  paymentLabel,
  recordCallOutcome,
  sendReceivableMessages,
  updateReceivableFirm,
  type CompactCalendar,
  type PaymentCalendars,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ErrorNote } from "../offers/offer-ui";
import { taskKind, TASK_TITLES, type DisplayRow, type TaskKind } from "./rows";

/**
 * Bugünkü iş sırası (taslak A): solda günün işleri (cevap verenler, aranacaklar,
 * mesaj gidecekler), sağda sıradaki firma ve sonucu tek tıkla girilen düğmeler.
 * Sonuç girilen firma sıradan çıkar ("Bugün yapılanlar"), sıradaki gelir.
 */

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const ORDER: TaskKind[] = ["replied", "call", "send", "nomobile"];
/** Kalabalık gruplarda ilk bu kadar firma görünür; gerisi "daha göster" ile */
const LIMIT = 8;

export function TodayView({
  rows,
  calendars,
  today,
  kapsoReady,
  canSend,
  canManage,
  onOpen,
  onChanged,
  onSendAll,
}: {
  /** Firma başına tek satır (bütün grup şirketleri) */
  rows: DisplayRow[];
  calendars: PaymentCalendars | null;
  today: string;
  kapsoReady: boolean;
  canSend: boolean;
  canManage: boolean;
  onOpen: (row: DisplayRow) => void;
  onChanged: () => Promise<void>;
  onSendAll: () => void;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<TaskKind[]>([]);

  const { groups, queue, done } = useMemo(() => {
    const debtors = rows.filter((r) => r.balance > 0);
    const groups = ORDER.map((kind) => {
      const items = debtors
        .filter((r) => taskKind(r.decision.status) === kind)
        .sort((a, b) => {
          const sa = skipped.indexOf(a.firmRef);
          const sb = skipped.indexOf(b.firmRef);
          if (sa !== sb) return sa - sb; // "Sonra" denenler sona
          // Müşterinin istediği gün gelenler, mesajlardan önce
          const ra = a.decision.status === "remind_today" ? 0 : 1;
          const rb = b.decision.status === "remind_today" ? 0 : 1;
          return ra - rb || b.balance - a.balance;
        });
      return { kind, items };
    });
    const queue = groups.flatMap((g) => g.items);
    const done = debtors.filter((r) => r.firm.actedToday && !taskKind(r.decision.status));
    return { groups, queue, done };
  }, [rows, skipped]);

  const current = queue.find((r) => r.firmRef === pick) ?? done.find((r) => r.firmRef === pick) ?? queue[0] ?? null;
  const count = (k: TaskKind) => groups.find((g) => g.kind === k)?.items.length ?? 0;
  // İlerleme: kişiyle uğraşılan işler (cevaplar ve aramalar). Toplu mesaj tek tıkla gider.
  const personal = count("replied") + count("call");
  const total = personal + done.length;
  const summary = [
    count("replied") && `${count("replied")} cevap`,
    count("call") && `${count("call")} arama`,
    count("send") && `${count("send").toLocaleString("tr-TR")} mesaj`,
    count("nomobile") && `${count("nomobile").toLocaleString("tr-TR")} numarasız firma`,
  ].filter(Boolean);

  async function act(action: () => Promise<unknown>, after?: (r: DisplayRow) => void) {
    if (!current) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      after?.(current);
      setPick(null);
      await onChanged();
    } catch (err) {
      setError(errorText(err, "Kaydedilemedi."));
    } finally {
      setBusy(false);
    }
  }

  async function sendOne(ref: string) {
    const result = await sendReceivableMessages([ref]);
    if (result.failed.length) throw new Error(`Gönderilemedi: ${result.failed[0].error}`);
    if (result.skipped.length) throw new Error(`Gönderilmedi: ${result.skipped[0].reason}`);
  }

  function later() {
    if (!current) return;
    setSkipped((s) => [...s.filter((x) => x !== current.firmRef), current.firmRef]);
    setPick(null);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-1">
        <h2
          className="text-lg font-semibold tracking-tight"
          title="Sıra: önce cevap verenler, sonra aranacaklar, sonra mesaj gidecekler; cep numarası olmayanlar en altta. Sonucu girilen firma sıradan çıkar."
        >
          {summary.length ? `Bugün: ${summary.join(" · ")}` : "Bugünün işleri bitti"}
        </h2>
        <div className="flex w-56 flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            Cevap ve aramalar: {done.length} / {total} tamamlandı
          </span>
          <div className="h-2 rounded-full bg-secondary">
            <div
              className="h-2 rounded-full bg-ring transition-all"
              style={{ width: `${total ? Math.round((done.length / total) * 100) : 0}%` }}
            />
          </div>
        </div>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
        {/* Günün işleri */}
        <aside className="flex max-h-[460px] flex-col gap-3 overflow-y-auto rounded-xl border border-border bg-card p-3 lg:w-[320px] lg:shrink-0 xl:[@media(min-height:820px)]:max-h-none">
          {groups.map((g) =>
            g.items.length === 0 ? null : (
              <section key={g.kind} className="flex flex-col gap-1">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                    {TASK_TITLES[g.kind]} · {g.items.length}
                  </h3>
                  {g.kind === "send" && canSend && kapsoReady && (
                    <button type="button" onClick={onSendAll} className="text-[11px] font-medium text-primary hover:underline">
                      Hepsine gönder
                    </button>
                  )}
                </div>
                {(expanded.includes(g.kind) ? g.items : g.items.slice(0, LIMIT)).map((r) => (
                  <QueueItem key={r.firmRef} row={r} active={current?.firmRef === r.firmRef} onClick={() => setPick(r.firmRef)} />
                ))}
                {g.items.length > LIMIT && !expanded.includes(g.kind) && (
                  <button
                    type="button"
                    onClick={() => setExpanded((e) => [...e, g.kind])}
                    className="px-2.5 py-1 text-left text-xs font-medium text-primary hover:underline"
                  >
                    + {(g.items.length - LIMIT).toLocaleString("tr-TR")} firma daha
                  </button>
                )}
              </section>
            ),
          )}
          {done.length > 0 && (
            <section className="flex flex-col gap-1">
              <h3 className="px-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                Bugün yapılanlar · {done.length}
              </h3>
              {done.map((r) => (
                <QueueItem key={r.firmRef} row={r} done active={current?.firmRef === r.firmRef} onClick={() => setPick(r.firmRef)} />
              ))}
            </section>
          )}
          {total === 0 && (
            <p className="px-1 py-6 text-center text-sm text-muted-foreground">
              Bugün yapılacak iş yok. Mesaj kuralına uyan, cevap veren ya da aranacak firma çıkınca burada görünür.
            </p>
          )}
        </aside>

        {/* Sıradaki firma */}
        {current ? (
          <FirmCard
            key={current.firmRef}
            row={current}
            calendar={calendars?.firms[current.firmRef]}
            months={calendars?.months ?? []}
            today={today}
            kind={taskKind(current.decision.status)}
            busy={busy}
            kapsoReady={kapsoReady}
            canSend={canSend}
            canManage={canManage}
            onOpen={() => onOpen(current)}
            onLater={later}
            onSend={() => act(() => sendOne(current.firmRef))}
            onPromise={(date) => act(() => addReceivableReminder({ firmRef: current.firmRef, kind: "PROMISE", date }))}
            onOutcome={(outcome, note) => act(() => recordCallOutcome(current.firmRef, outcome, note))}
            onNoMessage={() => act(() => updateReceivableFirm({ firmRef: current.firmRef, mode: "NO_MESSAGE" }))}
          />
        ) : (
          <section className="flex flex-1 items-center justify-center rounded-xl border border-border bg-card p-8 text-sm text-muted-foreground">
            Seçili iş yok.
          </section>
        )}
      </div>
    </div>
  );
}

function QueueItem({ row, active, done, onClick }: { row: DisplayRow; active: boolean; done?: boolean; onClick: () => void }) {
  const why = done ? row.decision.label : (row.firm.reply?.text ? `“${row.firm.reply.text}”` : row.decision.reason ?? row.decision.label);
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors",
        active ? "border-ring bg-accent" : "border-transparent hover:bg-muted/60",
      )}
    >
      <span className="flex min-w-0 flex-col">
        <span className={cn("truncate text-sm font-medium", done && "text-muted-foreground line-through")}>{row.title}</span>
        <span className="truncate text-[11px] text-muted-foreground">{why}</span>
      </span>
      <span className={cn("shrink-0 font-mono text-xs tabular-nums", done && "text-muted-foreground")}>
        {formatMoney(row.balance).replace(/,\d{2}$/, "")}
      </span>
    </button>
  );
}

function FirmCard({
  row,
  calendar,
  months,
  kind,
  busy,
  kapsoReady,
  canSend,
  canManage,
  onOpen,
  onLater,
  onSend,
  onPromise,
  onOutcome,
  onNoMessage,
  today,
}: {
  row: DisplayRow;
  calendar: CompactCalendar | undefined;
  months: string[];
  kind: TaskKind | null;
  busy: boolean;
  kapsoReady: boolean;
  canSend: boolean;
  canManage: boolean;
  today: string;
  onOpen: () => void;
  onLater: () => void;
  onSend: () => void;
  onPromise: (date: string) => void;
  onOutcome: (outcome: "unreachable" | "paid_claim" | "talked", note?: string | null) => void;
  onNoMessage: () => void;
}) {
  const [form, setForm] = useState<"promise" | "talked" | null>(null);
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const unpaid = paymentLabel(row.payment);
  const c = row.firm.contact;
  const reason = [
    row.firm.reply?.text && `WhatsApp'tan yazdı: “${row.firm.reply.text}”.`,
    calendar && calendar.streak >= 2 ? `${calendar.streak} aydır ödeme yok.` : unpaid && `${unpaid[0].toLocaleUpperCase("tr-TR")}${unpaid.slice(1)}.`,
    c.sent > 0 && (c.replies === 0 ? `${c.sent} mesaj gitti, hiç cevap yok.` : c.unanswered ? `Son ${c.unanswered} mesaja cevap yok.` : null),
    row.decision.reason && `${row.decision.reason}.`,
  ]
    .filter(Boolean)
    .join(" ");
  const tone = kind === "call" || kind === "nomobile" ? "bg-red-50 text-red-900" : kind === "replied" ? "bg-sky-50 text-sky-900" : "bg-secondary text-foreground";
  const head =
    kind === "replied" ? "Cevap verdi · yanıtla" : kind === "call" || kind === "nomobile" ? "Sıradaki · aranacak" : kind === "send" ? "Sıradaki · WhatsApp mesajı" : "Bugün yapıldı";

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className={cn("text-xs font-semibold", kind === "call" || kind === "nomobile" ? "text-red-700" : "text-muted-foreground")}>{head}</span>
          <h2 className="line-clamp-2 text-xl font-semibold leading-tight" title={row.title}>
            {row.title}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {row.parts.map((p, i) => (
              <span key={i} className="rounded-full bg-secondary px-2.5 py-0.5 text-xs">
                {p.unit ?? "Grup şirketi belirtilmemiş"} {row.parts.length > 1 && formatMoney(p.balance).replace(/,\d{2}$/, "")}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-col items-end">
            <span className="text-xs text-muted-foreground">Toplam borç</span>
            <span className="font-mono text-2xl font-semibold tabular-nums">{formatMoney(row.balance).replace(/,\d{2}$/, "")}</span>
          </div>
          <Button variant="outline" className="h-9 px-3 text-sm" onClick={onOpen}>
            <PanelRightOpen aria-hidden />
            Firma detayı
          </Button>
        </div>
      </div>

      {reason && <p className={cn("rounded-lg px-4 py-3 text-sm", tone)}>{reason}</p>}

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold">Son 12 ay ödeme</span>
        {calendar && calendar.known > 0 ? (
          <ol className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
            {months.map((m, i) => {
              const s = calendar.s[i];
              return (
                <li
                  key={m}
                  title={s === "p" ? `${monthShort(m)}: ${formatMoney(calendar.paid[i] ?? 0)}` : undefined}
                  className={cn(
                    "flex flex-col items-center rounded-md py-1.5 text-xs",
                    s === "p" && "bg-emerald-50 text-emerald-800",
                    s === "u" && "bg-red-50 text-red-700",
                    (s === "n" || s === "-") && "bg-muted/60 text-muted-foreground",
                    calendar.est[i] === "1" && "outline-1 outline-current/30 outline-dashed",
                  )}
                >
                  <span className="text-[10px]">{monthShort(m)}</span>
                  <span className="font-semibold">{s === "p" ? "✓" : s === "u" ? "✕" : "·"}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            Ödeme bilgisi henüz yok. Tahsilat listesi yüklenince ya da gelecek ay yeni bakiye yüklenince dolar.
          </p>
        )}
      </div>

      <div className="grid gap-3 text-sm sm:grid-cols-3">
        <Info label="Telefon">
          {row.mobile ? (
            <a href={`tel:+${row.mobile}`} className="font-medium text-primary hover:underline">
              {formatMobile(row.mobile)}
            </a>
          ) : (
            <span className="text-amber-700">{row.phoneRaw ? `Sabit hat: ${row.phoneRaw}` : "Telefon yok"}</span>
          )}
        </Info>
        <Info label="Son WhatsApp mesajı">
          {row.firm.lastMessage
            ? `${formatDateTime(row.firm.lastMessage.sentAt)} · ${OUTBOUND_LABELS[row.firm.lastMessage.status].toLocaleLowerCase("tr-TR")}`
            : "Gönderilmedi"}
        </Info>
        <Info label="Aylık fatura">{row.firm.monthlyAmount ? formatMoney(row.firm.monthlyAmount) : "Girilmemiş"}</Info>
      </div>

      </div>

      {/* Sonuç düğmeleri: kart kaysa da hep görünür */}
      <div className="flex flex-col gap-2 border-t border-border bg-card p-4 sm:px-5">
        {kind === null ? (
          <p className="text-sm text-muted-foreground">
            Bugün yapıldı: <b className="text-foreground">{row.decision.label}</b>
            {row.decision.reason && ` · ${row.decision.reason}`}
          </p>
        ) : !canSend ? (
          <p className="text-sm text-muted-foreground">Sonuç girmek için &quot;WhatsApp gönder&quot; yetkisi gerekiyor.</p>
        ) : form === "promise" ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (date) onPromise(date);
            }}
          >
            <label className="flex flex-col gap-1 text-xs">
              Ödeme sözü tarihi
              <input type="date" required min={today} value={date} onChange={(e) => setDate(e.target.value)} className="h-11 rounded-lg border border-input bg-background px-3 text-sm" />
            </label>
            <Button type="submit" className="h-11 px-5" disabled={busy || !date}>
              Kaydet
            </Button>
            <Button type="button" variant="ghost" className="h-11" onClick={() => setForm(null)}>
              Vazgeç
            </Button>
            <span className="text-xs text-muted-foreground">O güne kadar mesaj gitmez; günü gelince hatırlatılır.</span>
          </form>
        ) : form === "talked" ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onOutcome("talked", note);
            }}
          >
            <label className="flex min-w-60 flex-1 flex-col gap-1 text-xs">
              Ne konuşuldu? (isteğe bağlı)
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="h-11 rounded-lg border border-input bg-background px-3 text-sm" />
            </label>
            <Button type="submit" className="h-11 px-5" disabled={busy}>
              Kaydet
            </Button>
            <Button type="button" variant="ghost" className="h-11" onClick={() => setForm(null)}>
              Vazgeç
            </Button>
          </form>
        ) : (
          <>
            <span className="text-xs text-muted-foreground">
              {kind === "send" ? "Mesajı gönderin ya da başka bir sonuç girin." : "Görüştükten sonra ne oldu?"}
            </span>
            <div className="flex flex-wrap gap-2">
              {kind === "send" && (
                <Button className="h-11 flex-[1.4] px-5 text-sm" disabled={busy || !kapsoReady || !row.mobile} onClick={onSend} title={!kapsoReady ? "Kapso bağlantısı ayarlanmadı" : undefined}>
                  <MessageCircle aria-hidden />
                  WhatsApp gönder
                </Button>
              )}
              <Button variant={kind === "send" ? "outline" : "default"} className="h-11 flex-[1.3] px-5 text-sm" disabled={busy} onClick={() => setForm("promise")}>
                <CalendarCheck aria-hidden />
                Ödeme sözü verdi
              </Button>
              <Button variant="outline" className="h-11 flex-1 px-4 text-sm" disabled={busy} onClick={() => onOutcome("paid_claim")}>
                <Check aria-hidden />
                Ödedim dedi
              </Button>
              {kind !== "send" && (
                <Button variant="outline" className="h-11 flex-1 px-4 text-sm" disabled={busy} onClick={() => setForm("talked")}>
                  <Phone aria-hidden />
                  {kind === "replied" ? "Yanıtladım" : "Konuştum"}
                </Button>
              )}
              {(kind === "call" || kind === "nomobile") && (
                <Button variant="outline" className="h-11 flex-1 px-4 text-sm" disabled={busy} onClick={() => onOutcome("unreachable")}>
                  <PhoneOff aria-hidden />
                  Ulaşılamadı
                </Button>
              )}
              <Button variant="ghost" className="h-11 px-4 text-sm" disabled={busy} onClick={onLater}>
                Sonra
              </Button>
            </div>
          </>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs empty:hidden">
          {kind === "replied" && (
            <a href={KAPSO_INBOX_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
              <ExternalLink className="size-3.5" aria-hidden />
              Kapso&apos;da yanıtla
            </a>
          )}
          {kind === "send" && canManage && (
            <button type="button" onClick={onNoMessage} disabled={busy} className="text-muted-foreground hover:text-foreground hover:underline">
              Bu firmaya mesaj gitmesin (düzenli ödüyor)
            </button>
          )}
          {row.firm.reminder && (
            <span className="text-muted-foreground">Açık hatırlatma: {formatDate(row.firm.reminder.date)}</span>
          )}
        </div>
      </div>
    </section>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span>{children}</span>
    </div>
  );
}
