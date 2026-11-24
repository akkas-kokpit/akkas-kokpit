"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import {
    AlertTriangle,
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
import { useSessionUser } from "@/components/auth/route-guard";

import { AssetActionDialog, type AssetActionKind } from "@/app/(dashboard)/_components/assets/asset-action-dialog";
import { AssetDialog, type AssetDialogMode } from "@/app/(dashboard)/_components/assets/asset-dialog";
import { AssetDrawer } from "@/app/(dashboard)/_components/assets/asset-drawer";
import {
    Badge,
    STATUS_TEXT_CLASS,
    StatusBadge,
    SwapBadge,
    UploadButton,
    dateLabel,
    daysSince,
    initials,
    openAssetReport,
    readableError,
} from "@/app/(dashboard)/_components/assets/asset-ui";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

/** Özet kartları aynı zamanda filtre. İmha edilenler "Tümü"nde görünmez, ayrı filtrede. */
type Filter = "all" | "ASSIGNED" | "IN_STOCK" | "FAULTY" | "IN_SERVICE" | "MISSING" | "DISPOSED";

type Notice = { kind: "success" | "error" | "warning"; text: string };

/** Açık "⋯" menüsü: hangi satır ve ekrandaki konumu (tablo kaymasın diye sabit konumda açılır) */
type MenuState = { id: number; right: number; top?: number; bottom?: number };

