"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { FileText, Laptop, Loader2, Pencil, Plus, Upload, X } from "lucide-react";

import {
    DOCUMENT_ACCEPT,
    DOCUMENT_MAX_SIZE,
    addPersonnelAsset,
    fetchPersonnelAssetReport,
    fetchPersonnelAssets,
    updatePersonnelAsset,
    uploadPersonnelAssetReport,
    type PersonnelAsset,
    type PersonnelAssetInput,
} from "@/lib/personnel";

type Notify = (message: { kind: "success" | "error"; title: string; description?: string }) => void;

type Props = {
    userId: number;
    canEdit: boolean;
    onNotify: Notify;
};

type AssetForm = {
    pcBrand: string;
    pcModel: string;
    specifications: string;
    receivedAt: string;
    returnedAt: string;
    isChanged: boolean;
    hasFault: boolean;
    changeReason: string;
};

const EMPTY_FORM: AssetForm = {
    pcBrand: "",
    pcModel: "",
    specifications: "",
    receivedAt: "",
    returnedAt: "",
    isChanged: false,
    hasFault: false,
    changeReason: "",
};

const inputClass =
    "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
const textAreaClass =
    "min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
const buttonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60";

function dateLabel(value: string | null): string {
    if (!value) return "—";
    const [year, month, day] = value.split("-");
    return `${day}.${month}.${year}`;
}

function readableError(error: unknown): string {
    return error instanceof Error ? error.message : "İşlem tamamlanamadı.";
}

function formFromAsset(asset: PersonnelAsset): AssetForm {
    return {
        pcBrand: asset.pcBrand,
        pcModel: asset.pcModel,
        specifications: asset.specifications ?? "",
        receivedAt: asset.receivedAt,
        returnedAt: asset.returnedAt ?? "",
        isChanged: asset.isChanged,
        hasFault: asset.hasFault,
        changeReason: asset.changeReason ?? "",
    };
}

