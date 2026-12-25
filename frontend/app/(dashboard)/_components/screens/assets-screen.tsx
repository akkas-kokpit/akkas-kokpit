"use client";

import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type MouseEvent as ReactMouseEvent,
    type ReactNode,
} from "react";
import {
    AlertTriangle,
    CircleAlert,
    CircleCheck,
    Download,
    Eye,
    FileText,
    Loader2,
    MoreHorizontal,
    Package,
    Pencil,
    Plus,
    Search,
    Trash2,
    User,
    Wrench,
    X,
} from "lucide-react";

import {
    ASSET_STATUS_LABELS,
    DOCUMENT_MAX_SIZE,
    fetchAssets,
    formatPhone,
    operatorLabel,
    phoneLineLabel,
    uploadAssetEventReport,
    type AssetDetail,
    type AssetListItem,
    type AssetRef,
    type AssetStatus,
} from "@/lib/personnel";
import { cn } from "@/lib/utils";
import { useSessionUser } from "@/components/auth/route-guard";
import { PersonAvatar } from "@/components/person-avatar";

import { AssetActionDialog, type AssetActionKind } from "@/app/(dashboard)/_components/assets/asset-action-dialog";
import { AssetDialog, type AssetDialogMode } from "@/app/(dashboard)/_components/assets/asset-dialog";
import { downloadAssetsExcel } from "@/app/(dashboard)/_components/assets/assets-excel";
import { AssetDrawer } from "@/app/(dashboard)/_components/assets/asset-drawer";
import {
    Badge,
    StatusBadge,
    SwapBadge,
    UploadButton,
    dateLabel,
    daysSince,
    openAssetReport,
    readableError,
} from "@/app/(dashboard)/_components/assets/asset-ui";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

/** Özet kartları aynı zamanda filtre. İmha edilenler "Tümü"nde görünmez, ayrı filtrede. */
type Filter = "all" | "ASSIGNED" | "IN_STOCK" | "FAULTY" | "IN_SERVICE" | "MISSING" | "DISPOSED";

type Notice = { id: number; kind: "success" | "error" | "warning"; text: string };

/** Açık "⋯" menüsü: hangi satır ve ekrandaki konumu (tablo kaymasın diye sabit konumda açılır) */
type MenuState = { id: number; right: number; top?: number; bottom?: number };

const NOTICE_DURATION = 4000;

/** Bu genişlikten itibaren sayfa kaydırılmaz; tablo ekranın kalanını doldurur, yalnızca tablo kayar */
const LOCK_PAGE_QUERY = "(min-width: 1024px)";

/** Tablo kutusunun en az yüksekliği (px) */
const TABLE_MIN_HEIGHT = 200;

/** Sayfayı kaydıran en yakın üst öğe: layout'taki <main> ya da belgenin kendisi (<html>) */
function scrollParentOf(el: HTMLElement): HTMLElement {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        const { overflowY } = getComputedStyle(p);
        if (overflowY === "auto" || overflowY === "scroll") return p;
    }
    return document.documentElement;
}

const NOTICE_ICON_CLASS: Record<Notice["kind"], string> = {
    success: "text-emerald-600 dark:text-emerald-400",
    warning: "text-amber-600 dark:text-amber-400",
    error: "text-red-600 dark:text-red-400",
};

/** Tutanak eksik: zimmetteki cihazın teslim tutanağı yüklenmemiş */
function missingReport(a: AssetListItem): boolean {
    return a.status === "ASSIGNED" && !!a.currentAssignment && !a.currentAssignment.reportFileName;
}

function matchesFilter(a: AssetListItem, filter: Filter): boolean {
    switch (filter) {
        case "ASSIGNED":
        case "IN_STOCK":
        case "FAULTY":
        case "IN_SERVICE":
            return a.status === filter;
        case "MISSING":
            return missingReport(a);
        case "DISPOSED":
            return a.status === "DISPOSED";
        default:
            return a.status !== "DISPOSED";
    }
}

/** Tabloda gösterilen tutanak: zimmetteki cihazda zimmet, imha edilmişte imha tutanağı */
function reportOf(a: AssetListItem): { eventId: number; fileName: string | null; name: string } | null {
    if (a.status === "ASSIGNED" && a.currentAssignment) {
        return { eventId: a.currentAssignment.eventId, fileName: a.currentAssignment.reportFileName, name: "Zimmet tutanağı" };
    }
    if (a.status === "DISPOSED" && a.disposal) {
        return { eventId: a.disposal.eventId, fileName: a.disposal.reportFileName, name: "İmha tutanağı" };
    }
    return null;
}

