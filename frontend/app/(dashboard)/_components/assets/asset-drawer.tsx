"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { FileText, Loader2, Package, Pencil, Trash2, User, Wrench, X } from "lucide-react";

import {
    ASSET_EVENT_LABELS,
    DOCUMENT_MAX_SIZE,
    fetchAsset,
    uploadAssetEventReport,
    type AssetDetail,
    type AssetEvent,
    type AssetEventType,
} from "@/lib/personnel";

import type { AssetActionKind } from "./asset-action-dialog";
import {
    StatusBadge,
    SwapBadge,
    UploadButton,
    buttonClass,
    dateLabel,
    daysSince,
    openAssetReport,
    primaryButtonClass,
    readableError,
} from "./asset-ui";

type Props = {
    assetId: number;
    canEdit: boolean;
    /** Değiştikçe panel veriyi yeniden çeker (işlem sonrası) */
    refreshKey: number;
    onClose: () => void;
    onAction: (kind: AssetActionKind, asset: AssetDetail) => void;
    onEdit: (asset: AssetDetail) => void;
    /** Panelden yapılan değişiklik (tutanak yükleme) kaydedildi */
    onChanged: (message: string) => void;
    onError: (message: string) => void;
};

/** Zaman çizelgesindeki noktanın rengi: çerçeve ve (en son hareket için) dolgu */
const EVENT_DOT: Record<AssetEventType, { border: string; fill: string }> = {
    CREATED: { border: "border-muted-foreground", fill: "bg-muted-foreground" },
    ASSIGNED: { border: "border-blue-600", fill: "bg-blue-600" },
    RETURNED: { border: "border-red-600", fill: "bg-red-600" },
    SENT_TO_SERVICE: { border: "border-orange-600", fill: "bg-orange-600" },
    RETURNED_FROM_SERVICE: { border: "border-emerald-600", fill: "bg-emerald-600" },
    DISPOSED: { border: "border-zinc-500", fill: "bg-zinc-500" },
};

/** Tutanak eklenebilen hareketler */
const REPORT_NAMES: Partial<Record<AssetEventType, string>> = {
    ASSIGNED: "Zimmet tutanağı",
    RETURNED: "İade tutanağı",
    DISPOSED: "İmha tutanağı",
};

