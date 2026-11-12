"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Eye, FileText, Loader2, Package, Pencil, Plus, Search, Upload, X } from "lucide-react";

import {
    ASSET_CATEGORIES,
    ASSET_CATEGORY_LABELS,
    DOCUMENT_ACCEPT,
    assetCategoryLabel,
    DOCUMENT_MAX_SIZE,
    fetchAllPersonnelAssets,
    fetchPersonnelAssetReport,
    uploadPersonnelAssetReport,
    type AssetCategory,
    type PersonnelAssetWithPerson,
} from "@/lib/personnel";
import { useSessionUser } from "@/components/auth/route-guard";

import { AssetDialog, type AssetDialogMode } from "@/app/(dashboard)/_components/assets/asset-dialog";
import { AssetDrawer } from "@/app/(dashboard)/_components/assets/asset-drawer";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

type Filter = "all" | "active" | "returned" | "missing" | "fault";

const FILTERS: { id: Filter; label: string }[] = [
    { id: "all", label: "Tümü" },
    { id: "active", label: "Zimmette" },
    { id: "returned", label: "İade Edilen" },
    { id: "missing", label: "Tutanağı Eksik" },
    { id: "fault", label: "Arızalı" },
];

type Notice = { kind: "success" | "error" | "warning"; text: string };

/* ----------------------------- Yardımcılar ----------------------------- */

/** "2026-11-04" → "04.11.2026" */
function dateLabel(value: string | null): string {
    if (!value) return "—";
    const [year, month, day] = value.slice(0, 10).split("-");
    return `${day}.${month}.${year}`;
}

function readableError(error: unknown): string {
    return error instanceof Error ? error.message : "İşlem tamamlanamadı.";
}

function personName(a: PersonnelAssetWithPerson): string {
    return a.person?.fullName || "Bilinmeyen personel";
}

function initials(a: PersonnelAssetWithPerson): string {
    const parts = (a.person?.fullName ?? "").split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    const first = parts[0][0] ?? "";
    const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
    return `${first}${last}`.toLocaleUpperCase("tr");
}

function matchesFilter(a: PersonnelAssetWithPerson, filter: Filter): boolean {
    switch (filter) {
        case "active":
            return !a.returnedAt;
        case "returned":
            return !!a.returnedAt;
        case "missing":
            return !a.reportFileName;
        case "fault":
            return a.hasFault;
        default:
            return true;
    }
}

const NOTICE_CLASS: Record<Notice["kind"], string> = {
    success: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
    warning: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
    error: "border-destructive/40 bg-destructive/5 text-destructive",
};

/* -------------------------------- Sayfa -------------------------------- */

