"use client";

import { useMemo, useState } from "react";
import { CalendarCheck, Check, MessageCircle, Phone, PhoneOff, Search, X } from "lucide-react";

import {
  addReceivableReminder,
  formatMobile,
  formatMoney,
  monthShort,
  recordCallOutcome,
  sendReceivableMessages,
  type PaymentCalendars,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ErrorNote } from "../offers/offer-ui";
import { ReplyTag } from "./reply-tag";
import { normalize, taskKind, TASK_TITLES, type DisplayRow, type TaskKind } from "./rows";
import { useReveal } from "./use-reveal";
import { formatPhone } from "@/lib/phone";

/**
 * Bugünkü iş sırası: tek sıkı tablo, sayfa yok. Gruplar sırayla: cevap verenler,
 * aranacaklar, mesaj gidecekler, cep numarası olmayanlar; en altta bugün yapılanlar.
 * Sonuç satırın üzerindeki düğmelerle girilir (Söz · Ödedi · Konuştum · Ulaşılamadı ·
 * Gönder); firma adına tıklayınca firma paneli açılır.
 */

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const ORDER: TaskKind[] = ["replied", "call", "send", "nomobile"];
type Item = { type: "head"; kind: TaskKind | "done"; count: number } | { type: "row"; row: DisplayRow; kind: TaskKind | null };