const NOTICE_CLASS: Record<Notice["kind"], string> = {
    success: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
    warning: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
    error: "border-destructive/40 bg-destructive/5 text-destructive",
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
    const [busyId, setBusyId] = useState<number | null>(null);

    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<Filter>("all");
    const [categoryId, setCategoryId] = useState<number | "all">("all");

    const [dialog, setDialog] = useState<AssetDialogMode | null>(null);
    const [action, setAction] = useState<{ kind: AssetActionKind; asset: AssetListItem } | null>(null);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [drawerKey, setDrawerKey] = useState(0);
    const [menu, setMenu] = useState<MenuState | null>(null);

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

    // Başarı mesajı birkaç saniye sonra kaybolur; hata ve uyarılar kapatılana kadar kalır
    useEffect(() => {
        if (notice?.kind !== "success") return;
        const t = window.setTimeout(() => setNotice(null), 4000);
        return () => window.clearTimeout(t);
    }, [notice]);

    /** Bir işlem bitti: mesaj göster, listeyi ve açık paneli yenile */
    const refresh = useCallback(
        (message: string, warning?: string) => {
            setNotice(warning ? { kind: "warning", text: `${message} ${warning}` } : { kind: "success", text: message });
            setDrawerKey((k) => k + 1);
            void load();
        },
        [load],
    );

    const closeDialog = useCallback(() => setDialog(null), []);
    const closeAction = useCallback(() => setAction(null), []);
    const closeDrawer = useCallback(() => setSelectedId(null), []);

    const closeMenu = useCallback(() => setMenu(null), []);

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
            setNotice({ kind: "error", text: `Tutanak açılamadı: ${readableError(error)}` });
        } finally {
            setBusyId(null);
        }
    }

    async function uploadReport(a: AssetListItem, file: File | undefined) {
        const report = reportOf(a);
        if (!file || !report) return;
        if (file.size > DOCUMENT_MAX_SIZE) {
            setNotice({ kind: "error", text: "Dosya 10 MB'tan büyük olamaz." });
            return;
        }
        setBusyId(a.id);
        try {
            await uploadAssetEventReport(a.id, report.eventId, file);
            refresh(`${report.name} yüklendi.`);
        } catch (error) {
            setNotice({ kind: "error", text: `Tutanak yüklenemedi: ${readableError(error)}` });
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
                    // Numara hem "0532 123 45 67" hem "5321234567" biçiminde aranabilsin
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

    const toggleFilter = (f: Filter) => setFilter((prev) => (prev === f ? "all" : f));

    return (
        <div className="space-y-4 p-4 sm:p-6">
            {/* Başlık */}
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl font-semibold">Zimmet Yönetimi</h1>
                    <p className="text-sm text-muted-foreground">
                        Demirbaşların kimde, nerede ve hangi durumda olduğunu takip edin
                    </p>
                </div>
                {canEdit && (
                    <button
                        type="button"
                        onClick={() => setDialog({ kind: "create" })}
                        className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                    >
                        <Plus className="size-4" aria-hidden /> Yeni Zimmet
                    </button>
                )}
            </div>

            {/* Özet kartları = durum filtresi */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                <StatCard
                    label="Zimmette"
                    hint="personelde"
                    value={stats.ASSIGNED}
                    tone={STATUS_TEXT_CLASS.ASSIGNED}
                    icon={<User className="size-4" aria-hidden />}
                    active={filter === "ASSIGNED"}
                    loading={loading}
                    onClick={() => toggleFilter("ASSIGNED")}
                />
                <StatCard
                    label="Depoda"
                    hint="kullanıma hazır"
                    value={stats.IN_STOCK}
                    tone={STATUS_TEXT_CLASS.IN_STOCK}
                    icon={<Package className="size-4" aria-hidden />}
                    active={filter === "IN_STOCK"}
                    loading={loading}
                    onClick={() => toggleFilter("IN_STOCK")}
                />
                <StatCard
                    label="Arızalı"
                    hint="depoda bekliyor"
                    value={stats.FAULTY}
                    tone={STATUS_TEXT_CLASS.FAULTY}
                    icon={<AlertTriangle className="size-4" aria-hidden />}
                    active={filter === "FAULTY"}
                    loading={loading}
                    onClick={() => toggleFilter("FAULTY")}
                />
                <StatCard
                    label="Serviste"
                    hint="tamirde"
                    value={stats.IN_SERVICE}
                    tone={STATUS_TEXT_CLASS.IN_SERVICE}
                    icon={<Wrench className="size-4" aria-hidden />}
                    active={filter === "IN_SERVICE"}
                    loading={loading}
                    onClick={() => toggleFilter("IN_SERVICE")}
                />
                <StatCard
                    label="Tutanağı Eksik"
                    hint="yüklenmeyi bekliyor"
                    value={stats.MISSING}
                    tone="text-amber-700 dark:text-amber-400"
                    icon={<FileText className="size-4" aria-hidden />}
                    active={filter === "MISSING"}
                    loading={loading}
                    onClick={() => toggleFilter("MISSING")}
                />
            </div>

            {notice && (
                <div role={notice.kind === "success" ? "status" : "alert"} className={`flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-sm ${NOTICE_CLASS[notice.kind]}`}>
                    <span>{notice.text}</span>
                    <button type="button" aria-label="Mesajı kapat" onClick={() => setNotice(null)} className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100">
                        <X className="size-4" />
                    </button>
                </div>
            )}

            {/* Liste */}
            <section className="rounded-lg border border-border bg-card">
                <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5">
                    <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-input bg-background px-3 focus-within:ring-2 focus-within:ring-ring sm:max-w-sm">
                        <Search className="size-4 text-muted-foreground" aria-hidden />
                        <span className="sr-only">Ara</span>
                        <input
                            type="search"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Personel, cihaz, seri no, servis..."
                            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                        />
                    </label>
                    <label className="sr-only" htmlFor="asset-category-filter">Kategori</label>
                    <select
                        id="asset-category-filter"
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value === "all" ? "all" : Number(e.target.value))}
                        className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <option value="all">Tüm kategoriler</option>
                        {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name} ({c.count})
                            </option>
                        ))}
                    </select>
                    <button
                        type="button"
                        onClick={() => setFilter("all")}
                        aria-pressed={filter === "all"}
                        className={`inline-flex h-8 items-center gap-2 rounded-full px-3 text-xs font-semibold ${filter === "all" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary"}`}
                    >
                        Tüm durumlar
                        <span className="rounded-full bg-background px-1.5 tabular-nums">{stats.all}</span>
                    </button>
                    {stats.DISPOSED > 0 && (
                        <button
                            type="button"
                            onClick={() => toggleFilter("DISPOSED")}
                            aria-pressed={filter === "DISPOSED"}
                            className={`inline-flex h-8 items-center gap-2 rounded-full px-3 text-xs font-semibold ${filter === "DISPOSED" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary"}`}
                        >
                            <Trash2 className="size-3.5" aria-hidden /> İmha edilenler
                            <span className="rounded-full bg-background px-1.5 tabular-nums">{stats.DISPOSED}</span>
                        </button>
                    )}
                </div>

                {loading ? (
                    <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" aria-hidden /> Zimmet kayıtları yükleniyor...
                    </p>
                ) : loadError ? (
                    <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center text-sm text-destructive">
                        <p>{loadError}</p>
                        <button type="button" onClick={() => void load()} className="inline-flex h-9 items-center rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-secondary">
                            Tekrar dene
                        </button>
                    </div>
                ) : rows.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
                        <Package className="size-6" aria-hidden />
                        {assets.length === 0 ? "Henüz kayıtlı cihaz yok." : "Aramanıza uygun kayıt bulunamadı."}
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1040px] text-sm">
                            <thead>
                                <tr className="whitespace-nowrap bg-secondary/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                                    <th className="px-3 py-1.5 font-semibold">Kimde / Nerede</th>
                                    <th className="px-3 py-1.5 font-semibold">Kategori</th>
                                    <th className="px-3 py-1.5 font-semibold">Demirbaş</th>
                                    <th className="px-3 py-1.5 font-semibold">Teslim Tarihi</th>
                                    <th className="px-3 py-1.5 font-semibold">Durum</th>
                                    <th className="px-3 py-1.5 font-semibold">Tutanak</th>
                                    <th className="w-20 px-2 py-1.5">
                                        <span className="sr-only">İşlemler</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((a) => {
                                    const where = whereText(a);
                                    const note = statusNote(a);
                                    const label = `${a.brand} ${a.model}`;
                                    return (
                                        <tr key={a.id} className={`border-t border-border hover:bg-secondary/40 ${a.status === "DISPOSED" ? "text-muted-foreground" : ""}`}>
                                            <td className="px-3 py-2">
                                                <div className="flex items-center gap-2.5">
                                                    <WhereAvatar asset={a} />
                                                    <div className="min-w-0">
                                                        <p className="truncate font-medium">{where.title}</p>
                                                        <p className="truncate text-xs text-muted-foreground">{where.sub}</p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">{a.category.name}</td>
                                            <td className="px-3 py-2">
                                                <p className="font-medium">{label}</p>
                                                {a.serialNumber && (
                                                    <p className="font-mono text-[11px] text-muted-foreground">SN {a.serialNumber}</p>
                                                )}
                                                {a.phoneNumber && (
                                                    <p className="text-[11px] tabular-nums text-muted-foreground">
                                                        {phoneLineLabel(a)}
                                                    </p>
                                                )}
                                            </td>
                                            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{dateLabel(a.assignedAt)}</td>
                                            <td className="px-3 py-2">
                                                <div className="flex flex-wrap items-center gap-1">
                                                    <StatusBadge status={a.status} />
                                                    {a.currentAssignment?.replacedAsset && <SwapBadge label={a.currentAssignment.replacedAsset.label} />}
                                                </div>
                                                {note && <p className="mt-0.5 text-[11px] text-muted-foreground">{note}</p>}
                                            </td>
                                            <td className="px-3 py-2">
                                                <ReportCell
                                                    asset={a}
                                                    canEdit={canEdit}
                                                    busy={busyId === a.id}
                                                    onOpen={() => void openReport(a)}
                                                    onUpload={(f) => void uploadReport(a, f)}
                                                />
                                            </td>
                                            <td className="px-2 py-1 text-right">
                                                <div className="relative inline-flex items-center gap-0.5">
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
                    <div className="flex flex-wrap justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                        <span>{rows.length} kayıt gösteriliyor</span>
                        <span>Son işleme göre, yeniden eskiye</span>
                    </div>
                )}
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
                    onError={(text) => setNotice({ kind: "error", text })}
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
        </div>
    );
}