/** Cihaz detayı: şu an nerede, bilgiler, hareket geçmişi ve tutanaklar */
export function AssetDrawer({ assetId, canEdit, refreshKey, onClose, onAction, onEdit, onChanged, onError }: Props) {
    const [asset, setAsset] = useState<AssetDetail | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busyEventId, setBusyEventId] = useState<number | null>(null);

    const load = useCallback(async () => {
        setLoadError(null);
        try {
            setAsset(await fetchAsset(assetId));
        } catch (e) {
            setLoadError(readableError(e));
        }
    }, [assetId]);

    useEffect(() => {
        void load();
    }, [load, refreshKey]);

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [onClose]);

    async function upload(event: AssetEvent, file: File | undefined) {
        if (!file || !asset) return;
        if (file.size > DOCUMENT_MAX_SIZE) return onError("Dosya 10 MB'tan büyük olamaz.");
        setBusyEventId(event.id);
        try {
            setAsset(await uploadAssetEventReport(asset.id, event.id, file));
            onChanged(`${REPORT_NAMES[event.type] ?? "Tutanak"} yüklendi.`);
        } catch (e) {
            onError(`Tutanak yüklenemedi: ${readableError(e)}`);
        } finally {
            setBusyEventId(null);
        }
    }

    async function open(event: AssetEvent) {
        if (!asset) return;
        setBusyEventId(event.id);
        try {
            await openAssetReport(asset.id, event.id, event.reportFileName);
        } catch (e) {
            onError(`Tutanak açılamadı: ${readableError(e)}`);
        } finally {
            setBusyEventId(null);
        }
    }

    return (
        <div
            className="fixed inset-0 z-40 flex justify-end bg-black/40"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <aside
                role="dialog"
                aria-modal="true"
                aria-label="Cihaz detayı"
                className="flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-xl"
            >
                {!asset ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground">
                        {loadError ? (
                            <>
                                <p className="text-destructive">{loadError}</p>
                                <button type="button" className={buttonClass} onClick={() => void load()}>
                                    Tekrar dene
                                </button>
                            </>
                        ) : (
                            <>
                                <Loader2 className="size-5 animate-spin" aria-hidden /> Yükleniyor...
                            </>
                        )}
                    </div>
                ) : (
                    <>
                        {/* Başlık */}
                        <div className="flex items-start justify-between gap-3 border-b border-border p-5">
                            <div className="min-w-0 space-y-1">
                                <p className="text-xs text-muted-foreground">{asset.category.name}</p>
                                <h2 className="text-lg font-semibold">
                                    {asset.brand} {asset.model}
                                </h2>
                                {asset.serialNumber && (
                                    <p className="font-mono text-xs text-muted-foreground">SN {asset.serialNumber}</p>
                                )}
                            </div>
                            <button type="button" aria-label="Paneli kapat" onClick={onClose} className="rounded-md p-2 text-muted-foreground hover:bg-secondary">
                                <X className="size-4" />
                            </button>
                        </div>

                        <div className="flex-1 space-y-6 overflow-y-auto p-5">
                            <WhereNow asset={asset} canEdit={canEdit} onAction={(kind) => onAction(kind, asset)} />

                            {/* Bilgiler */}
                            <dl className="grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
                                {asset.holder ? (
                                    <Field label="Teslim tarihi">{dateLabel(asset.assignedAt)}</Field>
                                ) : asset.lastHolder ? (
                                    <>
                                        <Field label="Son kullanan">{asset.lastHolder.fullName}</Field>
                                        <Field label="İade tarihi">{dateLabel(asset.returnedAt)}</Field>
                                    </>
                                ) : null}
                                {asset.currentAssignment?.replacedAsset && (
                                    <Field label="Değişim" wide>
                                        {asset.currentAssignment.replacedAsset.label} cihazının yerine verildi
                                    </Field>
                                )}
                                {asset.disposal?.reason && (
                                    <Field label="İmha sebebi" wide>
                                        <span className="whitespace-pre-wrap font-normal">{asset.disposal.reason}</span>
                                    </Field>
                                )}
                                {asset.faultNote && (asset.status === "FAULTY" || asset.status === "IN_SERVICE") && (
                                    <Field label="Arıza açıklaması" wide>
                                        <span className="whitespace-pre-wrap font-normal">{asset.faultNote}</span>
                                    </Field>
                                )}
                                {asset.service?.ticketNo && <Field label="Servis fiş no">{asset.service.ticketNo}</Field>}
                                {asset.specifications && (
                                    <Field label="Özellikler / aksesuarlar" wide>
                                        <span className="whitespace-pre-wrap font-normal">{asset.specifications}</span>
                                    </Field>
                                )}
                            </dl>

                            {/* Hareket geçmişi */}
                            <section className="space-y-3">
                                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Hareket geçmişi</h3>
                                <ol>
                                    {asset.events.map((e, i) => (
                                        <li key={e.id} className="flex gap-3">
                                            <div className="flex w-3 shrink-0 flex-col items-center">
                                                <span
                                                    aria-hidden
                                                    className={`mt-1 size-3 rounded-full border-[3px] ${EVENT_DOT[e.type].border} ${i === 0 ? EVENT_DOT[e.type].fill : "bg-card"}`}
                                                />
                                                {i < asset.events.length - 1 && <span aria-hidden className="my-1 w-0.5 flex-1 bg-border" />}
                                            </div>
                                            <div className="min-w-0 flex-1 space-y-1 pb-5">
                                                <p className="text-xs text-muted-foreground">{dateLabel(e.date)}</p>
                                                <p className="text-sm font-semibold">{ASSET_EVENT_LABELS[e.type]}</p>
                                                <EventDetail event={e} />
                                                {REPORT_NAMES[e.type] && (
                                                    <ReportRow
                                                        name={REPORT_NAMES[e.type]!}
                                                        event={e}
                                                        canEdit={canEdit}
                                                        busy={busyEventId === e.id}
                                                        onOpen={() => void open(e)}
                                                        onUpload={(f) => void upload(e, f)}
                                                    />
                                                )}
                                            </div>
                                        </li>
                                    ))}
                                </ol>
                            </section>
                        </div>

                        {canEdit && (
                            <div className="flex justify-end gap-2 border-t border-border bg-secondary/30 p-4">
                                <button type="button" className={buttonClass} onClick={() => onEdit(asset)}>
                                    <Pencil className="size-4" aria-hidden /> Bilgileri düzenle
                                </button>
                            </div>
                        )}
                    </>
                )}
            </aside>
        </div>
    );
}

