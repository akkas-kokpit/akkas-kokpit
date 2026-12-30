"use client";

import { useMemo, useRef, useState } from "react";
import { Check, Eye, EyeOff, MessageCircle, Smartphone, Phone, PhoneOff, Search, X } from "lucide-react";

import {
  canSendNow,
  daysSince,
  formatMobile,
  formatDateTime,
  formatMoney,
  monthShort,
  recordCallOutcome,
  sendReceivableMessages,
  addFirmContact,
  type PaymentCalendars,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ErrorNote } from "../offers/offer-ui";
import { FreshTag, InvoiceTag } from "./fresh-tag";
import { MissingActions } from "./missing-actions";
import { ReplyTag } from "./reply-tag";
import { normalize, taskKind, type DisplayRow, type TaskKind } from "./rows";
import { JumpButtons, SortTh, sortBy, useSort } from "./table-tools";
import { useReveal } from "./use-reveal";
import { isValidMobile, MobileInput } from "./mobile-input";
import { formatPhone } from "@/lib/phone";

/**
 * Bugünkü iş sırası: tek sıkı tablo, sayfa yok. Gruplar sırayla: cevap verenler,
 * aranacaklar, mesaj gidecekler, cep numarası olmayanlar; en altta bugün yapılanlar.
 * Sonuç satırın üzerindeki düğmelerle girilir (Ödedi · Konuştum · Ulaşılamadı ·
 * Gönder); firma adına tıklayınca firma paneli açılır.
 */

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const ORDER: TaskKind[] = ["replied", "promise", "call", "send", "stale", "nomobile", "notice", "check"];
type Item = { type: "row"; row: DisplayRow; kind: TaskKind | null };
type Group = TaskKind | "done";
/** Bugün tablosunda başlıktan sıralama: firma adı, borç, en eski ödenmemiş fatura */
type TodaySort = "title" | "balance" | "months";

const GROUP_LABELS: Record<Group, string> = {
  replied: "Cevap verdi",
  check: "Yeni listede yok",
  promise: "Hatırlatma günü",
  call: "Aranacak",
  send: "Mesaj gidecek",
  stale: "Excel bekleniyor",
  nomobile: "Numarası yok",
  notice: "Bakiye uyarısı",
  done: "Bugün yapılanlar",
};
const GROUP_HINTS: Record<Group, string> = {
  replied: "WhatsApp'tan cevap yazan firmalar: cevabı okuyup sonucu girin.",
  check: "Son yüklenen listede olmayan firmalar: silinmez, bakiyesi sıfırlanmaz, mesaj gitmez. İsterseniz borç sürüyorsa \"Borç devam ediyor\" (mesaj listesine döner), ödendiyse \"Ödedi\" diyebilirsiniz; zorunlu değil.",
  call: "Aranması gereken firmalar: arayıp sonucu girin.",
  promise: "Müşterinin istediği hatırlatma günü gelen firmalar. Önce o günün Excel'ini yükleyin: ödeyenlerin hatırlatması kendiliğinden kapanır, kalanlara mesaj gider.",
  send: "Kurala uyan, WhatsApp mesajı gidecek firmalar.",
  stale: "Kurala uyuyor ama bakiyesi eski Excel'den: güncel Excel'i yükleyince mesaj gidebilir (Kural'daki gün sınırı).",
  nomobile: "Mesaj gidecekti ama cep numarası yok ya da mesaj iletilemedi: \"Numara\" ile doğru cep numarasını girin (sonraki Excel'lerde de kullanılır) ya da arayın.",
  notice:
    "\"Mesaj gönderme\" ayarlı firmalar: WhatsApp gitmez, ama borcu kurala uyuyor. Gerekirse arayın; \"Gördüm\" deyince tekrar gönderim süresi (Kural: tekrar mesaj süresi) kadar listeye gelmez.",
  done: "Bugün sonucu girilen firmalar.",
};
const TONES: Record<Group, string> = {
  replied: "bg-rose-600",
  check: "bg-amber-500",
  call: "bg-violet-600",
  promise: "bg-sky-600",
  send: "bg-emerald-600",
  stale: "bg-amber-500",
  nomobile: "bg-slate-500",
  notice: "bg-orange-500",
  done: "bg-slate-400",
};