/** Kimde / nerede sütunu: personel, servis firması ya da depo */
function whereText(a: AssetListItem): { title: string; sub: string } {
    if (a.status === "ASSIGNED" && a.holder) return { title: a.holder.fullName, sub: "Personelde" };
    if (a.status === "IN_SERVICE") {
        return {
            title: a.service?.vendor ?? "Serviste",
            sub: a.lastHolder ? `Son kullanan: ${a.lastHolder.fullName}` : "Serviste",
        };
    }
    if (a.status === "DISPOSED") {
        return {
            title: "İmha edildi",
            sub: a.disposal ? dateLabel(a.disposal.date) : "Kullanımdan çıkarıldı",
        };
    }
    return {
        title: "Depo",
        sub: a.lastHolder ? `Son kullanan: ${a.lastHolder.fullName}` : a.status === "FAULTY" ? "Arızalı" : "Kullanıma hazır",
    };
}

/** Durum rozetinin altındaki kısa açıklama */
function statusNote(a: AssetListItem): string | null {
    if (a.status === "ASSIGNED" && a.assignedAt) {
        const d = daysSince(a.assignedAt);
        return d === 0 ? "Bugün teslim edildi" : `${d} gündür personelde`;
    }
    if (a.status === "IN_SERVICE" && a.service?.sentAt) {
        const d = daysSince(a.service.sentAt);
        return d === 0 ? "Bugün gönderildi" : `${d} gündür serviste`;
    }
    if (a.status === "FAULTY" && a.returnedAt) return `${dateLabel(a.returnedAt)} iade`;
    if (a.status === "DISPOSED" && a.disposal?.reason) return a.disposal.reason;
    return null;
}

/* -------------------------------- Sayfa -------------------------------- */