export function TodayView({
  rows,
  calendars,
  today,
  kapsoReady,
  canSend,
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
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [promiseFor, setPromiseFor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const months = calendars?.months ?? [];
  const last6 = months.slice(-6);

  const { items, counts, done } = useMemo(() => {
    const q = normalize(query);
    const debtors = rows.filter(
      (r) => r.balance > 0 && (!q || normalize([r.title, r.customerName, r.code].filter(Boolean).join(" ")).includes(q)),
    );
    const counts = {} as Record<TaskKind, number>;
    const items: Item[] = [];
    for (const kind of ORDER) {
      const list = debtors
        .filter((r) => taskKind(r.decision.status) === kind)
        .sort((a, b) => {
          const ra = a.decision.status === "remind_today" ? 0 : 1;
          const rb = b.decision.status === "remind_today" ? 0 : 1;
          return ra - rb || b.balance - a.balance;
        });
      counts[kind] = list.length;
      if (!list.length) continue;
      items.push({ type: "head", kind, count: list.length });
      for (const row of list) items.push({ type: "row", row, kind });
    }
    const done = debtors.filter((r) => r.firm.actedToday && !taskKind(r.decision.status));
    if (done.length) {
      items.push({ type: "head", kind: "done", count: done.length });
      for (const row of done) items.push({ type: "row", row, kind: null });
    }
    return { items, counts, done };
  }, [rows, query]);

  const { count, more, sentinel } = useReveal(items.length, query);
  const personal = (counts.replied ?? 0) + (counts.call ?? 0);
  const total = personal + done.length;

  async function act(ref: string, action: () => Promise<unknown>) {
    setBusy(ref);
    setError(null);
    try {
      await action();
      setPromiseFor(null);
      await onChanged();
    } catch (err) {
      setError(errorText(err, "Kaydedilemedi."));
    } finally {
      setBusy(null);
    }
  }

  async function sendOne(ref: string) {
    const result = await sendReceivableMessages([ref]);
    if (result.failed.length) throw new Error(`Gönderilemedi: ${result.failed[0].error}`);
    if (result.skipped.length) throw new Error(`Gönderilmedi: ${result.skipped[0].reason}`);
  }

  const summary = [
    counts.replied && `${counts.replied} cevap`,
    counts.call && `${counts.call} arama`,
    counts.send && `${counts.send.toLocaleString("tr-TR")} mesaj`,
    counts.nomobile && `${counts.nomobile.toLocaleString("tr-TR")} numarasız`,
  ].filter(Boolean);

  return (
    // @container: dar ekranda sonuç düğmeleri yalnız simge (üzerine gelince adı görünür)
    <section className="@container flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2">
        <h2 className="text-sm font-semibold">{summary.length ? `Bugün: ${summary.join(" · ")}` : "Bugünün işleri bitti"}</h2>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <div className="h-1.5 w-28 rounded-full bg-secondary">
            <div className="h-1.5 rounded-full bg-ring" style={{ width: `${total ? Math.round((done.length / total) * 100) : 0}%` }} />
          </div>
          Cevap ve aramalar {done.length}/{total}
        </div>
        <span className="flex items-center gap-2 text-[11px] text-muted-foreground @5xl:hidden [&_svg]:size-3.5" aria-hidden>
          <CalendarCheck /> Söz <Check /> Ödedi <Phone /> Konuştum <PhoneOff /> Ulaşılamadı
        </span>
        <label className="ml-auto flex h-8 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-56">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <span className="sr-only">Firma ara</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Firma ara"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
      </div>
      {error && (
        <div className="px-3 pt-2">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[820px] table-fixed text-sm">
          <colgroup>
            <col className="w-[30%]" />
            <col className="w-[96px]" />
            <col className="w-[92px]" />
            <col />
            <col className="w-[120px]" />
            <col className="w-[170px] @5xl:w-[330px]" />
          </colgroup>
          <thead className="sticky top-0 z-20 bg-card text-[11px] text-muted-foreground">
            <tr className="border-b border-border [&>th]:px-2 [&>th]:py-1.5 [&>th]:text-left [&>th]:font-medium">
              <th className="pl-3!">Firma</th>
              <th className="text-right!">Borç</th>
              <th>Son 6 ay</th>
              <th>Neden</th>
              <th>Telefon</th>
              <th>Sonuç</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-muted-foreground">
                  {query ? "Aramaya uyan iş yok." : "Bugün yapılacak iş yok."}
                </td>
              </tr>
            )}
            {items.slice(0, count).map((it) =>
              it.type === "head" ? (
                <tr key={`h-${it.kind}`} className="bg-muted/70">
                  <td colSpan={6} className="px-3 py-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                    {it.kind === "done" ? "Bugün yapılanlar" : TASK_TITLES[it.kind]} · {it.count.toLocaleString("tr-TR")}
                    {it.kind === "send" && canSend && kapsoReady && (
                      <button type="button" onClick={onSendAll} className="ml-3 normal-case text-primary hover:underline">
                        Hepsine gönder
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                <tr key={it.row.firmRef} className={cn("border-b border-border/60 hover:bg-muted/30", !it.kind && "text-muted-foreground")}>
                  <td className="px-2 py-1 pl-3">
                    <button type="button" onClick={() => onOpen(it.row)} className="block w-full text-left">
                      <span className={cn("block truncate font-medium hover:underline", !it.kind && "line-through")} title={it.row.title}>
                        {it.row.title}
                      </span>
                      <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="truncate">{it.row.unit ?? "Grup şirketi belirtilmemiş"}</span>
                        <ReplyTag reply={it.row.firm.lastReply} className="min-w-0" />
                      </span>
                    </button>
                  </td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{formatMoney(it.row.balance).replace(/,\d{2}$/, "")}</td>
                  <td className="px-2 py-1">
                    <span className="flex gap-0.5">
                      {last6.map((m, j) => {
                        const s = calendars?.firms[it.row.firmRef]?.s[months.length - 6 + j] ?? "-";
                        return (
                          <span
                            key={m}
                            title={`${monthShort(m)}: ${s === "p" ? "ödedi" : s === "u" ? "ödemedi" : "bilgi yok"}`}
                            className={cn("size-3 rounded-[3px]", s === "p" ? "bg-emerald-400" : s === "u" ? "bg-red-400" : "bg-muted")}
                          />
                        );
                      })}
                    </span>
                  </td>
                  <td className="truncate px-2 py-1 text-xs" title={reasonOf(it.row)}>
                    {reasonOf(it.row)}
                  </td>
                  <td className="truncate px-2 py-1 text-xs">
                    {it.row.mobile ? (
                      <a href={`tel:+${it.row.mobile}`} className="text-primary hover:underline">
                        {formatMobile(it.row.mobile)}
                      </a>
                    ) : it.row.phoneRaw ? (
                      <span title="Sabit hat">{formatPhone(it.row.phoneRaw)}</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-2 py-1">
                    {!it.kind ? (
                      <span className="text-xs">{it.row.decision.label}</span>
                    ) : !canSend ? (
                      <span className="text-xs text-muted-foreground">Yetki yok</span>
                    ) : promiseFor === it.row.firmRef ? (
                      <form
                        className="flex items-center gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const date = new FormData(e.currentTarget).get("date") as string;
                          if (date) void act(it.row.firmRef, () => addReceivableReminder({ firmRef: it.row.firmRef, kind: "PROMISE", date }));
                        }}
                      >
                        <label className="sr-only" htmlFor={`d-${it.row.firmRef}`}>
                          Ödeme sözü tarihi
                        </label>
                        <input
                          id={`d-${it.row.firmRef}`}
                          name="date"
                          type="date"
                          required
                          min={today}
                          autoFocus
                          className="h-7 rounded-md border border-input bg-background px-1.5 text-xs"
                        />
                        <Act label="Kaydet" primary type="submit" disabled={busy === it.row.firmRef}>
                          <Check />
                        </Act>
                        <Act label="Vazgeç" onClick={() => setPromiseFor(null)}>
                          <X />
                        </Act>
                      </form>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {it.kind === "send" && (
                          <Act
                            label="Gönder"
                            primary
                            disabled={busy !== null || !kapsoReady || !it.row.mobile}
                            title={!kapsoReady ? "WhatsApp kapalı" : "WhatsApp mesajı gönder"}
                            onClick={() => void act(it.row.firmRef, () => sendOne(it.row.firmRef))}
                          >
                            <MessageCircle />
                          </Act>
                        )}
                        <Act label="Söz" title="Ödeme sözü verdi (tarih)" disabled={busy !== null} onClick={() => setPromiseFor(it.row.firmRef)}>
                          <CalendarCheck />
                        </Act>
                        <Act
                          label="Ödedi"
                          title="Ödediğini söyledi (7 gün sıraya girmez)"
                          disabled={busy !== null}
                          onClick={() => void act(it.row.firmRef, () => recordCallOutcome(it.row.firmRef, "paid_claim"))}
                        >
                          <Check />
                        </Act>
                        {it.kind !== "send" && (
                          <Act
                            label={it.kind === "replied" ? "Yanıtladım" : "Konuştum"}
                            title="Konuşuldu (7 gün sıraya girmez)"
                            disabled={busy !== null}
                            onClick={() => void act(it.row.firmRef, () => recordCallOutcome(it.row.firmRef, "talked"))}
                          >
                            <Phone />
                          </Act>
                        )}
                        {(it.kind === "call" || it.kind === "nomobile") && (
                          <Act
                            label="Ulaşılamadı"
                            title="Ulaşılamadı (yarın tekrar sıraya girer)"
                            disabled={busy !== null}
                            onClick={() => void act(it.row.firmRef, () => recordCallOutcome(it.row.firmRef, "unreachable"))}
                          >
                            <PhoneOff />
                          </Act>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ),
            )}
            {more && (
              <tr ref={sentinel as React.RefObject<HTMLTableRowElement>}>
                <td colSpan={6} className="py-3 text-center text-xs text-muted-foreground">
                  Yükleniyor…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function reasonOf(r: DisplayRow) {
  if (r.firm.reply?.text) return `“${r.firm.reply.text}”`;
  return r.decision.reason ?? r.decision.label;
}

function Act({
  label,
  title,
  primary,
  disabled,
  onClick,
  type = "button",
  children,
}: {
  label: string;
  title?: string;
  primary?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  type?: "button" | "submit";
  children: React.ReactNode;
}) {
  return (
    <button
      type={type}
      title={title ?? label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-md border px-1.5 @5xl:px-2 text-xs font-medium transition-colors disabled:opacity-40 [&_svg]:size-3.5",
        primary ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90" : "border-border bg-card hover:bg-muted",
      )}
    >
      {children}
      <span className="hidden @5xl:inline">{label}</span>
    </button>
  );
}