export function AssetSection({ userId, canEdit, onNotify }: Props) {
    const [assets, setAssets] = useState<PersonnelAsset[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [editingId, setEditingId] = useState<number | "new" | null>(null);
    const [form, setForm] = useState<AssetForm>(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [busyReportId, setBusyReportId] = useState<number | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            setAssets(await fetchPersonnelAssets(userId));
        } catch (error) {
            setLoadError(readableError(error));
        } finally {
            setLoading(false);
        }
    }, [userId]);

    useEffect(() => {
        void load();
    }, [load]);

    function startNew() {
        setForm({ ...EMPTY_FORM });
        setEditingId("new");
    }

    function startEdit(asset: PersonnelAsset) {
        setForm(formFromAsset(asset));
        setEditingId(asset.id);
    }

    function setField<K extends keyof AssetForm>(field: K, value: AssetForm[K]) {
        setForm((previous) => ({ ...previous, [field]: value }));
    }

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canEdit || editingId === null || saving) return;
        if (!form.pcBrand.trim() || !form.pcModel.trim() || !form.receivedAt) {
            onNotify({ kind: "error", title: "Marka, model ve teslim alış tarihi zorunludur." });
            return;
        }
        if (form.returnedAt && form.returnedAt < form.receivedAt) {
            onNotify({ kind: "error", title: "İade tarihi teslim alış tarihinden önce olamaz." });
            return;
        }

        const input: PersonnelAssetInput = {
            pcBrand: form.pcBrand.trim(),
            pcModel: form.pcModel.trim(),
            specifications: form.specifications.trim() || null,
            receivedAt: form.receivedAt,
            returnedAt: form.returnedAt || null,
            isChanged: form.isChanged,
            hasFault: form.hasFault,
            changeReason: form.changeReason.trim() || null,
        };

        setSaving(true);
        try {
            if (editingId === "new") {
                await addPersonnelAsset(userId, input);
            } else {
                await updatePersonnelAsset(userId, editingId, input);
            }
            setEditingId(null);
            onNotify({ kind: "success", title: "Zimmet kaydı kaydedildi." });
            await load();
        } catch (error) {
            onNotify({ kind: "error", title: "Zimmet kaydedilemedi.", description: readableError(error) });
        } finally {
            setSaving(false);
        }
    }

    async function uploadReport(asset: PersonnelAsset, file: File | undefined) {
        if (!file || !canEdit) return;
        if (file.size > DOCUMENT_MAX_SIZE) {
            onNotify({ kind: "error", title: "Dosya 10 MB'tan büyük olamaz." });
            return;
        }
        setBusyReportId(asset.id);
        try {
            await uploadPersonnelAssetReport(userId, asset.id, file);
            onNotify({ kind: "success", title: "Zimmet tutanağı yüklendi." });
            await load();
        } catch (error) {
            onNotify({ kind: "error", title: "Tutanak yüklenemedi.", description: readableError(error) });
        } finally {
            setBusyReportId(null);
        }
    }

    async function openReport(asset: PersonnelAsset) {
        setBusyReportId(asset.id);
        try {
            const blob = await fetchPersonnelAssetReport(userId, asset.id);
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
            onNotify({ kind: "error", title: "Tutanak açılamadı.", description: readableError(error) });
        } finally {
            setBusyReportId(null);
        }
    }

    return (
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <Laptop className="size-5 text-muted-foreground" aria-hidden />
                    <div>
                        <h3 className="text-sm font-semibold">Bilgisayar zimmetleri</h3>
                        <p className="text-xs text-muted-foreground">Teslim edilen cihazlar ve geçmiş zimmet kayıtları</p>
                    </div>
                </div>
                {canEdit && editingId === null && (
                    <button type="button" className={buttonClass} onClick={startNew}>
                        <Plus className="size-4" aria-hidden /> Yeni zimmet ekle
                    </button>
                )}
            </div>

            {editingId !== null && (
                <form onSubmit={(event) => void save(event)} className="mb-5 space-y-4 rounded-md border border-border bg-secondary/30 p-4">
                    <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold">{editingId === "new" ? "Yeni zimmet" : "Zimmeti düzenle"}</h4>
                        <button type="button" aria-label="Düzenlemeyi kapat" className="rounded-md p-1 hover:bg-secondary" onClick={() => setEditingId(null)} disabled={saving}>
                            <X className="size-4" />
                        </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 text-xs font-medium">PC markası *
                            <input className={inputClass} maxLength={100} required value={form.pcBrand} onChange={(e) => setField("pcBrand", e.target.value)} />
                        </label>
                        <label className="space-y-1 text-xs font-medium">PC modeli *
                            <input className={inputClass} maxLength={150} required value={form.pcModel} onChange={(e) => setField("pcModel", e.target.value)} />
                        </label>
                        <label className="space-y-1 text-xs font-medium">Teslim alış tarihi *
                            <input type="date" className={inputClass} required value={form.receivedAt} onChange={(e) => setField("receivedAt", e.target.value)} />
                        </label>
                        <label className="space-y-1 text-xs font-medium">Teslim veriş / iade tarihi
                            <input type="date" className={inputClass} min={form.receivedAt || undefined} value={form.returnedAt} onChange={(e) => setField("returnedAt", e.target.value)} />
                        </label>
                    </div>
                    <label className="block space-y-1 text-xs font-medium">Teknik özellikler
                        <textarea className={textAreaClass} maxLength={2000} value={form.specifications} onChange={(e) => setField("specifications", e.target.value)} placeholder="İşlemci, RAM, disk, seri numarası vb." />
                    </label>
                    <div className="flex flex-wrap gap-5 text-sm">
                        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={form.isChanged} onChange={(e) => setField("isChanged", e.target.checked)} /> Cihaz değiştirildi</label>
                        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={form.hasFault} onChange={(e) => setField("hasFault", e.target.checked)} /> Arıza mevcut</label>
                    </div>
                    <label className="block space-y-1 text-xs font-medium">Değişim / arıza açıklaması
                        <textarea className={textAreaClass} maxLength={2000} value={form.changeReason} onChange={(e) => setField("changeReason", e.target.value)} />
                    </label>
                    <div className="flex justify-end gap-2">
                        <button type="button" className={buttonClass} disabled={saving} onClick={() => setEditingId(null)}>Vazgeç</button>
                        <button type="submit" className={buttonClass} disabled={saving}>
                            {saving && <Loader2 className="size-4 animate-spin" />} Kaydet
                        </button>
                    </div>
                </form>
            )}

            {loading ? (
                <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Zimmet kayıtları yükleniyor...</p>
            ) : loadError ? (
                <div role="alert" className="space-y-2 text-sm text-destructive">
                    <p>{loadError}</p>
                    <button type="button" className={buttonClass} onClick={() => void load()}>Tekrar dene</button>
                </div>
            ) : assets.length === 0 ? (
                <div className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">Henüz zimmet kaydı bulunmuyor.</div>
            ) : (
                <div className="space-y-3">
                    {assets.map((asset) => (
                        <article key={asset.id} className="rounded-md border border-border p-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <h4 className="text-sm font-semibold">{asset.pcBrand} {asset.pcModel}</h4>
                                    <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                                        <span>Alış: {dateLabel(asset.receivedAt)}</span>
                                        <span>İade: {dateLabel(asset.returnedAt)}</span>
                                        <span className="rounded bg-secondary px-1.5 py-0.5 text-foreground">{asset.returnedAt ? "İade edildi" : "Zimmette"}</span>
                                        {asset.isChanged && <span>Değiştirildi</span>}
                                        {asset.hasFault && <span>Arızalı</span>}
                                    </div>
                                </div>
                                {canEdit && editingId === null && (
                                    <button type="button" className={buttonClass} onClick={() => startEdit(asset)}><Pencil className="size-3.5" /> Düzenle</button>
                                )}
                            </div>
                            {asset.specifications && <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{asset.specifications}</p>}
                            {asset.changeReason && <p className="mt-2 whitespace-pre-wrap text-sm"><span className="font-medium">Açıklama:</span> {asset.changeReason}</p>}
                            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                                {asset.reportFileName && (
                                    <button type="button" className={buttonClass} disabled={busyReportId === asset.id} onClick={() => void openReport(asset)}>
                                        <FileText className="size-4" /> {busyReportId === asset.id ? "İşleniyor..." : "Tutanağı aç"}
                                    </button>
                                )}
                                {canEdit && (
                                    <label className={`${buttonClass} cursor-pointer`}>
                                        <Upload className="size-4" /> {asset.reportFileName ? "Tutanağı değiştir" : "Tutanak yükle"}
                                        <input type="file" className="sr-only" accept={DOCUMENT_ACCEPT} disabled={busyReportId === asset.id} onChange={(e) => { void uploadReport(asset, e.target.files?.[0]); e.target.value = ""; }} />
                                    </label>
                                )}
                                {asset.reportFileName && <span className="break-all text-xs text-muted-foreground">{asset.reportFileName}</span>}
                            </div>
                        </article>
                    ))}
                </div>
            )}
        </section>
    );
}
