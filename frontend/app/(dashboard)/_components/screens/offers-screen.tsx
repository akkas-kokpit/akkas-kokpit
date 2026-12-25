"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  CircleAlert,
  FileCheck2,
  FileSignature,
  FileSpreadsheet,
  FileText,
  ListChecks,
  Plus,
  Search,
  Send,
  Settings2,
  X,
  type LucideIcon,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { EmptyRow, Pagination, paginate, Th } from "@/components/data-table";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  deactivateOffers,
  DEACTIVATION_REASONS,
  fetchOffers,
  formatDay,
  formatPrice,
  OFFER_STATUS_LABELS,
  OFFERS_CHANGED_EVENT,
  priceUnitLabel,
  reactivateOffers,
  type DeactivationReason,
  type OfferListItem,
  type OfferStatus,
} from "@/lib/offers";
import { shortCompanyTitle } from "@/lib/company-title";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "../confirm-dialog";
import { OfferFormPanel } from "./offers/offer-form-panel";
import { downloadOffersExcel } from "./offers/offers-excel";
import { OfferStatusBadge } from "./offers/offer-ui";

const PAGE_SIZE = 20;
/** Çoklu işlemde bir seferde en fazla (sunucudaki sınırla aynı) */
const BULK_LIMIT = 50;
/** Onay penceresinde adı tek tek yazılan teklif sayısı */
const CONFIRM_LIST_LIMIT = 8;

/* ---------- Sıralama ---------- */
type SortKey = "customer" | "price" | "date" | "owner" | "status";
type SortDir = "asc" | "desc";
type Sort = { key: SortKey; dir: SortDir };

/** Varsayılan: en yeni teklif üstte */
const DEFAULT_SORT: Sort = { key: "date", dir: "desc" };
/** Bir sütuna ilk tıklandığında yön: tarih ve tutar büyükten küçüğe, yazılar A'dan Z'ye */
const FIRST_DIR: Record<SortKey, SortDir> = {
  customer: "asc",
  price: "desc",
  date: "desc",
  owner: "asc",
  status: "asc",
};
/** Durum sırası: iş akışındaki sırayla */
const STATUS_ORDER: Record<OfferStatus, number> = { PREPARED: 0, SENT: 1, CONTRACTED: 2 };

/** Telefon görünümündeki "Sırala" seçenekleri */
const MOBILE_SORTS: { value: string; label: string; ownerOnly?: boolean }[] = [
  { value: "date:desc", label: "Tarih: yeniden eskiye" },
  { value: "date:asc", label: "Tarih: eskiden yeniye" },
  { value: "price:desc", label: "Tutar: yüksekten düşüğe" },
  { value: "price:asc", label: "Tutar: düşükten yükseğe" },
  { value: "customer:asc", label: "Firma: A–Z" },
  { value: "status:asc", label: "Durum" },
  { value: "owner:asc", label: "Hazırlayan: A–Z", ownerOnly: true },
];

