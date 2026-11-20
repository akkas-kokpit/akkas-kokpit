"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  FileCheck2,
  FileSignature,
  FileText,
  ListChecks,
  Plus,
  Search,
  Send,
  Settings2,
  type LucideIcon,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { EmptyRow, Pagination, paginate, Th } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import {
  fetchOffers,
  formatDay,
  formatPrice,
  OFFERS_CHANGED_EVENT,
  priceUnitHint,
  type OfferListItem,
  type OfferStatus,
} from "@/lib/offers";
import { cn } from "@/lib/utils";

import { OfferFormPanel } from "./offers/offer-form-panel";
import { OfferStatusBadge } from "./offers/offer-ui";

const PAGE_SIZE = 20;

type StatusFilter = "all" | OfferStatus;

const CARD_TONES = {
  slate: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
  amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  sky: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
} as const;

/**
 * Teklifler listesi. Kişi kendi tekliflerini görür; "Tüm teklifleri görüntüle"
 * izni olan herkesinkini görür. Durum kendiliğinden belirlenir:
 * Hazırlandı → (e-posta / WhatsApp) Gönderildi → (sözleşme) Sözleşme yapıldı.
 */
export function OffersScreen() {
  const user = useSessionUser();
  const router = useRouter();

  const [offers, setOffers] = useState<OfferListItem[] | null>(null);
  const [canViewAll, setCanViewAll] = useState(false);
  const [canManageAreas, setCanManageAreas] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [area, setArea] = useState("all");
  const [onlyMine, setOnlyMine] = useState(false);
  const [page, setPage] = useState(1);
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchOffers();
      setOffers(data.offers);
      setCanViewAll(data.canViewAll);
      setCanManageAreas(data.canManageAreas);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Teklifler yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(OFFERS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(OFFERS_CHANGED_EVENT, reload);
  }, [load]);

  const all = useMemo(() => offers ?? [], [offers]);
  const areaNames = useMemo(() => [...new Set(all.map((item) => item.areaName))].sort(), [all]);

  /** Kartların sayıları: durum dışındaki süzgeçlere göre */
  const base = useMemo(
    () =>
      all.filter(
        (item) =>
          (area === "all" || item.areaName === area) &&
          (!onlyMine || item.createdBy.id === user.id),
      ),
    [all, area, onlyMine, user.id],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return base.filter((item) => {
      if (status !== "all" && item.status !== status) return false;
      if (!q) return true;
      return [item.number, item.customerName, item.typeName, item.createdBy.name]
        .join(" ")
        .toLocaleLowerCase("tr-TR")
        .includes(q);
    });
  }, [base, status, query]);

  const { pageRows, pageCount, currentPage, pageStart } = paginate(visible, page, PAGE_SIZE);

  const cards: { key: StatusFilter; icon: LucideIcon; tone: keyof typeof CARD_TONES; label: string; hint: string }[] = [
    { key: "all", icon: ListChecks, tone: "slate", label: "Tüm teklifler", hint: canViewAll ? "Herkesin teklifleri" : "Hazırladığınız teklifler" },
    { key: "PREPARED", icon: FileText, tone: "amber", label: "Hazırlandı", hint: "Henüz gönderilmedi" },
    { key: "SENT", icon: Send, tone: "sky", label: "Gönderildi", hint: "E-posta ya da WhatsApp ile" },
    { key: "CONTRACTED", icon: FileCheck2, tone: "emerald", label: "Sözleşme yapıldı", hint: "Sözleşmesi oluşturulanlar" },
  ];

  const countOf = (key: StatusFilter) =>
    key === "all" ? base.length : base.filter((item) => item.status === key).length;

  const showOwner = canViewAll && !onlyMine;
  const columnCount = 6 + Number(showOwner);

  return (
    <div className="flex flex-col gap-6">
      {showNew && (
        <OfferFormPanel
          onClose={() => setShowNew(false)}
          onSaved={(offer) => {
            setShowNew(false);
            router.push(`/teklifler/${offer.id}`);
          }}
        />
      )}

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Teklifler</h1>
          <p className="text-sm text-muted-foreground">
            Firmalara hazırlanan teklifler ve sözleşmeler.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageAreas && (
            <Link
              href="/teklifler/alanlar"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-sm font-medium hover:bg-muted"
            >
              <Settings2 className="size-4" aria-hidden />
              Teklif alanları
            </Link>
          )}
          <Button className="h-10 px-4 font-semibold" onClick={() => setShowNew(true)}>
            <Plus aria-hidden />
            Yeni teklif
          </Button>
        </div>
      </header>

      {error && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      <section aria-label="Özet" className="grid gap-2 sm:grid-cols-2 sm:gap-3 xl:grid-cols-4">
        {cards.map((card) => {
          const active = status === card.key;
          return (
            <button
              key={card.key}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setStatus(active && card.key !== "all" ? "all" : card.key);
                setPage(1);
              }}
              className={cn(
                "flex items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 text-left transition sm:items-start sm:p-4 hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                active ? "border-teal-500 ring-1 ring-teal-500/40" : "border-border",
              )}
            >
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl sm:size-10", CARD_TONES[card.tone])}>
                <card.icon className="size-5" aria-hidden />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
                <span className="hidden truncate text-xl font-semibold tabular-nums sm:block">
                  {offers ? countOf(card.key) : "…"}
                </span>
                <span className="truncate text-xs text-muted-foreground">{card.hint}</span>
              </span>
              <span className="text-xl font-semibold tabular-nums sm:hidden">{offers ? countOf(card.key) : "…"}</span>
            </button>
          );
        })}
      </section>

      <section className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 sm:px-5">
          <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-64">
            <Search className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">Firma ara</span>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Firma ara…"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
          {areaNames.length > 1 && (
            <select
              aria-label="Alan"
              value={area}
              onChange={(event) => {
                setArea(event.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">Tüm alanlar</option>
              {areaNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {canViewAll && (
            <select
              aria-label="Hazırlayan"
              value={onlyMine ? "mine" : "all"}
              onChange={(event) => {
                setOnlyMine(event.target.value === "mine");
                setPage(1);
              }}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">Herkesin teklifleri</option>
              <option value="mine">Benim tekliflerim</option>
            </select>
          )}
        </div>

        {/* Telefon ve tablet */}
        <ul className="divide-y divide-secondary lg:hidden">
          {!offers ? (
            <li className="px-4 py-10 text-center text-sm text-muted-foreground">Yükleniyor…</li>
          ) : visible.length === 0 ? (
            <li className="px-4 py-10 text-center text-sm text-muted-foreground">
              {all.length === 0 ? "Henüz teklif yok." : "Bu süzgece uygun teklif yok."}
            </li>
          ) : (
            pageRows.map((item) => (
              <li key={item.id}>
                <Link href={`/teklifler/${item.id}`} className="flex flex-col gap-1 px-4 py-3 active:bg-secondary/60">
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-[13px] font-medium">{item.customerName}</span>
                    <OfferStatusBadge status={item.status} className="shrink-0" />
                  </span>
                  <span className="flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                    <span>{item.typeName}</span>
                    <span>· {formatPrice(item.totalPrice ?? item.price)}</span>
                    <span>· {formatDay(item.offerDate)}</span>
                  </span>
                </Link>
              </li>
            ))
          )}
        </ul>

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead className="text-left text-[11px] tracking-wide text-subtle uppercase">
              <tr>
                <Th className="bg-secondary/50 px-4 py-2.5 sm:pl-5">Firma</Th>
                <Th className="bg-secondary/50 px-3 py-2.5">Alan / Teklif türü</Th>
                <Th className="bg-secondary/50 px-3 py-2.5 text-right">Tutar</Th>
                <Th className="bg-secondary/50 px-3 py-2.5">Tarih</Th>
                {showOwner && <Th className="bg-secondary/50 px-3 py-2.5">Hazırlayan</Th>}
                <Th className="bg-secondary/50 px-3 py-2.5">Durum</Th>
                <Th className="bg-secondary/50 px-3 py-2.5 pr-5">Sözleşme türü</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-secondary">
              {!offers ? (
                <EmptyRow colSpan={columnCount}>Yükleniyor…</EmptyRow>
              ) : all.length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="px-6 py-10">
                    <div className="flex flex-col items-center gap-1.5 text-center">
                      <FileSignature className="size-7 text-muted-foreground" aria-hidden />
                      <p className="text-sm text-muted-foreground">
                        Henüz teklif yok. Yukarıdaki “Yeni teklif” ile hazırlayabilirsiniz.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <EmptyRow colSpan={columnCount}>
                  Bu süzgece uygun teklif yok.{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setStatus("all");
                    }}
                    className="font-semibold text-primary hover:underline"
                  >
                    Hepsini göster
                  </button>
                </EmptyRow>
              ) : (
                pageRows.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => router.push(`/teklifler/${item.id}`)}
                    className="cursor-pointer transition-colors hover:bg-secondary/60"
                  >
                    <td className="max-w-[340px] truncate px-4 py-2.5 font-medium sm:pl-5" title={item.customerName}>
                      <Link
                        href={`/teklifler/${item.id}`}
                        onClick={(event) => event.stopPropagation()}
                        className="hover:text-primary hover:underline"
                      >
                        {item.customerName}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium">{item.areaName}</div>
                      <div className="text-xs text-muted-foreground">{item.typeName}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="font-semibold tabular-nums">{formatPrice(item.totalPrice ?? item.price)}</div>
                      <div className="text-xs text-muted-foreground">{priceUnitHint(item.priceUnit, item.paymentPeriod)}</div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{formatDay(item.offerDate)}</td>
                    {showOwner && <td className="px-3 py-2.5 whitespace-nowrap">{item.createdBy.name}</td>}
                    <td className="px-3 py-2.5">
                      <OfferStatusBadge status={item.status} />
                    </td>
                    <td className="px-3 py-2.5 pr-5 text-xs whitespace-nowrap text-muted-foreground">
                      {item.contractLabel ?? "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {visible.length > 0 && (
          <Pagination
            page={currentPage}
            pageCount={pageCount}
            from={pageStart + 1}
            to={pageStart + pageRows.length}
            total={visible.length}
            unit="teklif"
            onChange={setPage}
          />
        )}
      </section>
    </div>
  );
}
