"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FileText, Loader2, Pencil, Upload, X } from "lucide-react";

import {
    ASSET_CATEGORY_LABELS,
    DOCUMENT_ACCEPT,
    updatePersonnelAsset,
    type PersonnelAssetWithPerson,
} from "@/lib/personnel";

type Props = {
    asset: PersonnelAssetWithPerson;
    /** Aynı personelin diğer zimmetleri (yeniden eskiye) */
    otherAssets: PersonnelAssetWithPerson[];
    canEdit: boolean;
    reportBusy: boolean;
    onClose: () => void;
    onSelect: (assetId: number) => void;
    onEdit: (asset: PersonnelAssetWithPerson) => void;
    onOpenReport: (asset: PersonnelAssetWithPerson) => void;
    onUploadReport: (asset: PersonnelAssetWithPerson, file: File | undefined) => void;
    /** Panelden yapılan değişiklik kaydedildi; liste yenilenir. */
    onChanged: (message: string) => void;
};

const inputClass =
    "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
const buttonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60";
const primaryButtonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60";

/* ----------------------------- Yardımcılar ----------------------------- */

function today(): string {
    return new Date().toLocaleDateString("sv-SE");
}

function dateLabel(value: string | null): string {
    if (!value) return "—";
    const [year, month, day] = value.slice(0, 10).split("-");
    return `${day}.${month}.${year}`;
}

function daysBetween(from: string, to: string): number {
    const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
    const b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
    return Math.max(0, Math.round((b - a) / 86_400_000));
}

function durationText(asset: PersonnelAssetWithPerson): string {
    const days = daysBetween(asset.receivedAt, asset.returnedAt ?? today());
    if (asset.returnedAt) return `${days} gün zimmette kaldı`;
    return days === 0 ? "Bugün teslim edildi" : `${days} gündür zimmette`;
}

function readableError(error: unknown): string {
    return error instanceof Error ? error.message : "İşlem tamamlanamadı.";
}

/* -------------------------------- Panel -------------------------------- */