/* ----------------------------- Bileşenler ----------------------------- */

function WhereAvatar({ asset }: { asset: AssetListItem }) {
    const base = "flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold";
    if (asset.status === "ASSIGNED" && asset.holder) {
        return (
            <span aria-hidden className={`${base} bg-secondary text-foreground`}>
                {initials(asset.holder.fullName)}
            </span>
        );
    }
    if (asset.status === "IN_SERVICE") {
        return (
            <span aria-hidden className={`${base} bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300`}>
                <Wrench className="size-4" />
            </span>
        );
    }
    if (asset.status === "DISPOSED") {
        return (
            <span aria-hidden className={`${base} bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`}>
                <Trash2 className="size-4" />
            </span>
        );
    }
    const tone: Record<"IN_STOCK" | "FAULTY", string> = {
        IN_STOCK: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
        FAULTY: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
    };
    return (
        <span aria-hidden className={`${base} ${tone[asset.status === "FAULTY" ? "FAULTY" : "IN_STOCK"]}`}>
            <Package className="size-4" />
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
            <button type="button" onClick={onOpen} className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-blue-700 hover:underline dark:text-blue-400">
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
            className={`group relative inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "bg-secondary text-foreground" : ""}`}
        >
            {children}
            <span aria-hidden className="pointer-events-none absolute right-full top-1/2 z-10 mr-1.5 -translate-y-1/2 whitespace-nowrap rounded bg-foreground px-2 py-1 text-xs font-medium text-background opacity-0 shadow transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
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
            className={`flex flex-col gap-1.5 rounded-lg border bg-card px-4 py-3 text-left transition-colors hover:bg-secondary/40 ${active ? "border-primary ring-1 ring-primary" : "border-border"}`}
        >
            <span className="flex w-full items-center justify-between gap-2">
                <span className="text-sm text-muted-foreground">{label}</span>
                <span className={tone}>{icon}</span>
            </span>
            <span className="flex items-baseline gap-2">
                <span className={`text-xl font-semibold tabular-nums ${tone}`}>{loading ? "—" : value}</span>
                <span className="truncate text-xs text-muted-foreground">{hint}</span>
            </span>
        </button>
    );
}