export function TodayView({
  rows,
  calendars,
  today,
  units,
  kapsoReady,
  canSend,
  onOpen,
  onChanged,
  onSendAll,
}: {
  /** Firma başına tek satır (seçili grup şirketleri) */
  rows: DisplayRow[];
  calendars: PaymentCalendars | null;
  today: string;
  /** Şirket sayfası: gönderim ve işlemler yalnız bu grup şirketleri için; boşsa hepsi */
  units: string[] | null;
  kapsoReady: boolean;
  canSend: boolean;
  canManage: boolean;
  onOpen: (row: DisplayRow) => void;
  onChanged: () => Promise<void>;
  /** Bu sekmedeki gönderilebilir firmalara toplu gönderim */
  onSendAll: (kind: "send" | "promise") => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Son işlemin sonucu: firma nereye geçti */
  const [notice, setNotice] = useState<string | null>(null);
  /** Cep numarası girilen satır */
  const [phoneFor, setPhoneFor] = useState<string | null>(null);
  const [phoneValue, setPhoneValue] = useState("");
  const [query, setQuery] = useState("");
  /** Seçili grup; boşsa ilk dolu grup */
  const [picked, setPicked] = useState<Group | null>(null);
  const months = calendars?.months ?? [];
  const last6 = months.slice(-6);

  const { lists, counts, done } = useMemo(() => {
    const q = normalize(query);
    const debtors = rows.filter(
      (r) => r.balance > 0 && (!q || normalize([r.title, r.customerName, r.code].filter(Boolean).join(" ")).includes(q)),
    );
    const lists = {} as Record<Group, Item[]>;
    const counts = {} as Record<Group, number>;
    for (const kind of ORDER) {
      lists[kind] = debtors
        .filter((r) => taskKind(r.decision.status) === kind)
        .sort((a, b) => {
          // Cevaplar: kimsenin görmediği üstte, gören olanlar alta; kendi içinde en uzun bekleyen önce
          if (kind === "replied") {
            const sa = a.firm.reply?.seenBy?.length ? 1 : 0;
            const sb = b.firm.reply?.seenBy?.length ? 1 : 0;
            return sa - sb || (a.firm.reply?.at ?? "").localeCompare(b.firm.reply?.at ?? "");
          }
          const ra = a.decision.status === "remind_today" ? 0 : 1;
          const rb = b.decision.status === "remind_today" ? 0 : 1;
          return ra - rb || b.balance - a.balance;
        })
        .map((row) => ({ type: "row" as const, row, kind }));
      counts[kind] = lists[kind].length;
    }
    const done = debtors.filter((r) => r.firm.actedToday && !taskKind(r.decision.status));
    lists.done = done.map((row) => ({ type: "row" as const, row, kind: null }));
    counts.done = done.length;
    return { lists, counts, done };
  }, [rows, query]);

  const groups: Group[] = [...ORDER, "done"];
  // Seçilen grup boşaldıysa (hepsi işlendi) sıradaki dolu gruba geç
  const group: Group =
    picked && counts[picked] > 0 ? picked : (groups.find((g) => counts[g] > 0) ?? picked ?? "replied");
  const { sort, toggle: toggleSort } = useSort<TodaySort>({ balance: "desc", months: "asc", title: "asc" });
  const items = sortBy(lists[group] ?? [], sort, (it, key) =>
    key === "title" ? it.row.title : key === "balance" ? it.row.balance : (it.row.oldestUnpaid ?? null),
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // Hatırlatma gününde yalnız Excel'i güncel olanlar; hafta sonu hiçbiri (pazartesi gider)
  const sendable = group === "promise" || group === "send" ? items.filter((it) => canSendNow(it.row.decision)).length : 0;

  const { count, more, sentinel, showAll } = useReveal(items.length, `${query}|${group}|${sort?.key ?? ""}${sort?.dir ?? ""}`);
  const personal = (counts.replied ?? 0) + (counts.call ?? 0);
  const total = personal + done.length;

  async function act(ref: string, action: () => Promise<unknown>) {
    setBusy(ref);
    setError(null);
    try {
      await action();
      setPhoneFor(null);
      await onChanged();
    } catch (err) {
      setError(errorText(err, "Kaydedilemedi."));
    } finally {
      setBusy(null);
    }
  }

  async function sendOne(ref: string) {
    const result = await sendReceivableMessages([ref], units);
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
    <section className="@container flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card lg:min-h-[260px] lg:shrink!">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 border-b border-border px-3 py-1.5">
        <nav className="contents" aria-label="Bugünün işleri">
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              aria-current={group === g ? "page" : undefined}
              onClick={() => setPicked(g)}
              disabled={counts[g] === 0}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors disabled:opacity-40",
                group === g ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/60",
              )}
            >
              {g !== "done" && <span className={cn("size-2 rounded-full", TONES[g])} aria-hidden />}
              {GROUP_LABELS[g]}
              <span className="tabular-nums opacity-80">{counts[g].toLocaleString("tr-TR")}</span>
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <div className="h-1.5 w-16 rounded-full bg-secondary">
            <div className="h-1.5 rounded-full bg-ring" style={{ width: `${total ? Math.round((done.length / total) * 100) : 0}%` }} />
          </div>
          Cevap ve aramalar {done.length}/{total}
        </div>
        <span className="flex items-center gap-2 text-[11px] text-muted-foreground @5xl:hidden [&_svg]:size-3.5" aria-hidden>
          <Check /> Ödedi <Phone /> Konuştum <PhoneOff /> Ulaşılamadı
        </span>
        <label className="ml-auto flex h-7 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-48">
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
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
        <span>{summary.length || counts.done ? GROUP_HINTS[group] : "Bugünün işleri bitti."}</span>
        {items.length > 15 && <JumpButtons scrollRef={scrollRef} beforeBottom={showAll} />}
        {(group === "send" || group === "promise") && sendable > 0 && canSend && kapsoReady && (
          <button
            type="button"
            onClick={() => onSendAll(group)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            <MessageCircle className="size-3.5" aria-hidden />
            Hepsine WhatsApp gönder ({sendable.toLocaleString("tr-TR")})
          </button>
        )}
      </div>
      {notice && (
        <div className="flex items-start gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">
            Tamam
          </button>
        </div>
      )}
      {error && (
        <div className="px-3 pt-2">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[820px] table-fixed text-sm">
          <colgroup>
            <col className="w-[28%]" />
            <col className="w-[150px]" />
            <col className="w-[92px]" />
            <col />
            <col className="w-[120px]" />
            <col className="w-[170px] @5xl:w-[330px] md:@5xl:w-[270px]" />
          </colgroup>
          <thead className="sticky top-0 z-20 bg-card text-[11px] text-muted-foreground">
            <tr className="border-b border-border [&>th]:px-2 [&>th]:py-1.5 [&>th]:text-left [&>th]:font-medium">
              <SortTh label="Firma" sortKey="title" sort={sort} onSort={toggleSort} className="pl-3!" />
              <SortTh label="Borç" sortKey="balance" sort={sort} onSort={toggleSort} className="text-right!" right />
              <SortTh
                label="Son 6 ay"
                sortKey="months"
                sort={sort}
                onSort={toggleSort}
                hint="En eski ödenmemiş faturaya göre (en uzun süre ödemeyen önce)"
              />
              <th>Neden</th>
              <th>Telefon</th>
              <th>Sonuç</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-muted-foreground">
                  {query ? "Aramaya uyan firma yok." : "Bu grupta iş yok."}
                </td>
              </tr>
            )}
            {items.slice(0, count).map((it) =>
              (
                <tr key={it.row.firmRef} className={cn("border-b border-border/60 hover:bg-muted/30", !it.kind && "text-muted-foreground")}>
                  <td className="px-2 py-1 pl-3">
                    <button type="button" onClick={() => onOpen(it.row)} className="block w-full text-left">
                      <span className={cn("block truncate font-medium hover:underline", !it.kind && "line-through")} title={it.row.title}>
                        {it.row.title}
                      </span>
                      <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="truncate">{it.row.unit ?? "Grup şirketi belirtilmemiş"}</span>
                        <ReplyTag reply={it.row.firm.lastReply} className="min-w-0" />
                        {it.kind === "replied" && it.row.firm.reply && daysSince(it.row.firm.reply.at, today) >= 1 && (
                          <span
                            className="shrink-0 rounded bg-red-600 px-1 text-[10px] font-semibold text-white"
                            title="Cevap işlenene kadar bu firmaya mesaj gitmez"
                          >
                            {daysSince(it.row.firm.reply.at, today)} gündür bekliyor
                          </span>
                        )}
                        {it.kind === "replied" && it.row.firm.reply && <SeenTag seenBy={it.row.firm.reply.seenBy ?? []} />}
                        {(it.row.firm.contact.unreachable ?? 0) >= 3 && (
                          <span
                            className="shrink-0 rounded bg-orange-100 px-1 text-[10px] font-semibold text-orange-800"
                            title="Arka arkaya aranıp ulaşılamadı: numarayı kontrol edin ya da başka yoldan ulaşın"
                          >
                            {it.row.firm.contact.unreachable} kez ulaşılamadı
                          </span>
                        )}
                        {!!it.row.firm.sharedWith?.length && (
                          <span
                            className="shrink-0 rounded bg-slate-100 px-1 text-[10px] text-slate-700"
                            title={`Bu numara şu firmalarda da kayıtlı: ${it.row.firm.sharedWith.join(", ")}. Cevap hepsinde birlikte işlenir.`}
                          >
                            Ortak numara · {it.row.firm.sharedWith.length + 1} firma
                          </span>
                        )}
                      </span>
                    </button>
                  </td>
                  <td className="px-2 py-1 text-right">
                    <span className="block font-mono tabular-nums">{formatMoney(it.row.balance).replace(/,\d{2}$/, "")}</span>
                    <FreshTag row={it.row} today={today} />
                    <InvoiceTag row={it.row} today={today} />
                  </td>
                  <td className="px-2 py-1">
                    <span className="flex gap-0.5">
                      {last6.map((m, j) => {
                        const s = calendars?.firms[it.row.firmRef]?.s[months.length - 6 + j] ?? "-";
                        return (
                          <span
                            key={m}
                            title={`${monthShort(m)}: ${s === "p" ? "ödedi" : s === "k" ? "kısmen ödedi" : s === "u" ? "ödemedi" : s === "g" ? "listeden çıktı (ödeme bilgisi yok)" : "bilgi yok"}`}
                            className={cn(
                              "size-3 rounded-[3px]",
                              s === "p" ? "bg-emerald-400" : s === "k" ? "bg-amber-400" : s === "u" ? "bg-red-400" : s === "g" ? "bg-sky-400" : "bg-muted",
                            )}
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
                    ) : !canSend && it.kind !== "nomobile" ? (
                      <span className="text-xs text-muted-foreground">Yetki yok</span>
                    ) : phoneFor === it.row.firmRef ? (
                      <form
                        className="flex flex-wrap items-center gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const data = new FormData(e.currentTarget);
                          const name = String(data.get("name") ?? "").trim();
                          const mobile = phoneValue;
                          // Numarası olmayan firma: girilen kişi öncelikli olur, mesaj ona gider
                          if (name && isValidMobile(mobile)) {
                            void act(it.row.firmRef, () =>
                              addFirmContact({ firmRef: it.row.firmRef, name, mobile, isPrimary: true }),
                            );
                          }
                        }}
                      >
                        <label className="sr-only" htmlFor={`n-${it.row.firmRef}`}>
                          İletişim kişisinin adı
                        </label>
                        <input
                          id={`n-${it.row.firmRef}`}
                          name="name"
                          required
                          maxLength={120}
                          placeholder="Ad soyad"
                          autoFocus
                          className="h-7 w-32 rounded-md border border-input bg-background px-1.5 text-xs"
                        />
                        <label className="sr-only" htmlFor={`m-${it.row.firmRef}`}>
                          Cep numarası
                        </label>
                        <MobileInput
                          id={`m-${it.row.firmRef}`}
                          value={phoneValue}
                          onChange={setPhoneValue}
                          compact
                          className="h-7 w-36"
                        />
                        <Act label="Kaydet" primary type="submit" disabled={busy === it.row.firmRef}>
                          <Check />
                        </Act>
                        <Act label="Vazgeç" onClick={() => setPhoneFor(null)}>
                          <X />
                        </Act>
                      </form>
                    ) : it.kind === "check" ? (
                      <MissingActions
                        row={it.row}
                        units={units}
                        disabled={busy !== null}
                        onError={setError}
                        onDone={async (text) => {
                          setError(null);
                          setNotice(text);
                          await onChanged();
                        }}
                      />
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {it.row.decision.status === "remind_wait" && (
                          <span className="self-center text-[11px] font-medium text-amber-800" title={it.row.decision.reason ?? undefined}>
                            Excel bekleniyor
                          </span>
                        )}
                        {it.row.decision.weekend && (
                          <span className="self-center text-[11px] font-medium text-slate-600" title={it.row.decision.reason ?? undefined}>
                            Pazartesi gidecek
                          </span>
                        )}
                        {canSendNow(it.row.decision) && (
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
                        {it.kind === "notice" && (
                          <Act
                            label="Gördüm"
                            title="Uyarıyı gördüm (tekrar gönderim süresi kadar listeye gelmez)"
                            disabled={busy !== null}
                            onClick={() => void act(it.row.firmRef, () => recordCallOutcome(it.row.firmRef, "seen"))}
                          >
                            <Eye />
                          </Act>
                        )}
                        {it.kind === "nomobile" && (
                          <Act
                            label="Numara"
                            title="İletişim kişisi ve cep numarası girin (mesaj bu kişiye gider; sonraki Excel yüklemelerinde de kullanılır)"
                            disabled={busy !== null}
                            onClick={() => {
                              setPhoneValue("");
                              setPhoneFor(it.row.firmRef);
                            }}
                          >
                            <Smartphone />
                          </Act>
                        )}
                        {canSend && (
                        <>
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
                        </>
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

/** Cevabı kim gördü: kimse görmediyse "Görülmedi", gördüyse ilk gören ve saati (diğerleri üzerine gelince) */
function SeenTag({ seenBy }: { seenBy: { name: string; at: string }[] }) {
  if (!seenBy.length) {
    return (
      <span
        className="inline-flex shrink-0 items-center gap-0.5 rounded bg-rose-100 px-1 text-[10px] font-semibold text-rose-800"
        title="Bu cevabı henüz kimse açmadı. Firmayı açıp WhatsApp sohbetine bakınca alta iner."
      >
        <EyeOff className="size-3" aria-hidden />
        Görülmedi
      </span>
    );
  }
  const first = seenBy[0];
  // Bugün görüldüyse yalnız saat, önceki bir gün görüldüyse gün.ay saat
  const full = formatDateTime(first.at);
  const sameDay = new Date(first.at).toDateString() === new Date().toDateString();
  const when = sameDay ? full.slice(-5) : `${full.slice(0, 5)} ${full.slice(-5)}`;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded bg-slate-100 px-1 text-[10px] text-slate-700"
      title={`Görenler:\n${seenBy.map((x) => `${x.name} · ${formatDateTime(x.at)}`).join("\n")}`}
    >
      <Eye className="size-3 shrink-0" aria-hidden />
      <span>
        Görüldü · {first.name.split(" ")[0]} {when}
        {seenBy.length > 1 ? ` +${seenBy.length - 1}` : ""}
      </span>
    </span>
  );
}