export function AssetDrawer({
    asset,
    otherAssets,
    canEdit,
    reportBusy,
    onClose,
    onSelect,
    onEdit,
    onOpenReport,
    onUploadReport,
    onChanged,
}: Props) {
    const [returnDate, setReturnDate] = useState(today());
    const [returnFault, setReturnFault] = useState(asset.hasFault);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape" && !saving) onClose();
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [onClose, saving]);

    async function saveReturn(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving) return;
        setError(null);
        if (!returnDate) {
            setError("İade tarihi seçilmedi.");
            return;
        }
        if (returnDate < asset.receivedAt) {
            setError("İade tarihi teslim tarihinden önce olamaz.");
            return;
        }
        setSaving(true);
        try {
            await updatePersonnelAsset(asset.userId, asset.id, {
                returnedAt: returnDate,
                hasFault: returnFault,
            });
            onChanged("İade kaydedildi.");
        } catch (e) {
            setError(readableError(e));
        } finally {
            setSaving(false);
        }
    }

    const isActive = !asset.returnedAt;

    return (
        <div
            className="fixed inset-0 z-50 flex justify-end bg-black/40"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget && !saving) onClose();
            }}
        >
            <aside
                role="dialog"
                aria-modal="true"
                aria-labelledby="asset-drawer-title"
                className="flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-xl"
            >
                {/* Başlık */}
                <div className="flex items-start justify-between gap-3 border-b border-border p-5">
                    <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                            {isActive ? (
                                <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                                    <span aria-hidden className="size-1.5 rounded-full bg-blue-600" />
                                    Zimmette
                                </Badge>
                            ) : (
                                <Badge className="bg-secondary text-foreground">İade edildi</Badge>
                            )}
                            {!asset.reportFileName && (
                                <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Tutanak eksik</Badge>
                            )}
                            {asset.hasFault && (
                                <Badge className="bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">Arızalı</Badge>
                            )}
                            {asset.isChanged && (
                                <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">Değiştirildi</Badge>
                            )}
                        </div>
                        <h2 id="asset-drawer-title" className="text-lg font-semibold">
                            {asset.pcBrand} {asset.pcModel}
                        </h2>
                        <p className="text-sm text-muted-foreground">
                            {ASSET_CATEGORY_LABELS[asset.category]} · {asset.person?.fullName ?? "Bilinmeyen personel"}
                        </p>
                    </div>
                    <button
                        type="button"
                        aria-label="Paneli kapat"
                        disabled={saving}
                        onClick={onClose}
                        className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                <div className="flex-1 space-y-6 overflow-y-auto p-5">
                    {/* Bilgiler */}
                    <Section title="Zimmet bilgileri">
                        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
                            <Field label="Teslim tarihi">{dateLabel(asset.receivedAt)}</Field>
                            <Field label="İade tarihi">{dateLabel(asset.returnedAt)}</Field>
                            <Field label="Süre" wide>{durationText(asset)}</Field>
                            {asset.specifications && (
                                <Field label="Özellikler / seri numarası" wide>
                                    <span className="whitespace-pre-wrap font-normal">{asset.specifications}</span>
                                </Field>
                            )}
                            {asset.changeReason && (
                                <Field label="Değişim / arıza açıklaması" wide>
                                    <span className="whitespace-pre-wrap font-normal">{asset.changeReason}</span>
                                </Field>
                            )}
                        </dl>
                    </Section>

                    {/* Tutanak */}
                    <Section title="Zimmet tutanağı">
                        {asset.reportFileName ? (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
                                <div className="flex min-w-0 items-center gap-2 text-sm">
                                    <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                                    <span className="break-all">{asset.reportFileName}</span>
                                </div>
                                <div className="flex gap-2">
                                    <button type="button" className={buttonClass} disabled={reportBusy} onClick={() => onOpenReport(asset)}>
                                        {reportBusy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileText className="size-4" aria-hidden />}
                                        Aç
                                    </button>
                                    {canEdit && <UploadButton label="Değiştir" disabled={reportBusy} onFile={(f) => onUploadReport(asset, f)} />}
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950">
                                <div className="text-sm">
                                    <p className="font-medium text-amber-900 dark:text-amber-200">İmzalı tutanak yüklenmedi</p>
                                    <p className="text-xs text-amber-800 dark:text-amber-300">PDF, Word veya görsel · en fazla 10 MB</p>
                                </div>
                                {canEdit && <UploadButton label="Tutanak yükle" disabled={reportBusy} onFile={(f) => onUploadReport(asset, f)} />}
                            </div>
                        )}
                    </Section>

                    {/* İade al */}
                    {isActive && canEdit && (
                        <Section title="İade al">
                            <form onSubmit={(e) => void saveReturn(e)} className="space-y-3 rounded-md border border-border bg-secondary/30 p-4">
                                <label className="block space-y-1 text-xs font-medium">
                                    İade tarihi
                                    <input
                                        type="date"
                                        className={inputClass}
                                        min={asset.receivedAt}
                                        value={returnDate}
                                        onChange={(e) => setReturnDate(e.target.value)}
                                    />
                                </label>
                                <label className="inline-flex items-center gap-2 text-sm">
                                    <input type="checkbox" checked={returnFault} onChange={(e) => setReturnFault(e.target.checked)} />
                                    Cihaz arızalı teslim edildi
                                </label>
                                {error && (
                                    <p role="alert" className="text-sm text-destructive">{error}</p>
                                )}
                                <button type="submit" className={primaryButtonClass} disabled={saving}>
                                    {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                                    İadeyi kaydet
                                </button>
                            </form>
                        </Section>
                    )}

                    {/* Personelin diğer zimmetleri */}
                    {otherAssets.length > 0 && (
                        <Section title={`${asset.person?.fullName ?? "Personelin"} diğer zimmetleri`}>
                            <ul className="divide-y divide-border rounded-md border border-border">
                                {otherAssets.map((o) => (
                                    <li key={o.id}>
                                        <button
                                            type="button"
                                            onClick={() => onSelect(o.id)}
                                            className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-secondary/50"
                                        >
                                            <span className="min-w-0">
                                                <span className="block truncate font-medium">{o.pcBrand} {o.pcModel}</span>
                                                <span className="block text-xs text-muted-foreground">{ASSET_CATEGORY_LABELS[o.category]}</span>
                                                <span className="block text-xs text-muted-foreground">
                                                    {dateLabel(o.receivedAt)} – {o.returnedAt ? dateLabel(o.returnedAt) : "devam ediyor"}
                                                </span>
                                            </span>
                                            {o.returnedAt ? (
                                                <Badge className="shrink-0 bg-secondary text-foreground">İade edildi</Badge>
                                            ) : (
                                                <Badge className="shrink-0 bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">Zimmette</Badge>
                                            )}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </Section>
                    )}
                </div>

                {canEdit && (
                    <div className="flex justify-end gap-2 border-t border-border bg-secondary/30 p-4">
                        <button type="button" className={buttonClass} disabled={saving} onClick={() => onEdit(asset)}>
                            <Pencil className="size-4" aria-hidden /> Bilgileri düzenle
                        </button>
                    </div>
                )}
            </aside>
        </div>
    );
}

/* ----------------------------- Bileşenler ----------------------------- */

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
            {children}
        </section>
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

function UploadButton({ label, disabled, onFile }: { label: string; disabled: boolean; onFile: (file: File | undefined) => void }) {
    return (
        <label className={`${buttonClass} cursor-pointer ${disabled ? "pointer-events-none opacity-60" : ""}`}>
            <Upload className="size-4" aria-hidden /> {label}
            <input
                type="file"
                className="sr-only"
                accept={DOCUMENT_ACCEPT}
                disabled={disabled}
                onChange={(e) => {
                    onFile(e.target.files?.[0]);
                    e.target.value = "";
                }}
            />
        </label>
    );
}

function Badge({ children, className }: { children: ReactNode; className: string }) {
    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${className}`}>
            {children}
        </span>
    );
}