/** Demirbaş Yönetimi → Zimmet ekranı */
export function AssetsScreen() {
    const [assets, setAssets] = useState<AssetListItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);
    const noticeId = useRef(0);
    const [busyId, setBusyId] = useState<number | null>(null);
    const [exporting, setExporting] = useState(false);

    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<Filter>("all");
    const [categoryId, setCategoryId] = useState<number | "all">("all");

    const [dialog, setDialog] = useState<AssetDialogMode | null>(null);
    const [action, setAction] = useState<{ kind: AssetActionKind; asset: AssetListItem } | null>(null);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [drawerKey, setDrawerKey] = useState(0);
    const [menu, setMenu] = useState<MenuState | null>(null);

    const rootRef = useRef<HTMLDivElement>(null);
    const tableBoxRef = useRef<HTMLDivElement>(null);
    const [tableBoxHeight, setTableBoxHeight] = useState<number>();

    // Düzenleme butonları yalnızca "assets:edit" iznine sahip kişilere görünür; backend de kontrol eder.
    const user = useSessionUser();
    const canEdit = hasPermission(user, "assets:edit");

    const load = useCallback(async () => {
        setLoadError(null);
        try {
            setAssets(await fetchAssets());
        } catch (error) {
            setLoadError(readableError(error));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const showNotice = useCallback((kind: Notice["kind"], text: string) => {
        setNotice({ id: ++noticeId.current, kind, text });
    }, []);

    // Başarı mesajı birkaç saniye sonra kaybolur; hata ve uyarılar kapatılana kadar kalır
    useEffect(() => {
        if (notice?.kind !== "success") return;
        const t = window.setTimeout(() => setNotice(null), NOTICE_DURATION);
        return () => window.clearTimeout(t);
    }, [notice]);

    const closeDialog = useCallback(() => setDialog(null), []);
    const closeAction = useCallback(() => setAction(null), []);
    const closeDrawer = useCallback(() => setSelectedId(null), []);
    const closeMenu = useCallback(() => setMenu(null), []);

    /** Bir işlem bitti: mesaj göster, listeyi ve açık paneli yenile */
    const refresh = useCallback(
        (message: string, warning?: string) => {
            if (warning) showNotice("warning", `${message} ${warning}`);
            else showNotice("success", message);
            setDrawerKey((k) => k + 1);
            void load();
        },
        [load, showNotice],
    );

    /** Menüyü butonun altında açar; ekranın altına sığmıyorsa üstünde */
    function toggleMenu(id: number, e: ReactMouseEvent<HTMLButtonElement>) {
        if (menu?.id === id) return setMenu(null);
        const r = e.currentTarget.getBoundingClientRect();
        const right = window.innerWidth - r.right;
        const roomBelow = window.innerHeight - r.bottom;
        setMenu(
            roomBelow > 200
                ? { id, right, top: r.bottom + 4 }
                : { id, right, bottom: window.innerHeight - r.top + 4 },
        );
    }

    function openAction(kind: AssetActionKind, asset: AssetListItem) {
        setMenu(null);
        setAction({ kind, asset });
    }

    function handleActionDone(
        message: string,
        _asset: AssetDetail,
        options?: { warning?: string; replace?: { userId: number; userName: string } },
    ) {
        const replaced: AssetRef | undefined = action
            ? { id: action.asset.id, label: `${action.asset.brand} ${action.asset.model}` }
            : undefined;
        setAction(null);
        refresh(message, options?.warning);
        // "Yerine yeni cihaz verilecek" seçildiyse aynı kişi için Yeni Zimmet
        if (options?.replace) {
            setDialog({ kind: "create", userId: options.replace.userId, userName: options.replace.userName, replaces: replaced });
        }
    }

    async function openReport(a: AssetListItem) {
        const report = reportOf(a);
        if (!report) return;
        setBusyId(a.id);
        try {
            await openAssetReport(a.id, report.eventId, report.fileName);
        } catch (error) {
            showNotice("error", `Tutanak açılamadı: ${readableError(error)}`);
        } finally {
            setBusyId(null);
        }
    }

    async function uploadReport(a: AssetListItem, file: File | undefined) {
        const report = reportOf(a);
        if (!file || !report) return;
        if (file.size > DOCUMENT_MAX_SIZE) {
            showNotice("error", "Dosya 10 MB'tan büyük olamaz.");
            return;
        }
        setBusyId(a.id);
        try {
            await uploadAssetEventReport(a.id, report.eventId, file);
            refresh(`${report.name} yüklendi.`);
        } catch (error) {
            showNotice("error", `Tutanak yüklenemedi: ${readableError(error)}`);
        } finally {
            setBusyId(null);
        }
    }

    const stats = useMemo(
        () => ({
            all: assets.filter((a) => a.status !== "DISPOSED").length,
            ASSIGNED: assets.filter((a) => a.status === "ASSIGNED").length,
            IN_STOCK: assets.filter((a) => a.status === "IN_STOCK").length,
            FAULTY: assets.filter((a) => a.status === "FAULTY").length,
            IN_SERVICE: assets.filter((a) => a.status === "IN_SERVICE").length,
            MISSING: assets.filter(missingReport).length,
            DISPOSED: assets.filter((a) => a.status === "DISPOSED").length,
        }),
        [assets],
    );

    /** Kategori listesi ve kayıt sayıları (listeden çıkarılır) */
    const categories = useMemo(() => {
        const map = new Map<number, { id: number; name: string; count: number }>();
        for (const a of assets) {
            const c = map.get(a.category.id) ?? { ...a.category, count: 0 };
            c.count += 1;
            map.set(a.category.id, c);
        }
        return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
    }, [assets]);

    const rows = useMemo(() => {
        const q = query.trim().toLocaleLowerCase("tr");
        return assets
            .filter((a) => {
                if (!matchesFilter(a, filter)) return false;
                if (categoryId !== "all" && a.category.id !== categoryId) return false;
                if (!q) return true;
                const where = whereText(a);
                const haystack = [
                    where.title,
                    where.sub,
                    a.category.name,
                    a.brand,
                    a.model,
                    a.serialNumber,
                    a.specifications,
                    a.service?.vendor,
                    a.disposal?.reason,
                    // Numara hem "0 532 123 45 67" hem "5321234567" biçiminde aranabilsin
                    a.phoneNumber,
                    a.phoneNumber ? formatPhone(a.phoneNumber) : null,
                    phoneLineLabel(a),
                    operatorLabel(a),
                ]
                    .filter(Boolean)
                    .join(" ");
                return haystack.toLocaleLowerCase("tr").includes(q);
            })
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }, [assets, query, filter, categoryId]);

    // Geniş ekranda sayfanın kaydırma çubuğu kapatılır (yalnızca tablo kayar) ve tablo kutusu
    // görünür alanın altına kadar uzatılır. Ekrandan çıkınca sayfanın kaydırması geri açılır.
    // Dar ekranda (telefon/tablet) sayfa normal kayar, tablo ekranın %70'i kadar olur.
    const rowCount = rows.length;
    useLayoutEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        const scroller = scrollParentOf(root);
        const isPage = scroller === document.documentElement;
        const media = window.matchMedia(LOCK_PAGE_QUERY);
        const previousOverflow = scroller.style.overflowY;

        function measure() {
            const locked = media.matches;
            scroller.style.overflowY = locked ? "hidden" : previousOverflow;
            if (locked) scroller.scrollTop = 0;

            const box = tableBoxRef.current;
            if (!box || !root) return;
            if (!locked) {
                setTableBoxHeight(Math.round(window.innerHeight * 0.7));
                return;
            }

            // Görünür alanın alt kenarı
            const viewBottom = isPage
                ? window.innerHeight
                : scroller.getBoundingClientRect().top + scroller.clientTop + scroller.clientHeight;

            // Kutunun altında kalanlar: "kayıt gösteriliyor" satırı, kart kenarlığı
            // ve sayfa ile layout'un alt boşlukları
            let below = root.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
            for (let p = root.parentElement; p; p = p.parentElement) {
                const style = getComputedStyle(p);
                below += parseFloat(style.paddingBottom) || 0;
                if (p === scroller) break;
                below += parseFloat(style.borderBottomWidth) || 0;
            }

            const top = box.getBoundingClientRect().top;
            setTableBoxHeight(Math.max(TABLE_MIN_HEIGHT, Math.floor(viewBottom - top - below)));
        }

        measure();
        window.addEventListener("resize", measure);
        media.addEventListener("change", measure);
        return () => {
            window.removeEventListener("resize", measure);
            media.removeEventListener("change", measure);
            scroller.style.overflowY = previousOverflow;
        };
    }, [loading, loadError, rowCount]);

    /** Ekranda görünen (süzülmüş) kayıtları Excel olarak indirir */
    async function exportExcel() {
        const statusText =
            filter === "all"
                ? "Tüm durumlar (imha edilenler hariç)"
                : filter === "MISSING"
                  ? "Tutanağı eksik"
                  : ASSET_STATUS_LABELS[filter];
        const category = categories.find((c) => c.id === categoryId);
        const search = query.trim();
        setExporting(true);
        try {
            await downloadAssetsExcel(
                rows,
                [statusText, category?.name, search ? `Arama: ${search}` : null].filter(Boolean).join(" · "),
            );
        } catch (error) {
            showNotice("error", `Excel hazırlanamadı: ${readableError(error)}`);
        } finally {
            setExporting(false);
        }
    }

    const toggleFilter = (f: Filter) => setFilter((prev) => (prev === f ? "all" : f));

    return (
        <div ref={rootRef} className="flex flex-col gap-2">
            {/* Başlık ve düğmeler (Görevlerim ölçülerinde) */}
            <header className="flex items-center justify-between gap-x-3">
                <h1 className="min-w-0 truncate text-base font-semibold tracking-tight sm:text-lg">Zimmet Yönetimi</h1>
                <div className="flex shrink-0 items-center gap-2">
                    <button
                        type="button"
                        onClick={() => void exportExcel()}
                        disabled={exporting || loading || !!loadError || rows.length === 0}
                        title="Listede görünen kayıtları Excel olarak indir"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {exporting ? (
                            <Loader2 className="size-3.5 animate-spin" aria-hidden />
                        ) : (
                            <Download className="size-3.5" aria-hidden />
                        )}
                        Excel
                    </button>
                    {canEdit && (
                        <button
                            type="button"
                            onClick={() => setDialog({ kind: "create" })}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                        >
                            <Plus className="size-3.5" aria-hidden /> Yeni Zimmet
                        </button>
                    )}
                </div>
            </header>

            {/* Özet kartları = durum filtresi */}
            <section aria-label="Özet" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                <StatCard
                    label="Zimmette"
                    hint="Personelde"
                    value={stats.ASSIGNED}
                    tone="bg-blue-500/10 text-blue-700 dark:text-blue-300"
                    icon={<User className="size-4" aria-hidden />}
                    active={filter === "ASSIGNED"}
                    loading={loading}
                    onClick={() => toggleFilter("ASSIGNED")}
                />
                <StatCard
                    label="Depoda"
                    hint="Kullanıma hazır"
                    value={stats.IN_STOCK}
                    tone="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    icon={<Package className="size-4" aria-hidden />}
                    active={filter === "IN_STOCK"}
                    loading={loading}
                    onClick={() => toggleFilter("IN_STOCK")}
                />
                <StatCard
                    label="Arızalı"
                    hint="Depoda bekliyor"
                    value={stats.FAULTY}
                    tone="bg-red-500/10 text-red-700 dark:text-red-300"
                    icon={<AlertTriangle className="size-4" aria-hidden />}
                    active={filter === "FAULTY"}
                    loading={loading}
                    onClick={() => toggleFilter("FAULTY")}
                />
                <StatCard
                    label="Serviste"
                    hint="Tamirde"
                    value={stats.IN_SERVICE}
                    tone="bg-orange-500/10 text-orange-700 dark:text-orange-300"
                    icon={<Wrench className="size-4" aria-hidden />}
                    active={filter === "IN_SERVICE"}
                    loading={loading}
                    onClick={() => toggleFilter("IN_SERVICE")}
                />
                <StatCard
                    label="Tutanağı eksik"
                    hint="Yüklenmeyi bekliyor"
                    value={stats.MISSING}
                    tone="bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    icon={<FileText className="size-4" aria-hidden />}
                    active={filter === "MISSING"}
                    loading={loading}
                    onClick={() => toggleFilter("MISSING")}
                />
            </section>

            {/* Liste */}
            <section className="flex min-w-0 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <div className="flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring/40 sm:h-8 sm:w-64">
                        <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
                        <label htmlFor="asset-search" className="sr-only">
                            Ara
                        </label>
                        <input
                            id="asset-search"
                            type="search"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Personel, cihaz, seri no, servis..."
                            className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle sm:text-xs"
                        />
                    </div>
                    <label className="sr-only" htmlFor="asset-category-filter">
                        Kategori
                    </label>
                    <select
                        id="asset-category-filter"
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value === "all" ? "all" : Number(e.target.value))}
                        className="h-8 min-w-0 max-w-full rounded-lg border border-input bg-background px-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                        <option value="all">Tüm kategoriler</option>
                        {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name} ({c.count})
                            </option>
                        ))}
                    </select>
                    <div className="flex flex-wrap items-center gap-1">
                        <button
                            type="button"
                            onClick={() => setFilter("all")}
                            aria-pressed={filter === "all"}
                            className={cn(
                                "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium",
                                filter === "all" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary",
                            )}
                        >
                            Tüm durumlar
                            <span className="rounded-full bg-background px-1.5 tabular-nums">{stats.all}</span>
                        </button>
                        {stats.DISPOSED > 0 && (
                            <button
                                type="button"
                                onClick={() => toggleFilter("DISPOSED")}
                                aria-pressed={filter === "DISPOSED"}
                                className={cn(
                                    "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium",
                                    filter === "DISPOSED" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary",
                                )}
                            >
                                <Trash2 className="size-3.5" aria-hidden /> İmha edilenler
                                <span className="rounded-full bg-background px-1.5 tabular-nums">{stats.DISPOSED}</span>
                            </button>
                        )}
                    </div>
                </div>

                <div className="overflow-hidden rounded-lg border border-border bg-card">
                    {loading ? (
                        <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                            <Loader2 className="size-4 animate-spin" aria-hidden /> Zimmet kayıtları yükleniyor...
                        </p>
                    ) : loadError ? (
                        <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center text-sm text-destructive">
                            <p>{loadError}</p>
                            <button
                                type="button"
                                onClick={() => void load()}
                                className="inline-flex h-9 items-center rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-secondary"
                            >
                                Tekrar dene
                            </button>
                        </div>
                    ) : rows.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
                            <Package className="size-6" aria-hidden />
                            {assets.length === 0 ? "Henüz kayıtlı cihaz yok." : "Aramanıza uygun kayıt bulunamadı."}
                        </div>
                    ) : (
                        // Kaydırma bu kutunun içinde: başlık satırı üstte sabit kalır
                        <div ref={tableBoxRef} style={{ maxHeight: tableBoxHeight }} className="relative overflow-auto overscroll-contain">
                            {/* table-fixed: işlemler sütunu dar ve sabit, kalan 6 sütun alanı eşit paylaşır.
                                İlk ve son sütunda kenarlardan biraz içeride durulur. */}
                            <table className="w-full min-w-[1000px] table-fixed border-collapse text-xs">
                                <thead>
                                    <tr>
                                        <Th className="pl-3">Kimde / Nerede</Th>
                                        <Th>Kategori</Th>
                                        <Th>Demirbaş</Th>
                                        <Th>Teslim Tarihi</Th>
                                        <Th>Durum</Th>
                                        <Th>Tutanak</Th>
                                        <Th className="w-[88px]">
                                            <span className="sr-only">İşlemler</span>
                                        </Th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((a) => {
                                        const where = whereText(a);
                                        const note = statusNote(a);
                                        const label = `${a.brand} ${a.model}`;
                                        // Demirbaşın yanında gösterilen ek bilgi: seri no ve/veya hat
                                        const extra = [a.serialNumber ? `SN ${a.serialNumber}` : null, a.phoneNumber ? phoneLineLabel(a) : null]
                                            .filter(Boolean)
                                            .join(" · ");
                                        return (
                                            <tr
                                                key={a.id}
                                                className={cn(
                                                    "border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/40",
                                                    a.status === "DISPOSED" && "text-muted-foreground",
                                                    selectedId === a.id && "bg-secondary",
                                                )}
                                            >
                                                {/* Kompakt satır: her hücre tek satır, sığmayan "..." ile kısalır */}
                                                <td className="py-0.5 pl-3 pr-2">
                                                    <div className="flex min-w-0 items-center gap-2" title={`${where.title} · ${where.sub}`}>
                                                        <WhereAvatar asset={a} />
                                                        <p className="min-w-0 truncate">
                                                            <span className="font-medium">{where.title}</span>
                                                            <span className="ml-1.5 text-[11px] text-muted-foreground">{where.sub}</span>
                                                        </p>
                                                    </div>
                                                </td>
                                                <td className="truncate px-2 py-0.5 text-muted-foreground" title={a.category.name}>
                                                    {a.category.name}
                                                </td>
                                                <td className="px-2 py-0.5">
                                                    <p className="truncate" title={extra ? `${label} · ${extra}` : label}>
                                                        <span className="font-medium">{label}</span>
                                                        {extra && <span className="ml-1.5 text-[11px] tabular-nums text-muted-foreground">{extra}</span>}
                                                    </p>
                                                </td>
                                                <td className="whitespace-nowrap px-2 py-0.5 tabular-nums">{dateLabel(a.assignedAt)}</td>
                                                <td className="px-2 py-0.5">
                                                    <div className="flex min-w-0 items-center gap-1.5" title={note ?? undefined}>
                                                        <StatusBadge status={a.status} />
                                                        {a.currentAssignment?.replacedAsset && (
                                                            <SwapBadge label={a.currentAssignment.replacedAsset.label} />
                                                        )}
                                                        {note && <span className="min-w-0 truncate text-[11px] text-muted-foreground">{note}</span>}
                                                    </div>
                                                </td>
                                                <td className="px-2 py-0.5">
                                                    <ReportCell
                                                        asset={a}
                                                        canEdit={canEdit}
                                                        busy={busyId === a.id}
                                                        onOpen={() => void openReport(a)}
                                                        onUpload={(f) => void uploadReport(a, f)}
                                                    />
                                                </td>
                                                <td className="py-0.5 pl-2 pr-3">
                                                    <div className="relative flex items-center justify-end gap-0.5">
                                                        <IconButton label="Detay ve geçmiş" onClick={() => setSelectedId(a.id)}>
                                                            <Eye className="size-4" aria-hidden />
                                                        </IconButton>
                                                        {canEdit && (
                                                            <IconButton
                                                                label="Diğer işlemler"
                                                                active={menu?.id === a.id}
                                                                onClick={(e) => toggleMenu(a.id, e)}
                                                            >
                                                                <MoreHorizontal className="size-4" aria-hidden />
                                                            </IconButton>
                                                        )}
                                                        {menu?.id === a.id && (
                                                            <RowMenu
                                                                status={a.status}
                                                                position={menu}
                                                                onClose={closeMenu}
                                                                onAction={(kind) => openAction(kind, a)}
                                                                onEdit={() => {
                                                                    setMenu(null);
                                                                    setDialog({ kind: "edit", asset: a });
                                                                }}
                                                            />
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {!loading && !loadError && rows.length > 0 && (
                        <div className="flex flex-wrap justify-between gap-2 border-t border-border px-3 py-1 text-[11px] text-muted-foreground">
                            <span className="tabular-nums">{rows.length} kayıt gösteriliyor</span>
                            <span>Son işleme göre, yeniden eskiye</span>
                        </div>
                    )}
                </div>
            </section>

            {/* Pencere açıkken panel arkada kalır; işlem bitince güncel hâliyle görünür */}
            {selectedId !== null && !dialog && !action && (
                <AssetDrawer
                    assetId={selectedId}
                    canEdit={canEdit}
                    refreshKey={drawerKey}
                    onClose={closeDrawer}
                    onAction={(kind, asset) => setAction({ kind, asset })}
                    onEdit={(asset) => setDialog({ kind: "edit", asset })}
                    onChanged={(message) => refresh(message)}
                    onError={(text) => showNotice("error", text)}
                />
            )}

            {action && (
                <AssetActionDialog kind={action.kind} asset={action.asset} onClose={closeAction} onDone={handleActionDone} />
            )}

            {dialog && (
                <AssetDialog
                    mode={dialog}
                    onClose={closeDialog}
                    onSaved={(message, _asset, warning) => {
                        setDialog(null);
                        refresh(message, warning);
                    }}
                />
            )}

            {/* Bildirim sağ altta, sayfanın akışında yer kaplamaz: tablo yüksekliği değişmez */}
            {notice && <NoticeToast key={notice.id} notice={notice} onClose={() => setNotice(null)} />}
        </div>
    );
}

/* ----------------------------- Bileşenler ----------------------------- */

function NoticeToast({ notice, onClose }: { notice: Notice; onClose: () => void }) {
    const Icon = notice.kind === "success" ? CircleCheck : CircleAlert;
    return (
        <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-50 w-[min(380px,calc(100vw-32px))]">
            <div
                role={notice.kind === "success" ? "status" : "alert"}
                className="pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-popover p-4 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2"
            >
                <Icon className={cn("mt-0.5 size-4 shrink-0", NOTICE_ICON_CLASS[notice.kind])} aria-hidden />
                <p className="min-w-0 flex-1 font-medium">{notice.text}</p>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Bildirimi kapat"
                    className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                    <X className="size-4" aria-hidden />
                </button>
            </div>
        </div>
    );
}

function Th({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <th
            scope="col"
            className={cn(
                // Sabit başlık: kaydırırken satırların üstünde kalır.
                // Alt çizgi gölgeyle verildi, çünkü sticky hücrede border kayıp gidiyor.
                "sticky top-0 z-10 bg-secondary px-2 py-1.5 text-left text-[10px] font-medium uppercase tracking-wide text-subtle shadow-[inset_0_-1px_0_var(--border)]",
                className,
            )}
        >
            {children}
        </th>
    );
}

/** Kişi kaydındaki kullanıcı id'si (varsa): avatar rehberinden fotoğrafı bulmak için */
function personId(person: object): number | undefined {
    const { id, userId } = person as { id?: unknown; userId?: unknown };
    if (typeof userId === "number") return userId;
    return typeof id === "number" ? id : undefined;
}

function WhereAvatar({ asset }: { asset: AssetListItem }) {
    const base = "flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold";
    if (asset.status === "ASSIGNED" && asset.holder) {
        // Personelin profil fotoğrafı, yoksa cinsiyet avatarı, o da yoksa baş harfleri
        return (
            <PersonAvatar
                person={{ id: personId(asset.holder), fullName: asset.holder.fullName }}
                className="size-6 bg-secondary text-[10px] text-foreground"
            />
        );
    }
    if (asset.status === "IN_SERVICE") {
        return (
            <span aria-hidden className={`${base} bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300`}>
                <Wrench className="size-3.5" />
            </span>
        );
    }
    if (asset.status === "DISPOSED") {
        return (
            <span aria-hidden className={`${base} bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`}>
                <Trash2 className="size-3.5" />
            </span>
        );
    }
    const tone: Record<"IN_STOCK" | "FAULTY", string> = {
        IN_STOCK: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
        FAULTY: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
    };
    return (
        <span aria-hidden className={`${base} ${tone[asset.status === "FAULTY" ? "FAULTY" : "IN_STOCK"]}`}>
            <Package className="size-3.5" />
        </span>
    );
}

function ReportCell({
    asset,
    canEdit,
    busy,
    onOpen,
    onUpload,
}: {
    asset: AssetListItem;
    canEdit: boolean;
    busy: boolean;
    onOpen: () => void;
    onUpload: (file: File | undefined) => void;
}) {
    const report = reportOf(asset);
    if (!report) return <span className="text-xs text-muted-foreground">—</span>;
    if (busy) return <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="İşleniyor" />;
    if (report.fileName) {
        return (
            <button
                type="button"
                onClick={onOpen}
                className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
                <FileText className="size-3.5" aria-hidden /> Görüntüle
            </button>
        );
    }
    if (canEdit) {
        return (
            <UploadButton
                label="Eksik · Yükle"
                onFile={onUpload}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-100 px-2 text-[11px] font-semibold leading-5 text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300"
            />
        );
    }
    return <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Eksik</Badge>;
}

/** Satırdaki "⋯" menüsü: duruma göre yapılabilecek işlemler */
function RowMenu({
    status,
    position,
    onClose,
    onAction,
    onEdit,
}: {
    status: AssetStatus;
    position: MenuState;
    onClose: () => void;
    onAction: (kind: AssetActionKind) => void;
    onEdit: () => void;
}) {
    const ref = useRef<HTMLDivElement>(null);

    // Dışarı tıklayınca ya da Esc ile kapanır
    useEffect(() => {
        function onDown(e: MouseEvent) {
            const target = e.target as Element;
            // Menüyü açan "⋯" butonuna tıklanırsa kapatma işini buton yapar
            if (target.closest?.('[aria-expanded="true"]')) return;
            if (ref.current && !ref.current.contains(target)) onClose();
        }
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        // Sayfa ya da tablo kayarsa menü butondan kopmasın diye kapanır
        function onScroll() {
            onClose();
        }
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onScroll);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
            window.removeEventListener("scroll", onScroll, true);
            window.removeEventListener("resize", onScroll);
        };
    }, [onClose]);

    const ITEMS: Record<AssetStatus, { kind: AssetActionKind; label: string }[]> = {
        ASSIGNED: [{ kind: "return", label: "İade al" }],
        IN_STOCK: [
            { kind: "assign", label: "Zimmetle" },
            { kind: "service", label: "Servise gönder" },
            { kind: "dispose", label: "İmha et" },
        ],
        FAULTY: [
            { kind: "service", label: "Servise gönder" },
            { kind: "dispose", label: "İmha et" },
        ],
        IN_SERVICE: [{ kind: "serviceReturn", label: "Servisten al" }],
        DISPOSED: [],
    };
    const items = ITEMS[status];

    const itemClass = "flex h-9 w-full items-center gap-2 rounded px-2.5 text-left text-sm hover:bg-secondary";

    return (
        <div
            ref={ref}
            role="menu"
            style={{ top: position.top, bottom: position.bottom, right: position.right }}
            className="fixed z-50 w-48 rounded-md border border-border bg-card p-1 text-left shadow-lg"
        >
            {items.map((item) => (
                <button
                    key={item.kind}
                    type="button"
                    role="menuitem"
                    className={item.kind === "dispose" ? `${itemClass} text-red-700 dark:text-red-400` : itemClass}
                    onClick={() => onAction(item.kind)}
                >
                    {item.label}
                </button>
            ))}
            {items.length > 0 && <div className="my-1 h-px bg-border" />}
            <button type="button" role="menuitem" className={itemClass} onClick={onEdit}>
                <Pencil className="size-3.5" aria-hidden /> Bilgileri düzenle
            </button>
        </div>
    );
}

/** Yalnızca ikon gösteren buton; üzerine gelince solunda kısa açıklama çıkar. */
function IconButton({
    label,
    active,
    onClick,
    children,
}: {
    label: string;
    active?: boolean;
    onClick: (e: ReactMouseEvent<HTMLButtonElement>) => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            aria-expanded={active}
            className={cn(
                "group relative inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active && "bg-secondary text-foreground",
            )}
        >
            {children}
            <span
                aria-hidden
                className="pointer-events-none absolute right-full top-1/2 z-10 mr-1.5 -translate-y-1/2 whitespace-nowrap rounded bg-foreground px-2 py-1 text-xs font-medium text-background opacity-0 shadow transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            >
                {label}
            </span>
        </button>
    );
}

function StatCard({
    label,
    hint,
    value,
    tone,
    icon,
    active,
    loading,
    onClick,
}: {
    label: string;
    hint: string;
    value: number;
    tone: string;
    icon: ReactNode;
    active: boolean;
    loading: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            title={hint}
            className={cn(
                "flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left transition hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "border-teal-500 ring-1 ring-teal-500/40" : "border-border",
            )}
        >
            <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", tone)}>{icon}</span>
            <span className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                <span className="truncate text-xs text-muted-foreground">{label}</span>
                <span className="text-lg font-semibold tabular-nums">{loading ? "…" : value}</span>
            </span>
        </button>
    );
}