/** Sıralanabilir sütun başlığı: tıklayınca sıralar, ikinci tıklamada yönü çevirir */
function SortButton({
  label,
  column,
  sort,
  onSort,
}: {
  label: string;
  column: SortKey;
  sort: Sort;
  onSort: (key: SortKey) => void;
}) {
  const active = sort.key === column;
  const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      className={cn(
        "inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground",
        active && "text-foreground",
      )}
    >
      {label}
      <Icon className={cn("size-3", !active && "opacity-40")} aria-hidden />
      <span className="sr-only">
        {active ? (sort.dir === "asc" ? "(artan sırada)" : "(azalan sırada)") : "(sırala)"}
      </span>
    </button>
  );
}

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
  const [canBulkToggle, setCanBulkToggle] = useState(false);
  const { toasts, showToast, dismissToast } = useToasts();

  // Çoklu pasife alma / aktif yapma
  /** "Seç" ile açılan seçim modu: kutular sadece bu modda görünür */
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [reason, setReason] = useState<DeactivationReason | "">("");
  const [note, setNote] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [area, setArea] = useState("all");
  /** Ay süzgeci ("2026-12"); ay sonu kontrolü ve Excel için */
  const [month, setMonth] = useState("all");
  const [exporting, setExporting] = useState(false);
  /** Aktif teklifler (varsayılan) ya da pasife alınanlar */
  const [view, setView] = useState<"active" | "inactive">("active");
  /** Hazırlayan süzgeci: "all" herkes, "mine" kendi teklifleri, diğer değerler kullanıcı id'si */
  const [owner, setOwner] = useState("all");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchOffers();
      setOffers(data.offers);
      setCanViewAll(data.canViewAll);
      setCanManageAreas(data.canManageAreas);
      setCanBulkToggle(data.canBulkToggle);
      // Listede artık olmayan ya da işlem yapılamayan teklifler seçimden çıkar
      setSelected((prev) => {
        const keep = new Set(data.offers.filter((item) => item.canToggleActive).map((item) => item.id));
        const next = new Set([...prev].filter((id) => keep.has(id)));
        return next.size === prev.size ? prev : next;
      });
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

  const myId = String(user.id);
  const ownerId = owner === "all" ? null : owner === "mine" ? myId : owner;

  const inactiveCount = useMemo(() => all.filter((item) => !item.isActive).length, [all]);

  /** Tekliflerin olduğu aylar (en yeni üstte) ve sayıları */
  const months = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of all) {
      if (item.isActive !== (view === "active")) continue;
      const key = item.offerDate.slice(0, 7);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [all, view]);

  /** Seçili görünüm (aktif/pasif), alan ve aya göre teklifler; hazırlayan sayıları buradan sayılır */
  const inArea = useMemo(
    () =>
      all.filter(
        (item) =>
          item.isActive === (view === "active") &&
          (area === "all" || item.areaName === area) &&
          (month === "all" || item.offerDate.startsWith(month)),
      ),
    [all, area, view, month],
  );

  /** Teklif hazırlamış kişiler ve teklif sayıları (kendisi hariç, ada göre sıralı) */
  const owners = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const item of inArea) {
      const id = String(item.createdBy.id);
      const entry = counts.get(id);
      if (entry) entry.count += 1;
      else counts.set(id, { id, name: item.createdBy.name, count: 1 });
    }
    return [...counts.values()]
      .filter((entry) => entry.id !== myId)
      .sort((a, b) => a.name.localeCompare(b.name, "tr-TR"));
  }, [inArea, myId]);

  const myCount = useMemo(() => inArea.filter((item) => String(item.createdBy.id) === myId).length, [inArea, myId]);

  // Listede olmayan bir kişi seçiliyse (ör. alan değişince) seçimi koru, sayısını 0 göster
  const selectedOwnerName =
    ownerId && ownerId !== myId
      ? (owners.find((entry) => entry.id === ownerId)?.name ??
        all.find((item) => String(item.createdBy.id) === ownerId)?.createdBy.name ??
        null)
      : null;

  /** Kartların sayıları: durum dışındaki süzgeçlere göre */
  const base = useMemo(
    () => inArea.filter((item) => !ownerId || String(item.createdBy.id) === ownerId),
    [inArea, ownerId],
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

  /** Seçilen sütuna göre sıralama; eşitlerde en yeni teklif üstte */
  const sorted = useMemo(() => {
    const factor = sort.dir === "asc" ? 1 : -1;
    const text = (a: string, b: string) => a.localeCompare(b, "tr-TR", { sensitivity: "base" });
    const compare = (a: OfferListItem, b: OfferListItem): number => {
      switch (sort.key) {
        case "customer":
          return text(a.customerName, b.customerName);
        case "price":
          return (a.totalPrice ?? a.price) - (b.totalPrice ?? b.price);
        case "owner":
          return text(a.createdBy.name, b.createdBy.name);
        case "status":
          return STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        default:
          return a.offerDate.localeCompare(b.offerDate);
      }
    };
    return [...visible].sort(
      (a, b) => compare(a, b) * factor || b.offerDate.localeCompare(a.offerDate) || b.id - a.id,
    );
  }, [visible, sort]);

  /** Ekranda görünen (süzülmüş, sıralı) teklifleri Excel olarak indirir */
  async function exportExcel() {
    const parts = ["Teklifler", month === "all" ? "Tüm aylar" : monthName(month)];
    if (area !== "all") parts.push(area);
    if (ownerId) parts.push(ownerId === myId ? `${user.firstName} ${user.lastName}` : (selectedOwnerName ?? ""));
    if (status !== "all") parts.push(OFFER_STATUS_LABELS[status]);
    if (view === "inactive") parts.push("Pasif");
    setExporting(true);
    try {
      await downloadOffersExcel(sorted, parts.filter(Boolean).join(" – "));
    } catch {
      showToast({ kind: "error", title: "Excel oluşturulamadı." });
    } finally {
      setExporting(false);
    }
  }

  function sortBy(key: SortKey) {
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: FIRST_DIR[key] },
    );
    setPage(1);
  }

  const { pageRows, pageCount, currentPage, pageStart } = paginate(sorted, page, PAGE_SIZE);

  /* ---------- Çoklu pasife alma / aktif yapma ---------- */
  const isActiveView = view === "active";
  /** Kutular: yetkili kişi "Seç"e bastığında */
  const showSelection = canBulkToggle && selectMode;

  function exitSelectMode() {
    setSelectMode(false);
    setSelected(new Set());
  }
  const selectedOffers = all.filter((item) => selected.has(item.id));
  const pageSelectable = pageRows.filter((item) => item.canToggleActive);
  const allPageSelected = pageSelectable.length > 0 && pageSelectable.every((item) => selected.has(item.id));
  const somePageSelected = pageSelectable.some((item) => selected.has(item.id));

  const limitWarning = () =>
    showToast({ kind: "error", title: `Bir seferde en fazla ${BULK_LIMIT} teklif seçilebilir.` });

  function toggle(id: number) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else if (next.size < BULK_LIMIT) next.add(id);
    else return limitWarning();
    setSelected(next);
  }

  function togglePage() {
    const next = new Set(selected);
    if (allPageSelected) {
      pageSelectable.forEach((item) => next.delete(item.id));
    } else {
      for (const item of pageSelectable) {
        if (next.has(item.id)) continue;
        if (next.size >= BULK_LIMIT) {
          limitWarning();
          break;
        }
        next.add(item.id);
      }
    }
    setSelected(next);
  }

  function openBulk() {
    setReason("");
    setNote("");
    setReasonError(null);
    setBulkOpen(true);
  }

  async function confirmBulk() {
    if (isActiveView) {
      if (!reason) return setReasonError("Pasife alma gerekçesini seçin.");
      if (reason === "Diğer" && !note.trim()) return setReasonError("Gerekçeyi kısaca yazın.");
    }
    setBulkBusy(true);
    try {
      const ids = [...selected];
      const count = isActiveView
        ? await deactivateOffers(ids, { reason: reason as DeactivationReason, note: note.trim() || null })
        : await reactivateOffers(ids);
      exitSelectMode();
      setBulkOpen(false);
      showToast({
        kind: "success",
        title: isActiveView ? `${count} teklif pasife alındı.` : `${count} teklif aktif yapıldı.`,
      });
      await load();
    } catch (err) {
      setBulkOpen(false);
      showToast({ kind: "error", title: err instanceof Error ? err.message : "İşlem yapılamadı." });
    } finally {
      setBulkBusy(false);
    }
  }

  const cards: { key: StatusFilter; icon: LucideIcon; tone: keyof typeof CARD_TONES; label: string; hint: string }[] = [
    { key: "all", icon: ListChecks, tone: "slate", label: "Tüm teklifler", hint: !canViewAll || owner === "mine" ? "Hazırladığınız teklifler" : selectedOwnerName ? `${selectedOwnerName} tarafından hazırlanan` : "Herkesin teklifleri" },
    { key: "PREPARED", icon: FileText, tone: "amber", label: "Hazırlandı", hint: "Henüz gönderilmedi" },
    { key: "SENT", icon: Send, tone: "sky", label: "Gönderildi", hint: "E-posta / WhatsApp ile" },
    { key: "CONTRACTED", icon: FileCheck2, tone: "emerald", label: "Sözleşme yapıldı", hint: "Sözleşmesi hazır olanlar" },
  ];

  const countOf = (key: StatusFilter) =>
    key === "all" ? base.length : base.filter((item) => item.status === key).length;

  const showOwner = canViewAll && !ownerId;
  const columnCount = 6 + Number(showSelection);

  return (
    <div className="flex flex-col gap-6">
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      <ConfirmDialog
        open={bulkOpen}
        tone="default"
        title={isActiveView ? `${selectedOffers.length} teklifi pasife al` : `${selectedOffers.length} teklifi aktif yap`}
        confirmLabel={isActiveView ? "Pasife al" : "Aktif yap"}
        busyLabel="Kaydediliyor…"
        isBusy={bulkBusy}
        onConfirm={() => void confirmBulk()}
        onCancel={() => setBulkOpen(false)}
      >
        <div className="flex flex-col gap-3">
          <p>
            {isActiveView
              ? "Seçilen teklifler listeden kaldırılacak. Teklifler silinmez; bilgileri ve belgeleri durur, gerekirse tekrar aktif yapılabilir."
              : "Seçilen teklifler tekrar Teklifler listesinde görünecek ve üzerlerinde işlem yapılabilecek."}
          </p>
          <ul className="flex list-disc flex-col gap-0.5 pl-5">
            {selectedOffers.slice(0, CONFIRM_LIST_LIMIT).map((item) => (
              <li key={item.id}>
                {item.customerName}
                {item.usesNumber && <span className="font-mono"> · {item.number}</span>}
              </li>
            ))}
          </ul>
          {selectedOffers.length > CONFIRM_LIST_LIMIT && (
            <p>ve {selectedOffers.length - CONFIRM_LIST_LIMIT} teklif daha</p>
          )}
          {isActiveView && selectedOffers.some((item) => item.status === "SENT") && (
            <p>Seçilenler arasında müşteriye gönderilmiş olarak kayıtlı teklifler var.</p>
          )}
          {isActiveView && (
            <>
              <label className="flex flex-col gap-1.5 text-foreground">
                <span className="text-xs font-medium">Gerekçe (seçilen tekliflerin hepsine yazılır)</span>
                <select
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value as DeactivationReason | "");
                    setReasonError(null);
                  }}
                  className="h-10 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Seçin…</option>
                  {DEACTIVATION_REASONS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              {reason === "Diğer" && (
                <label className="flex flex-col gap-1.5 text-foreground">
                  <span className="text-xs font-medium">Açıklama</span>
                  <input
                    value={note}
                    maxLength={300}
                    onChange={(event) => {
                      setNote(event.target.value);
                      setReasonError(null);
                    }}
                    className="h-10 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
              )}
            </>
          )}
          {reasonError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {reasonError}
            </p>
          )}
        </div>
      </ConfirmDialog>

      {showNew && (
        <OfferFormPanel
          onClose={() => setShowNew(false)}
          onSaved={(offer) => {
            setShowNew(false);
            router.push(`/teklifler/${offer.id}`);
          }}
        />
      )}

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h1 className="text-xl font-semibold tracking-tight">Teklifler</h1>
          <p className="text-sm text-muted-foreground">Firmalara hazırlanan teklifler ve sözleşmeler</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageAreas && (
            <Link
              href="/teklifler/alanlar"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-sm font-medium hover:bg-muted"
            >
              <Settings2 className="size-4" aria-hidden />
              Teklif alanları
            </Link>
          )}
          <Button className="h-9 px-4 font-semibold" onClick={() => setShowNew(true)}>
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

      <section aria-label="Özet" className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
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
                setSelected(new Set());
              }}
              className={cn(
                "flex items-center gap-3 rounded-2xl border bg-card px-3.5 py-2.5 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                active ? "border-teal-500 ring-1 ring-teal-500/40" : "border-border",
              )}
            >
              <span className={cn("hidden size-9 shrink-0 items-center justify-center rounded-xl sm:flex", CARD_TONES[card.tone])}>
                <card.icon className="size-5" aria-hidden />
              </span>
              {/* Ad ve açıklama solda, sayı sağda: kart tek sıra yüksekliğinde */}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{card.label}</span>
                <span className="hidden truncate text-xs text-muted-foreground sm:block">{card.hint}</span>
              </span>
              <span className="text-2xl font-semibold tabular-nums">{offers ? countOf(card.key) : "…"}</span>
            </button>
          );
        })}
      </section>

      <section className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 sm:px-5 xl:flex-nowrap">
          <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring sm:w-56 xl:w-auto xl:min-w-36 xl:max-w-64 xl:flex-1">
            <Search className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">Firma ara</span>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
                setSelected(new Set());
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
                setSelected(new Set());
              }}
              className="h-9 min-w-0 max-w-48 shrink truncate rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">Tüm alanlar</option>
              {areaNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Ay"
            value={month}
            onChange={(event) => {
              setMonth(event.target.value);
              setPage(1);
              setSelected(new Set());
            }}
            className="h-9 min-w-0 max-w-48 shrink truncate rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">Tüm aylar</option>
            {month !== "all" && !months.some(([key]) => key === month) && (
              <option value={month}>{monthName(month)} (0)</option>
            )}
            {months.map(([key, count]) => (
              <option key={key} value={key}>
                {monthName(key)} ({count})
              </option>
            ))}
          </select>
          {(inactiveCount > 0 || view === "inactive") && (
            <select
              aria-label="Aktif / pasif"
              value={view}
              onChange={(event) => {
                setView(event.target.value as "active" | "inactive");
                setStatus("all");
                setPage(1);
                setSelected(new Set());
              }}
              className="h-9 min-w-0 max-w-48 shrink truncate rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="active">Aktif teklifler</option>
              <option value="inactive">Pasif teklifler ({inactiveCount})</option>
            </select>
          )}
          {canViewAll && (
            <select
              aria-label="Hazırlayan"
              value={owner}
              onChange={(event) => {
                setOwner(event.target.value);
                setPage(1);
                setSelected(new Set());
              }}
              className="h-9 min-w-0 max-w-52 shrink truncate rounded-lg border border-input bg-background px-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">Herkesin teklifleri ({inArea.length})</option>
              <option value="mine">Benim tekliflerim ({myCount})</option>
              {(owners.length > 0 || selectedOwnerName) && (
                <optgroup label="Hazırlayan">
                  {owners.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name} ({entry.count})
                    </option>
                  ))}
                  {selectedOwnerName && !owners.some((entry) => entry.id === ownerId) && ownerId && (
                    <option value={ownerId}>{selectedOwnerName} (0)</option>
                  )}
                </optgroup>
              )}
            </select>
          )}
          {/* İşlemler sağda; satır kırılsa da sağda kalır */}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              className="h-9 px-3 text-xs font-medium"
              disabled={exporting || sorted.length === 0}
              onClick={exportExcel}
              title="Ekranda süzülen teklifleri Excel olarak indir"
            >
              <FileSpreadsheet aria-hidden />
              Excel
            </Button>
            {canBulkToggle && !selectMode && (
              <>
                <Button
                  variant="outline"
                  className="h-9 px-3 text-xs font-medium"
                  onClick={() => setSelectMode(true)}
                  title={isActiveView ? "Birden fazla teklifi seçip pasife alın" : "Birden fazla teklifi seçip aktif yapın"}
                >
                  <ListChecks aria-hidden />
                  Seç
                </Button>
              </>
            )}
          </div>
        </div>

        {showSelection && (
          <div
            role="region"
            aria-label="Seçilen teklifler"
            className="hidden items-center gap-3 border-b border-border bg-secondary/50 px-4 py-2 text-sm lg:flex sm:px-5"
          >
            <span className="font-medium">{selected.size} teklif seçildi</span>
            <span className="flex-1" />
            <Button variant="outline" className="h-9 bg-background px-3" onClick={exitSelectMode}>
              <X aria-hidden />
              Vazgeç
            </Button>
            <Button className="h-9 px-3" disabled={selected.size === 0} onClick={openBulk}>
              {isActiveView ? <Archive aria-hidden /> : <ArchiveRestore aria-hidden />}
              {isActiveView ? "Pasife al" : "Aktif yap"}
            </Button>
          </div>
        )}

        {/* Telefon ve tablet */}
        {offers && visible.length > 1 && (
          <div className="flex items-center justify-end gap-2 border-b border-border px-4 py-2 lg:hidden">
            <label htmlFor="offer-sort" className="text-xs text-muted-foreground">
              Sırala
            </label>
            <select
              id="offer-sort"
              value={`${sort.key}:${sort.dir}`}
              onChange={(event) => {
                const [key, dir] = event.target.value.split(":") as [SortKey, SortDir];
                setSort({ key, dir });
                setPage(1);
              }}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {MOBILE_SORTS.filter((option) => !option.ownerOnly || showOwner).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
              {/* Bilgisayarda seçilen ve listede olmayan sıralama (ör. Firma Z–A) */}
              {!MOBILE_SORTS.some((option) => option.value === `${sort.key}:${sort.dir}`) && (
                <option value={`${sort.key}:${sort.dir}`}>Seçili sıralama</option>
              )}
            </select>
          </div>
        )}

        <ul className="divide-y divide-secondary lg:hidden">
          {!offers ? (
            <li className="px-4 py-10 text-center text-sm text-muted-foreground">Yükleniyor…</li>
          ) : visible.length === 0 ? (
            <li className="px-4 py-10 text-center text-sm text-muted-foreground">
              {all.length === 0 ? "Henüz teklif yok." : "Bu süzgece uygun teklif yok."}
            </li>
          ) : (
            pageRows.map((item) => {
              const summary = (
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-[13px] font-medium" title={item.customerName}>
                      {shortCompanyTitle(item.customerName)}
                    </span>
                    <OfferStatusBadge status={item.status} className="shrink-0" />
                  </span>
                  <span className="flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                    <span>{item.typeName}</span>
                    <span>· {formatPrice(item.totalPrice ?? item.price)} + KDV</span>
                    <span>· {formatDay(item.offerDate)}</span>
                  </span>
                </span>
              );
              return (
                <li key={item.id}>
                  {showSelection ? (
                    // Seçim modunda karta dokunmak seçer
                    <label
                      className={cn(
                        "flex items-start gap-3 px-4 py-3",
                        item.canToggleActive ? "cursor-pointer active:bg-secondary/60" : "opacity-50",
                        selected.has(item.id) && "bg-teal-500/5",
                      )}
                    >
                      <input
                        type="checkbox"
                        aria-label={`${item.customerName} teklifini seç`}
                        checked={selected.has(item.id)}
                        disabled={!item.canToggleActive}
                        onChange={() => toggle(item.id)}
                        className="mt-0.5 size-5 shrink-0 cursor-pointer accent-teal-600 disabled:cursor-not-allowed"
                      />
                      {summary}
                    </label>
                  ) : (
                    <Link href={`/teklifler/${item.id}`} className="flex px-4 py-3 active:bg-secondary/60">
                      {summary}
                    </Link>
                  )}
                </li>
              );
            })
          )}
        </ul>

                <div className="hidden overflow-x-auto lg:block">
          {/* Sabit düzen: sütun genişlikleri aşağıda belli, firma kalan yeri alır.
              Böylece tablo her ekranda kutusuna sığar; çok dar ekranda yalnızca tablo kayar. */}
          <table className="w-full min-w-[900px] table-fixed text-[13px]">
            {/* Sütunlar orantılı: firma %34, alan %20, diğer dört sütun eşit ve ortalı */}
                        <colgroup>
              {showSelection && <col className="w-10" />}
              <col className="w-[32%]" />
              <col className="w-[16%]" />
              <col className="w-[14%]" />
              {/* Tarih; herkesin teklifleri görünürken altında hazırlayan */}
              <col className="w-[13%]" />
              <col className="w-[13%]" />
              <col className="w-[12%]" />
            </colgroup>
            <thead className="text-left text-[11px] tracking-wide text-subtle uppercase">
              <tr>
                {showSelection && (
                  <th className="w-10 bg-secondary/50 py-2.5 pl-4 sm:pl-5">
                    <input
                      type="checkbox"
                      aria-label="Bu sayfadaki teklifleri seç"
                      title="Bu sayfadaki teklifleri seç"
                      checked={allPageSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = somePageSelected && !allPageSelected;
                      }}
                      disabled={pageSelectable.length === 0}
                      onChange={togglePage}
                      className="size-4 cursor-pointer accent-teal-600 disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </th>
                )}
                <Th className="bg-secondary/50 px-4 py-2.5 sm:pl-5">
                  <SortButton label="Firma" column="customer" sort={sort} onSort={sortBy} />
                </Th>
                <Th className="bg-secondary/50 px-3 py-2.5 whitespace-nowrap">Alan / Teklif türü</Th>
                <Th className="bg-secondary/50 px-3 py-2.5 text-center">
                  <SortButton label="Tutar" column="price" sort={sort} onSort={sortBy} />
                </Th>
                <Th className="bg-secondary/50 px-3 py-2.5 text-center">
                  <SortButton label="Tarih" column="date" sort={sort} onSort={sortBy} />
                </Th>
                <Th className="bg-secondary/50 px-3 py-2.5 text-center">
                  <SortButton label="Durum" column="status" sort={sort} onSort={sortBy} />
                </Th>
                <Th className="bg-secondary/50 px-3 py-2.5 pr-5 text-center whitespace-nowrap">
                  <span title="Sözleşme türü">Sözleşme</span>
                </Th>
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
                      setSelected(new Set());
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
                    onClick={() => {
                      // Seçim modunda satıra tıklamak seçer; teklif firma adından açılır
                      if (showSelection) {
                        if (item.canToggleActive) toggle(item.id);
                      } else {
                        router.push(`/teklifler/${item.id}`);
                      }
                    }}
                    className={cn(
                      "cursor-pointer transition-colors hover:bg-secondary/60",
                      selected.has(item.id) && "bg-teal-500/5",
                    )}
                  >
                    {showSelection && (
                      <td className="w-10 py-2 pl-4 sm:pl-5" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`${item.customerName} teklifini seç`}
                          title={item.canToggleActive ? undefined : "Sözleşmesi yapılmış teklif pasife alınamaz."}
                          checked={selected.has(item.id)}
                          disabled={!item.canToggleActive}
                          onChange={() => toggle(item.id)}
                          className="size-4 cursor-pointer accent-teal-600 disabled:cursor-not-allowed disabled:opacity-40"
                        />
                      </td>
                    )}
                    <td className="px-4 py-2 sm:pl-5">
                      {/* Unvan tek satır; sığmazsa sonu "…" olur, tamamı üzerine gelince görünür */}
                      <div className="truncate font-medium" title={item.customerName}>
                        <Link
                          href={`/teklifler/${item.id}`}
                          onClick={(event) => event.stopPropagation()}
                          className="font-medium hover:text-primary hover:underline"
                        >
                          {shortCompanyTitle(item.customerName)}
                        </Link>
                      </div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="truncate font-medium">{item.areaName}</div>
                      <div className="truncate text-xs text-muted-foreground" title={item.typeName}>
                        {item.typeName}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <div className="font-semibold tabular-nums">
                        {formatPrice(item.totalPrice ?? item.price)}
                        <span className="ml-1 font-medium">+ KDV</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{priceUnitLabel(item.priceUnit, item.paymentPeriod)}</div>
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <div>{formatDay(item.offerDate)}</div>
                      {showOwner && (
                        <div className="truncate text-xs text-muted-foreground" title={item.createdBy.name}>
                          {item.createdBy.name}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <OfferStatusBadge status={item.status} />
                    </td>
                    <td className="truncate px-3 py-2 pr-5 text-center text-xs whitespace-nowrap text-muted-foreground">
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

      {/* Telefon ve tablet: seçim modunda altta sabit işlem çubuğu */}
      {showSelection && (
        <div
          role="region"
          aria-label="Seçilen teklifler"
          className="sticky bottom-3 z-30 flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-sm shadow-lg lg:hidden"
        >
          <span className="min-w-0 flex-1 font-medium">{selected.size} teklif seçildi</span>
          <Button variant="outline" className="h-10 px-3" onClick={exitSelectMode}>
            Vazgeç
          </Button>
          <Button className="h-10 px-3" disabled={selected.size === 0} onClick={openBulk}>
            {isActiveView ? <Archive aria-hidden /> : <ArchiveRestore aria-hidden />}
            {isActiveView ? "Pasife al" : "Aktif yap"}
          </Button>
        </div>
      )}
    </div>
  );
}

/** "2026-12" → "Aralık 2026" */
function monthName(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
}
