"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { FileText, Laptop, Loader2, Plus } from "lucide-react";

import {
    DOCUMENT_MAX_SIZE,
    fetchAsset,
    fetchPersonAssets,
    uploadAssetEventReport,
    type AssetDetail,
    type AssetRef,
    type PersonAssetPeriod,
} from "@/lib/personnel";

import { AssetActionDialog } from "@/app/(dashboard)/_components/assets/asset-action-dialog";
import { AssetDialog, type AssetDialogMode } from "@/app/(dashboard)/_components/assets/asset-dialog";
import {
    Badge,
    StatusBadge,
    SwapBadge,
    UploadButton,
    buttonClass,
    dateLabel,
    openAssetReport,
    readableError,
} from "@/app/(dashboard)/_components/assets/asset-ui";

type Notify = (message: { kind: "success" | "error"; title: string; description?: string }) => void;

type Props = {
    userId: number;
    /** Kart başlığında görünen ad (Yeni zimmet penceresinde gösterilir) */
    userName?: string;
    canEdit: boolean;
    onNotify: Notify;
};

/**
 * Kişi kartı → Zimmetler: kişinin üzerindeki cihazlar ve daha önce
 * kullanıp iade ettikleri. Yeni zimmet, iade ve tutanak işlemleri buradan da yapılır.
 */
export function AssetSection({ userId, userName, canEdit, onNotify }: Props) {
    const [periods, setPeriods] = useState<PersonAssetPeriod[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busyKey, setBusyKey] = useState<string | null>(null);

    const [dialog, setDialog] = useState<AssetDialogMode | null>(null);
    const [returning, setReturning] = useState<AssetDetail | null>(null);

    const load = useCallback(async () => {
        setLoadError(null);
        try {
            setPeriods(await fetchPersonAssets(userId));
        } catch (error) {
            setLoadError(readableError(error));
        } finally {
            setLoading(false);
        }
    }, [userId]);

    useEffect(() => {
        void load();
    }, [load]);

    const closeDialog = useCallback(() => setDialog(null), []);
    const closeReturn = useCallback(() => setReturning(null), []);

    /** İade ve düzenleme için cihazın güncel hâli gerekir */
    async function withAsset(assetId: number, key: string, run: (asset: AssetDetail) => void) {
        setBusyKey(key);
        try {
            run(await fetchAsset(assetId));
        } catch (error) {
            onNotify({ kind: "error", title: "Cihaz bilgisi alınamadı.", description: readableError(error) });
        } finally {
            setBusyKey(null);
        }
    }

    async function upload(assetId: number, eventId: number, file: File | undefined, title: string) {
        if (!file) return;
        if (file.size > DOCUMENT_MAX_SIZE) {
            onNotify({ kind: "error", title: "Dosya 10 MB'tan büyük olamaz." });
            return;
        }
        setBusyKey(`report-${eventId}`);
        try {
            await uploadAssetEventReport(assetId, eventId, file);
            onNotify({ kind: "success", title });
            await load();
        } catch (error) {
            onNotify({ kind: "error", title: "Tutanak yüklenemedi.", description: readableError(error) });
        } finally {
            setBusyKey(null);
        }
    }

    async function open(assetId: number, eventId: number, fileName: string | null) {
        setBusyKey(`report-${eventId}`);
        try {
            await openAssetReport(assetId, eventId, fileName);
        } catch (error) {
            onNotify({ kind: "error", title: "Tutanak açılamadı.", description: readableError(error) });
        } finally {
            setBusyKey(null);
        }
    }

    const current = periods.filter((p) => p.isCurrent);
    const past = periods.filter((p) => !p.isCurrent);

    return (
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <Laptop className="size-5 text-muted-foreground" aria-hidden />
                    <div>
                        <h3 className="text-sm font-semibold">Zimmetler</h3>
                        <p className="text-xs text-muted-foreground">Üzerindeki cihazlar ve geçmiş zimmet kayıtları</p>
                    </div>
                </div>
                {canEdit && (
                    <button
                        type="button"
                        className={buttonClass}
                        onClick={() => setDialog({ kind: "create", userId, userName })}
                    >
                        <Plus className="size-4" aria-hidden /> Yeni zimmet ekle
                    </button>
                )}
            </div>

            {loading ? (
                <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden /> Zimmet kayıtları yükleniyor...
                </p>
            ) : loadError ? (
                <div role="alert" className="space-y-2 text-sm text-destructive">
                    <p>{loadError}</p>
                    <button type="button" className={buttonClass} onClick={() => void load()}>
                        Tekrar dene
                    </button>
                </div>
            ) : periods.length === 0 ? (
                <div className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    Henüz zimmet kaydı bulunmuyor.
                </div>
            ) : (
                <div className="space-y-5">
                    {current.length > 0 && (
                        <PeriodGroup title={`Üzerindekiler (${current.length})`}>
                            {current.map((p) => (
                                <PeriodCard
                                    key={p.assignment.eventId}
                                    period={p}
                                    canEdit={canEdit}
                                    busyKey={busyKey}
                                    onReturn={() => void withAsset(p.asset.id, `return-${p.asset.id}`, setReturning)}
                                    onEdit={() =>
                                        void withAsset(p.asset.id, `edit-${p.asset.id}`, (asset) => setDialog({ kind: "edit", asset }))
                                    }
                                    onOpen={open}
                                    onUpload={upload}
                                />
                            ))}
                        </PeriodGroup>
                    )}
                    {past.length > 0 && (
                        <PeriodGroup title={`Geçmiş zimmetler (${past.length})`}>
                            {past.map((p) => (
                                <PeriodCard
                                    key={p.assignment.eventId}
                                    period={p}
                                    canEdit={canEdit}
                                    busyKey={busyKey}
                                    onOpen={open}
                                    onUpload={upload}
                                />
                            ))}
                        </PeriodGroup>
                    )}
                </div>
            )}

            {returning && (
                <AssetActionDialog
                    kind="return"
                    asset={returning}
                    onClose={closeReturn}
                    onDone={(message, _asset, options) => {
                        const replaced: AssetRef = { id: returning.id, label: `${returning.brand} ${returning.model}` };
                        setReturning(null);
                        onNotify({ kind: "success", title: message, description: options?.warning });
                        void load();
                        if (options?.replace) {
                            setDialog({ kind: "create", userId, userName: options.replace.userName, replaces: replaced });
                        }
                    }}
                />
            )}

            {dialog && (
                <AssetDialog
                    mode={dialog}
                    onClose={closeDialog}
                    onSaved={(message, _asset, warning) => {
                        setDialog(null);
                        onNotify({ kind: warning ? "error" : "success", title: message, description: warning });
                        void load();
                    }}
                />
            )}
        </section>
    );
}