/** "Şu an nerede" kutusu ve duruma göre ana işlem */
function WhereNow({
    asset,
    canEdit,
    onAction,
}: {
    asset: AssetDetail;
    canEdit: boolean;
    onAction: (kind: AssetActionKind) => void;
}) {
    let icon = <Package className="size-4" aria-hidden />;
    let title = "Depoda";
    let detail = "Kullanıma hazır";
    let tone = "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40";
    let actions: { kind: AssetActionKind; label: string }[] = [
        { kind: "assign", label: "Zimmetle" },
        { kind: "service", label: "Servise gönder" },
        { kind: "dispose", label: "İmha et" },
    ];

    if (asset.status === "ASSIGNED" && asset.holder) {
        icon = <User className="size-4" aria-hidden />;
        title = asset.holder.fullName;
        if (!asset.assignedAt) {
            detail = "Teslim tarihi girilmemiş";
        } else {
            const days = daysSince(asset.assignedAt);
            detail = days === 0 ? "Bugün teslim edildi" : `${dateLabel(asset.assignedAt)}'den beri · ${days} gün`;
        }
        tone = "border-blue-200 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/40";
        actions = [{ kind: "return", label: "İade al" }];
    } else if (asset.status === "IN_SERVICE") {
        icon = <Wrench className="size-4" aria-hidden />;
        title = asset.service?.vendor ?? "Serviste";
        const sent = asset.service?.sentAt;
        detail = sent ? `${dateLabel(sent)}'den beri · ${daysSince(sent)} gün` : "Serviste";
        if (asset.service?.expectedAt) detail += ` · tahmini dönüş ${dateLabel(asset.service.expectedAt)}`;
        tone = "border-orange-200 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40";
        actions = [{ kind: "serviceReturn", label: "Servisten al" }];
    } else if (asset.status === "FAULTY") {
        icon = <Wrench className="size-4" aria-hidden />;
        title = "Arızalı · depoda bekliyor";
        detail = "Kullanılamaz · servise gönderilebilir";
        tone = "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40";
        actions = [
            { kind: "service", label: "Servise gönder" },
            { kind: "dispose", label: "İmha et" },
        ];
    } else if (asset.status === "DISPOSED") {
        icon = <Trash2 className="size-4" aria-hidden />;
        title = "Kullanımdan çıkarıldı";
        detail = asset.disposal ? `${dateLabel(asset.disposal.date)} tarihinde imha edildi` : "İmha edildi";
        tone = "border-zinc-300 bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900";
        actions = [];
    }

    return (
        <div className={`space-y-3 rounded-lg border p-4 ${tone}`}>
            <div className="flex items-start gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-background">{icon}</span>
                <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap gap-1">
                        <StatusBadge status={asset.status} />
                        {asset.currentAssignment?.replacedAsset && <SwapBadge label={asset.currentAssignment.replacedAsset.label} />}
                    </div>
                    <p className="font-semibold">{title}</p>
                    <p className="text-xs text-muted-foreground">{detail}</p>
                </div>
            </div>
            {canEdit && actions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {actions.map((a, i) => (
                        <button key={a.kind} type="button" className={i === 0 ? primaryButtonClass : buttonClass} onClick={() => onAction(a.kind)}>
                            {a.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

function EventDetail({ event: e }: { event: AssetEvent }) {
    const parts: string[] = [];
    if (e.type === "ASSIGNED" && e.person) parts.push(e.person.fullName);
    if (e.type === "RETURNED" && e.person) {
        parts.push(`${e.person.fullName} adlı personelden`);
        parts.push(e.statusAfter === "FAULTY" ? "arızalı" : "sağlam");
    }
    if (e.serviceVendor) parts.push(e.serviceVendor);
    if (e.type === "RETURNED_FROM_SERVICE") parts.push(e.statusAfter === "IN_STOCK" ? "tamir edildi" : "tamir edilemedi");

    const related =
        e.relatedAsset &&
        (e.type === "ASSIGNED"
            ? `${e.relatedAsset.label} cihazının yerine verildi`
            : e.type === "RETURNED"
                ? `Yerine ${e.relatedAsset.label} verildi`
                : null);

    return (
        <div className="space-y-0.5 text-xs text-muted-foreground">
            {parts.length > 0 && <p>{parts.join(" · ")}</p>}
            {related && <p className="text-violet-700 dark:text-violet-400">{related}</p>}
            {e.note && <p className="whitespace-pre-wrap text-foreground/80">{e.note}</p>}
            {e.actor && <p>İşlemi yapan: {e.actor.fullName}</p>}
        </div>
    );
}

function ReportRow({
    name,
    event,
    canEdit,
    busy,
    onOpen,
    onUpload,
}: {
    name: string;
    event: AssetEvent;
    canEdit: boolean;
    busy: boolean;
    onOpen: () => void;
    onUpload: (file: File | undefined) => void;
}) {

    const small = "inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium hover:bg-secondary";

    if (event.reportFileName) {
        return (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <button type="button" className={small} disabled={busy} onClick={onOpen}>
                    {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <FileText className="size-3.5" aria-hidden />}
                    {name}
                </button>
                {canEdit && <UploadButton label="Değiştir" disabled={busy} onFile={onUpload} className={small} />}
            </div>
        );
    }
    return (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">{name} eksik</span>
            {canEdit && (
                <UploadButton
                    label="Yükle"
                    disabled={busy}
                    onFile={onUpload}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-100 px-2 text-xs font-semibold text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300"
                />
            )}
        </div>
    );
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
    return (
        <div className={wide ? "col-span-2" : undefined}>
            <dt className="mb-0.5 text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium">{children}</dd>
        </div>
    );
}