/** Demirbaş Yönetimi → Zimmet ekranı */
export function AssetsScreen() {
    const [assets, setAssets] = useState<PersonnelAssetWithPerson[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);
    const [busyReportId, setBusyReportId] = useState<number | null>(null);
    const [dialog, setDialog] = useState<AssetDialogMode | null>(null);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<Filter>("all");
    const [category, setCategory] = useState<AssetCategory | "all">("all");
    // Düzenleme butonları yalnızca "assets:edit" iznine sahip kişilere görünür; backend de kontrol eder.
    const user = useSessionUser();
    const canEdit = hasPermission(user, "assets:edit");

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            setAssets(await fetchAllPersonnelAssets());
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

    const closeDialog = useCallback(() => setDialog(null), []);
    const closeDrawer = useCallback(() => setSelectedId(null), []);

    // Panel her zaman listedeki güncel kaydı gösterir (kaydettikten sonra yenilenen veri)
    const selected = useMemo(
        () => assets.find((a) => a.id === selectedId) ?? null,
        [assets, selectedId],
    );
    const selectedOthers = useMemo(
        () => (selected ? assets.filter((a) => a.userId === selected.userId && a.id !== selected.id) : []),
        [assets, selected],
    );

    function handleDrawerChanged(message: string) {
        setNotice({ kind: "success", text: message });
        void load();
    }

    function handleSaved(message: string, warning?: string) {
        setDialog(null);
        setNotice(warning ? { kind: "warning", text: `${message} ${warning}` } : { kind: "success", text: message });
        void load();
    }

    /** Giriş Bearer token ile yapıldığı için tutanak düz linkle açılamaz; blob olarak alınır. */
    async function openReport(asset: PersonnelAssetWithPerson) {
        setBusyReportId(asset.id);
        try {
            const blob = await fetchPersonnelAssetReport(asset.userId, asset.id);
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            if (blob.type === "application/pdf" || blob.type.startsWith("image/")) {
                link.target = "_blank";
                link.rel = "noopener noreferrer";
            } else {
                link.download = asset.reportFileName ?? "zimmet-tutanagi";
            }
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (error) {
            setNotice({ kind: "error", text: `Tutanak açılamadı: ${readableError(error)}` });
        } finally {
            setBusyReportId(null);
        }
    }

    async function uploadReport(asset: PersonnelAssetWithPerson, file: File | undefined) {
        if (!file) return;
        if (file.size > DOCUMENT_MAX_SIZE) {
            setNotice({ kind: "error", text: "Dosya 10 MB'tan büyük olamaz." });
            return;
        }
        setBusyReportId(asset.id);
        try {
            await uploadPersonnelAssetReport(asset.userId, asset.id, file);
            setNotice({ kind: "success", text: "Zimmet tutanağı yüklendi." });
            await load();
        } catch (error) {
            setNotice({ kind: "error", text: `Tutanak yüklenemedi: ${readableError(error)}` });
        } finally {
            setBusyReportId(null);
        }
    }

    const stats = useMemo(
        () => ({
            total: assets.length,
            active: assets.filter((a) => !a.returnedAt).length,
            returned: assets.filter((a) => !!a.returnedAt).length,
            missing: assets.filter((a) => !a.reportFileName).length,
        }),
        [assets],
    );

    const rows = useMemo(() => {
        const q = query.trim().toLocaleLowerCase("tr");
        return assets.filter((a) => {
            if (!matchesFilter(a, filter)) return false;
            if (category !== "all" && a.category !== category) return false;
            if (!q) return true;
            const haystack = `${personName(a)} ${ASSET_CATEGORY_LABELS[a.category]} ${a.categoryOther ?? ""} ${a.pcBrand} ${a.pcModel} ${a.specifications ?? ""}`;
            return haystack.toLocaleLowerCase("tr").includes(q);
        });
    }, [assets, query, filter, category]);

    /** Açılır listede her kategorinin yanında kaç kayıt olduğu görünür */
    const categoryCounts = useMemo(() => {
        const counts = new Map<AssetCategory, number>();
        for (const a of assets) counts.set(a.category, (counts.get(a.category) ?? 0) + 1);
        return counts;
    }, [assets]);

    return (
        <div className="space-y-4 p-4 sm:p-6">
            {/* Başlık */}
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl font-semibold">Zimmet Yönetimi</h1>
                    <p className="text-sm text-muted-foreground">
                        Personellere teslim edilen demirbaşların takibi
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

            {/* Özet kartları */}
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <StatCard label="Toplam Zimmet" value={stats.total} loading={loading} />
                <StatCard label="Zimmette" value={stats.active} loading={loading} tone="text-blue-700 dark:text-blue-400" />
                <StatCard label="İade Edilen" value={stats.returned} loading={loading} />
                <StatCard label="Tutanağı Eksik" value={stats.missing} loading={loading} tone="text-amber-700 dark:text-amber-400" />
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
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5">
                    <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                        <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-input bg-background px-3 focus-within:ring-2 focus-within:ring-ring sm:w-80 sm:flex-none">
                            <Search className="size-4 text-muted-foreground" aria-hidden />
                            <span className="sr-only">Personel veya demirbaş ara</span>
                            <input
                                type="search"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Personel, marka, model, seri no..."
                                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                            />
                        </label>
                        <label className="sr-only" htmlFor="asset-category-filter">Kategori</label>
                        <select
                            id="asset-category-filter"
                            value={category}
                            onChange={(e) => setCategory(e.target.value as AssetCategory | "all")}
                            className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <option value="all">Tüm kategoriler</option>
                            {ASSET_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                    {ASSET_CATEGORY_LABELS[c]} ({categoryCounts.get(c) ?? 0})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div role="group" aria-label="Durum filtresi" className="flex flex-wrap gap-1 rounded-md bg-secondary p-1">
                        {FILTERS.map((f) => (
                            <button
                                key={f.id}
                                type="button"
                                aria-pressed={filter === f.id}
                                onClick={() => setFilter(f.id)}
                                className={
                                    filter === f.id
                                        ? "h-7 rounded px-2.5 text-xs font-semibold bg-background text-foreground shadow-sm"
                                        : "h-7 rounded px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                                }
                            >
                                {f.label}
                            </button>
                        ))}
                    </div>
                </div>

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
                        {assets.length === 0
                            ? "Henüz zimmet kaydı bulunmuyor."
                            : "Aramanıza uygun zimmet kaydı bulunamadı."}
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1040px] text-sm">
                            <thead>
                                <tr className="whitespace-nowrap bg-secondary/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                                    <th className="px-3 py-1.5 font-semibold">Personel</th>
                                    <th className="px-3 py-1.5 font-semibold">Kategori</th>
                                    <th className="px-3 py-1.5 font-semibold">Demirbaş</th>
                                    <th className="px-3 py-1.5 font-semibold">Teslim Tarihi</th>
                                    <th className="px-3 py-1.5 font-semibold">İade Tarihi</th>
                                    <th className="px-3 py-1.5 font-semibold">Durum</th>
                                    <th className="px-3 py-1.5 font-semibold">Tutanak</th>
                                    <th className="w-16 px-2 py-1.5">
                                        <span className="sr-only">İşlemler</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((a) => (
                                    <tr key={a.id} className="h-9 border-t border-border hover:bg-secondary/40">
                                        <td className="px-3 py-1">
                                            <div className="flex items-center gap-2">
                                                <div aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[9px] font-semibold">
                                                    {initials(a)}
                                                </div>
                                                <span className="whitespace-nowrap font-medium">{personName(a)}</span>
                                            </div>
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-1 text-xs text-muted-foreground">
                                            {assetCategoryLabel(a)}
                                        </td>
                                        <td className="px-3 py-1">
                                            <div className="flex max-w-sm items-baseline gap-1.5">
                                                <span className="shrink-0 font-medium">{a.pcBrand} {a.pcModel}</span>
                                                {a.specifications && (
                                                    <span className="truncate text-xs text-muted-foreground" title={a.specifications}>
                                                        · {a.specifications}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-1 tabular-nums">{dateLabel(a.receivedAt)}</td>
                                        <td className="whitespace-nowrap px-3 py-1 tabular-nums">{dateLabel(a.returnedAt)}</td>
                                        <td className="px-3 py-1">
                                            <div className="flex gap-1">
                                                {a.returnedAt ? (
                                                    <Badge className="bg-secondary text-foreground">İade edildi</Badge>
                                                ) : (
                                                    <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                                                        <span aria-hidden className="size-1.5 rounded-full bg-blue-600" />
                                                        Zimmette
                                                    </Badge>
                                                )}
                                                {a.hasFault && (
                                                    <Badge className="bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">Arızalı</Badge>
                                                )}
                                                {a.isChanged && (
                                                    <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300" title={a.changeReason ?? undefined}>
                                                        Değiştirildi
                                                    </Badge>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-3 py-1">
                                            {busyReportId === a.id ? (
                                                <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="İşleniyor" />
                                            ) : a.reportFileName ? (
                                                <button
                                                    type="button"
                                                    onClick={() => void openReport(a)}
                                                    className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                                                >
                                                    <FileText className="size-3.5" aria-hidden /> Görüntüle
                                                </button>
                                            ) : canEdit ? (
                                                <label className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-amber-100 px-2 text-[11px] font-semibold leading-5 text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300">
                                                    <Upload className="size-3" aria-hidden /> Eksik · Yükle
                                                    <input
                                                        type="file"
                                                        className="sr-only"
                                                        accept={DOCUMENT_ACCEPT}
                                                        onChange={(e) => {
                                                            void uploadReport(a, e.target.files?.[0]);
                                                            e.target.value = "";
                                                        }}
                                                    />
                                                </label>
                                            ) : (
                                                <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Eksik</Badge>
                                            )}
                                        </td>
                                        <td className="px-2 py-0.5 text-right">
                                            <div className="inline-flex items-center gap-0.5">
                                                {canEdit && (
                                                    <IconButton
                                                        label="Düzenle"
                                                        ariaLabel={`${personName(a)} – ${a.pcBrand} ${a.pcModel} düzenle`}
                                                        onClick={() => setDialog({ kind: "edit", asset: a })}
                                                    >
                                                        <Pencil className="size-3.5" aria-hidden />
                                                    </IconButton>
                                                )}
                                                <IconButton
                                                    label="Detay"
                                                    ariaLabel={`${personName(a)} – ${a.pcBrand} ${a.pcModel} detayı`}
                                                    onClick={() => setSelectedId(a.id)}
                                                >
                                                    <Eye className="size-4" aria-hidden />
                                                </IconButton>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {!loading && !loadError && rows.length > 0 && (
                    <div className="flex flex-wrap justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                        <span>{rows.length} kayıt gösteriliyor</span>
                        <span>Teslim tarihine göre, yeniden eskiye</span>
                    </div>
                )}
            </section>

            {/* Düzenleme penceresi açıkken panel gizlenir; pencere kapanınca güncel haliyle geri gelir */}
            {selected && !dialog && (
                <AssetDrawer
                    key={selected.id}
                    asset={selected}
                    otherAssets={selectedOthers}
                    canEdit={canEdit}
                    reportBusy={busyReportId === selected.id}
                    onClose={closeDrawer}
                    onSelect={setSelectedId}
                    onEdit={(asset) => setDialog({ kind: "edit", asset })}
                    onOpenReport={(asset) => void openReport(asset)}
                    onUploadReport={(asset, file) => void uploadReport(asset, file)}
                    onChanged={handleDrawerChanged}
                />
            )}

            {dialog && <AssetDialog mode={dialog} onClose={closeDialog} onSaved={handleSaved} />}
        </div>
    );
}

/* ----------------------------- Bileşenler ----------------------------- */

/** Yalnızca ikon gösteren buton; üzerine gelince solunda kısa açıklama çıkar. */
function IconButton({
    label,
    ariaLabel,
    onClick,
    children,
}: {
    label: string;
    ariaLabel: string;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={ariaLabel}
            className="group relative inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
    value,
    loading,
    tone = "text-foreground",
}: {
    label: string;
    value: number;
    loading: boolean;
    tone?: string;
}) {
    return (
        <div className="flex items-baseline justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className={`text-xl font-semibold tabular-nums ${tone}`}>{loading ? "—" : value}</p>
        </div>
    );
}

function Badge({ children, className, title }: { children: ReactNode; className: string; title?: string }) {
    return (
        <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-semibold leading-5 ${className}`}>
            {children}
        </span>
    );
}