function PeriodGroup({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
            <div className="space-y-2">{children}</div>
        </div>
    );
}

function PeriodCard({
    period: p,
    canEdit,
    busyKey,
    onReturn,
    onEdit,
    onOpen,
    onUpload,
}: {
    period: PersonAssetPeriod;
    canEdit: boolean;
    busyKey: string | null;
    onReturn?: () => void;
    onEdit?: () => void;
    onOpen: (assetId: number, eventId: number, fileName: string | null) => void;
    onUpload: (assetId: number, eventId: number, file: File | undefined, title: string) => void;
}) {
    const a = p.asset;
    return (
        <article className="rounded-md border border-border p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{a.category.name}</p>
                    <h5 className="text-sm font-semibold">
                        {a.brand} {a.model}
                    </h5>
                    {a.serialNumber && <p className="font-mono text-[11px] text-muted-foreground">SN {a.serialNumber}</p>}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        {p.isCurrent ? (
                            <StatusBadge status="ASSIGNED" />
                        ) : p.return ? (
                            <Badge className={p.return.faulty ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" : "bg-secondary text-foreground"}>
                                {p.return.faulty ? "Arızalı iade" : "İade edildi"}
                            </Badge>
                        ) : (
                            // İade kaydı olmadan başkasına geçmiş (eski kayıtlar)
                            <StatusBadge status={a.status} />
                        )}
                        {p.assignment.replacedAsset && <SwapBadge label={p.assignment.replacedAsset.label} />}
                        <span>Teslim: {dateLabel(p.assignment.date)}</span>
                        {p.return && <span>İade: {dateLabel(p.return.date)}</span>}
                    </div>
                    {p.return?.replacementAsset && (
                        <p className="mt-1 text-xs text-violet-700 dark:text-violet-400">Yerine {p.return.replacementAsset.label} verildi</p>
                    )}
                    {p.return?.note && <p className="mt-1 whitespace-pre-wrap text-xs">{p.return.note}</p>}
                </div>
                {canEdit && p.isCurrent && (
                    <div className="flex gap-2">
                        {onEdit && (
                            <button type="button" className={buttonClass} disabled={busyKey === `edit-${a.id}`} onClick={onEdit}>
                                Düzenle
                            </button>
                        )}
                        {onReturn && (
                            <button type="button" className={buttonClass} disabled={busyKey === `return-${a.id}`} onClick={onReturn}>
                                {busyKey === `return-${a.id}` && <Loader2 className="size-4 animate-spin" aria-hidden />}
                                İade al
                            </button>
                        )}
                    </div>
                )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <ReportControl
                    label="Zimmet tutanağı"
                    assetId={a.id}
                    eventId={p.assignment.eventId}
                    fileName={p.assignment.reportFileName}
                    canEdit={canEdit}
                    busy={busyKey === `report-${p.assignment.eventId}`}
                    onOpen={onOpen}
                    onUpload={onUpload}
                />
                {p.return && (
                    <ReportControl
                        label="İade tutanağı"
                        assetId={a.id}
                        eventId={p.return.eventId}
                        fileName={p.return.reportFileName}
                        canEdit={canEdit}
                        busy={busyKey === `report-${p.return.eventId}`}
                        onOpen={onOpen}
                        onUpload={onUpload}
                    />
                )}
            </div>
        </article>
    );
}

function ReportControl({
    label,
    assetId,
    eventId,
    fileName,
    canEdit,
    busy,
    onOpen,
    onUpload,
}: {
    label: string;
    assetId: number;
    eventId: number;
    fileName: string | null;
    canEdit: boolean;
    busy: boolean;
    onOpen: (assetId: number, eventId: number, fileName: string | null) => void;
    onUpload: (assetId: number, eventId: number, file: File | undefined, title: string) => void;
}) {
    const small = "inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium hover:bg-secondary disabled:opacity-60";
    if (fileName) {
        return (
            <span className="inline-flex items-center gap-1.5">
                <button type="button" className={small} disabled={busy} onClick={() => onOpen(assetId, eventId, fileName)}>
                    {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <FileText className="size-3.5" aria-hidden />}
                    {label}
                </button>
                {canEdit && (
                    <UploadButton label="Değiştir" disabled={busy} className={small} onFile={(f) => onUpload(assetId, eventId, f, `${label} yüklendi.`)} />
                )}
            </span>
        );
    }
    if (!canEdit) return <span className="text-xs text-amber-700 dark:text-amber-400">{label} eksik</span>;
    return (
        <UploadButton
            label={`${label} yükle`}
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-amber-100 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300"
            onFile={(f) => onUpload(assetId, eventId, f, `${label} yüklendi.`)}
        />
    );
}