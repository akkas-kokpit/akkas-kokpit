"use client";

import { Bell, BellOff, Check, CheckCheck, MessageCircle, PhoneMissed, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { fetchReceivableInbox, type InboxItem } from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { FirmPanel } from "./firm-dialog";
import { setSoundEnabled, soundEnabled, useReceivablesLive } from "./live";
import { normalize, type DisplayRow } from "./rows";

/**
 * WhatsApp sekmesi (WhatsApp Web gibi): solda son 60 günde mesaj giden ya da cevap yazan firmalar
 * (son hareket üstte), sağda seçilen firmanın sohbeti. Yeni mesaj sayfa yenilenmeden düşer.
 * Kimsenin açmadığı cevap yeşil sayıyla, görülüp işlenmeyen gri sayıyla gösterilir.
 * Süzgeçler: cevap verenler (varsayılan), tüm gönderilenler, okudu cevap yok, okumadı, iletilemedi.
 */

type Filter = "replied" | "pending" | "unseen" | "callback" | "sent" | "read" | "unread" | "failed";

const FILTERS: { key: Filter; label: string; title: string; test: (i: InboxItem) => boolean }[] = [
  { key: "replied", label: "Cevap verenler", title: "Son 60 günde WhatsApp'tan yazan firmalar", test: (i) => i.replied },
  { key: "pending", label: "İşlenmemiş", title: "Cevabı henüz \"İşlendi\" yapılmamış sohbetler", test: (i) => i.pending > 0 },
  { key: "unseen", label: "Görülmedi", title: "Bekleyen cevabını kimsenin açmadığı sohbetler", test: (i) => i.unseen },
  {
    key: "callback",
    label: "Geri aranacak",
    title: "WhatsApp'tan aradı, açılamadı: geri arayıp sonucu girin",
    test: (i) => !!i.callback,
  },
  { key: "sent", label: "Tüm gönderilenler", title: "Son 60 günde mesaj gönderilen bütün firmalar", test: (i) => !!i.lastOut },
  {
    key: "read",
    label: "Okudu, cevap yok",
    title: "Son mesajı okudu (mavi tik) ama sonra yazmadı",
    test: (i) => i.lastOut?.status === "READ" && i.noReplyAfterOut,
  },
  {
    key: "unread",
    label: "Okumadı",
    title: "Son mesaj gitti ya da iletildi ama henüz okunmadı",
    test: (i) => (i.lastOut?.status === "SENT" || i.lastOut?.status === "DELIVERED") && i.noReplyAfterOut,
  },
  {
    key: "failed",
    label: "İletilemedi",
    title: "Son mesaj numaraya ulaşmadı (WhatsApp yok, engel, eski sürüm…)",
    test: (i) => i.lastOut?.status === "FAILED",
  },
];

/** Bugün: saat; dün: "Dün"; bu hafta: gün adı; daha eski: gün.ay */
function whenLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  if (diff === 1) return "Dün";
  if (diff < 7) return d.toLocaleDateString("tr-TR", { weekday: "long" });
  return d.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

const initials = (title: string) =>
  title
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toLocaleUpperCase("tr-TR");

export function InboxView({
  rows,
  canManage,
  canSend,
  kapsoReady,
  today,
  viewAll,
  collectors,
  guardRef,
  onChanged,
}: {
  /** Bütün firmalar (birim süzgecinden bağımsız): sağdaki firma paneli için */
  rows: DisplayRow[];
  canManage: boolean;
  canSend: boolean;
  kapsoReady: boolean;
  today: string;
  viewAll: boolean;
  collectors: string[];
  guardRef: React.MutableRefObject<((proceed: () => void) => void) | null>;
  onChanged: () => void;
}) {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("replied");
  const [query, setQuery] = useState("");
  // Veri yüklendikten sonra (yalnız tarayıcıda) çizilir; tercih doğrudan okunur
  const [sound, setSound] = useState(() => (typeof window === "undefined" ? true : soundEnabled()));

  const load = useCallback(() => {
    fetchReceivableInbox()
      .then((list) => {
        setItems(list);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Sohbetler yüklenemedi."));
  }, []);
  useEffect(load, [load]);
  // Canlı: yeni mesaj, görüldü, işlendi ya da giden mesaj olunca liste yenilenir
  useReceivablesLive(canSend, load);

  const rowByRef = useMemo(() => new Map(rows.map((r) => [r.firmRef, r])), [rows]);
  const shown = useMemo(() => {
    const q = normalize(query.trim());
    // Numara: "0532 123", "532123", "90532…" hepsi bulunur (boşluksuz, baştaki 0 / 90 olmadan da)
    const qDigits = query.replace(/\D/g, "").replace(/^(90|0)/, "");
    // Arama yazılınca seçili süzgece bakılmaz: firma / numara bütün listede aranır
    const test = q ? () => true : FILTERS.find((f) => f.key === filter)!.test;
    return (items ?? []).filter((i) => {
      if (!test(i)) return false;
      if (!q) return true;
      if (normalize(i.title).includes(q)) return true;
      return qDigits.length >= 3 && i.phone.replace(/\D/g, "").includes(qDigits);
    });
  }, [items, filter, query]);
  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.key, items?.filter(f.test).length ?? 0])) as Record<Filter, number>,
    [items],
  );
  const selectedRow = selected ? (rowByRef.get(selected) ?? null) : null;
  const selectedItem = selected ? items?.find((i) => i.firmRef === selected) : undefined;

  const open = (firmRef: string) => {
    if (firmRef === selected) return;
    // Kaydedilmemiş not varsa önce sorulur
    if (guardRef.current) guardRef.current(() => setSelected(firmRef));
    else setSelected(firmRef);
  };

  return (
    <div className="grid h-[calc(100dvh-190px)] min-h-[520px] grid-cols-1 lg:h-auto lg:min-h-[340px] lg:flex-1 lg:shrink! lg:grid-rows-[minmax(0,1fr)] overflow-hidden rounded-xl border border-border bg-card md:grid-cols-[minmax(280px,360px)_1fr]">
      {/* Sol: sohbet listesi */}
      <aside className={cn("flex min-h-0 flex-col border-r border-border", selected && "hidden md:flex")}>
        <div className="flex flex-col gap-2 border-b border-border bg-muted/30 p-2.5">
          <div className="flex items-center gap-2">
            <label className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Firma ya da numara ara"
                className="h-8 w-full rounded-lg border border-input bg-background pl-8 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setSound((v) => {
                  setSoundEnabled(!v);
                  return !v;
                });
              }}
              title={sound ? "Yeni mesaj sesi açık (kapatmak için tıklayın)" : "Yeni mesaj sesi kapalı (açmak için tıklayın)"}
              aria-label={sound ? "Sesi kapat" : "Sesi aç"}
              className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-background hover:text-foreground"
            >
              {sound ? <Bell className="size-4" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                title={f.title}
                aria-pressed={filter === f.key && !query.trim()}
                onClick={() => {
                  setFilter(f.key);
                  setQuery("");
                }}
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors",
                  filter === f.key && !query.trim()
                    ? "bg-emerald-100 text-emerald-900"
                    : "bg-background text-muted-foreground hover:text-foreground",
                  f.key === "callback" && counts.callback > 0 && "text-red-700",
                )}
              >
                {f.label}
                {counts[f.key] > 0 && <span className="ml-1 tabular-nums opacity-70">{counts[f.key]}</span>}
              </button>
            ))}
          </div>
        </div>

        {query.trim() && (
          <p className="border-b border-border bg-amber-50/60 px-3 py-1 text-[11px] text-amber-900">
            Bütün listede aranıyor (süzgeç yok sayılır) · {shown.length} sonuç
          </p>
        )}
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {!items && !error && <li className="p-4 text-xs text-muted-foreground">Yükleniyor…</li>}
          {error && <li className="p-4 text-xs text-red-700">{error}</li>}
          {items && shown.length === 0 && (
            <li className="p-4 text-center text-xs text-muted-foreground">
              {items.length === 0 ? "Son 60 günde WhatsApp mesajı giden ya da yazan firma yok." : "Bu süzgece uyan sohbet yok."}
            </li>
          )}
          {shown.map((i) => (
            <li key={i.firmRef}>
              <button
                type="button"
                onClick={() => open(i.firmRef)}
                aria-current={selected === i.firmRef ? "true" : undefined}
                className={cn(
                  "flex w-full items-center gap-2.5 border-b border-border/60 px-3 py-2 text-left hover:bg-muted/50",
                  selected === i.firmRef && "bg-muted",
                )}
              >
                <span
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                    i.unseen ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-700",
                  )}
                  aria-hidden
                >
                  {initials(i.title) || "?"}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-baseline gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-sm", i.unseen ? "font-semibold" : "font-medium")} title={i.title}>
                      {i.title}
                    </span>
                    <span className={cn("shrink-0 text-[11px] tabular-nums", i.unseen ? "font-semibold text-emerald-700" : "text-muted-foreground")}>
                      {whenLabel(i.last.at)}
                    </span>
                  </span>
                  <span className="truncate text-xs font-medium tabular-nums text-foreground/80">
                    {i.phone}
                    {i.windowUntil && <span className="font-normal text-emerald-700"> · cevap yazılabilir</span>}
                    {i.callback && (
                      <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-red-50 px-1 font-semibold text-red-700">
                        <PhoneMissed className="size-3" aria-hidden />
                        Geri aranacak
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="flex min-w-0 flex-1 items-center gap-1 text-xs text-muted-foreground">
                      {i.last.dir === "out" && <OutTick status={i.last.status} />}
                      <span className="truncate">
                        {i.last.text || "—"}
                        {i.last.dir === "out" && i.lastOut?.by && <span className="opacity-80"> · {i.lastOut.by}</span>}
                      </span>
                    </span>
                    {i.pending > 0 && (
                      <span
                        className={cn(
                          "flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                          i.unseen ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-700",
                        )}
                        title={
                          i.unseen
                            ? `${i.pending} işlenmemiş cevap · kimse görmedi`
                            : `${i.pending} işlenmemiş cevap · gördü: ${i.seenBy.map((s) => s.name).join(", ")}`
                        }
                      >
                        {i.pending}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="border-t border-border px-3 py-1.5 text-[10px] text-muted-foreground">
          Son 60 gün · firma adı ya da numarayla arayın · yeni mesajlar kendiliğinden gelir
        </p>
      </aside>

      {/* Sağ: seçilen sohbet */}
      <section className={cn("min-h-0 flex-col", selected ? "flex" : "hidden md:flex")}>
        {selectedRow ? (
          <FirmPanel
            key={selectedRow.firmRef}
            compact
            row={selectedRow}
            canManage={canManage}
            canSend={canSend}
            kapsoReady={kapsoReady}
            today={today}
            viewAll={viewAll}
            collectors={collectors}
            guardRef={guardRef}
            onClose={() => setSelected(null)}
            onChanged={() => {
              onChanged();
              load();
            }}
          />
        ) : selected ? (
          <div className="m-auto max-w-sm p-6 text-center text-sm text-muted-foreground">
            <p className="font-medium text-foreground">{selectedItem?.title}</p>
            <p className="mt-1">
              Bu firma güncel bakiye listesinde yok (borcu kapanmış ya da son Excel&apos;de çıkmamış). Sohbeti Kapso&apos;dan
              görebilirsiniz.
            </p>
            <button type="button" className="mt-3 text-xs font-medium text-primary hover:underline" onClick={() => setSelected(null)}>
              Listeye dön
            </button>
          </div>
        ) : (
          <div className="m-auto flex max-w-xs flex-col items-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <span className="flex size-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <MessageCircle className="size-7" aria-hidden />
            </span>
            <p className="font-medium text-foreground">Bir sohbet seçin</p>
            <p className="text-xs">
              Soldan bir firmaya tıklayınca WhatsApp yazışması burada açılır. Müşteri yazınca liste ve açık sohbet
              kendiliğinden yenilenir.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

function OutTick({ status }: { status: string | null }) {
  if (status === "READ") return <CheckCheck className="size-3.5 shrink-0 text-sky-500" aria-label="Okundu" />;
  if (status === "DELIVERED") return <CheckCheck className="size-3.5 shrink-0" aria-label="İletildi" />;
  if (status === "FAILED") return <span className="shrink-0 text-red-600" aria-label="İletilemedi">!</span>;
  return <Check className="size-3.5 shrink-0" aria-label="Gönderildi" />;
}
