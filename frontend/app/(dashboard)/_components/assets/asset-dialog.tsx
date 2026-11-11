"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Upload, X } from "lucide-react";

import {
    ASSET_CATEGORIES,
    ASSET_CATEGORY_LABELS,
    DOCUMENT_ACCEPT,
    DOCUMENT_MAX_SIZE,
    addPersonnelAsset,
    updatePersonnelAsset,
    uploadPersonnelAssetReport,
    type AssetCategory,
    type PersonnelAssetInput,
    type PersonnelAssetWithPerson,
} from "@/lib/personnel";
import { fetchUsers, fullName, type Person } from "@/lib/users";

export type AssetDialogMode =
    | { kind: "create" }
    | { kind: "edit"; asset: PersonnelAssetWithPerson };

type Props = {
    mode: AssetDialogMode;
    onClose: () => void;
    /** Kayıt başarılı; liste yenilenir. warning: zimmet kaydedildi ama tutanak yüklenemedi. */
    onSaved: (message: string, warning?: string) => void;
};

type AssetForm = {
    userId: string;
    category: AssetCategory | "";
    categoryOther: string;
    pcBrand: string;
    pcModel: string;
    specifications: string;
    receivedAt: string;
    returnedAt: string;
    isChanged: boolean;
    hasFault: boolean;
    changeReason: string;
};

const inputClass =
    "h-9 w-full rounded-md border border-input bg-background px-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
const textAreaClass =
    "min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
const buttonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60";
const primaryButtonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60";

/** Bugünün tarihi, yerel saatle "YYYY-MM-DD" */
function today(): string {
    return new Date().toLocaleDateString("sv-SE");
}

function readableError(error: unknown): string {
    return error instanceof Error ? error.message : "İşlem tamamlanamadı.";
}

function initialForm(mode: AssetDialogMode): AssetForm {
    if (mode.kind === "create") {
        return {
            userId: "",
            category: "",
            categoryOther: "",
            pcBrand: "",
            pcModel: "",
            specifications: "",
            receivedAt: today(),
            returnedAt: "",
            isChanged: false,
            hasFault: false,
            changeReason: "",
        };
    }
    const a = mode.asset;
    return {
        userId: String(a.userId),
        category: a.category,
        categoryOther: a.categoryOther ?? "",
        pcBrand: a.pcBrand,
        pcModel: a.pcModel,
        specifications: a.specifications ?? "",
        receivedAt: a.receivedAt,
        returnedAt: a.returnedAt ?? "",
        isChanged: a.isChanged,
        hasFault: a.hasFault,
        changeReason: a.changeReason ?? "",
    };
}

export function AssetDialog({ mode, onClose, onSaved }: Props) {
    const isCreate = mode.kind === "create";
    const editingAsset = mode.kind === "edit" ? mode.asset : null;

    const [form, setForm] = useState<AssetForm>(() => initialForm(mode));
    const [file, setFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [people, setPeople] = useState<Person[]>([]);
    const [peopleLoading, setPeopleLoading] = useState(isCreate);
    const [peopleError, setPeopleError] = useState<string | null>(null);

    // Personel listesi yalnızca yeni zimmette gerekir
    useEffect(() => {
        if (!isCreate) return;
        let cancelled = false;
        fetchUsers()
            .then((users) => {
                if (cancelled) return;
                setPeople(
                    users
                        .filter((u) => u.isActive)
                        .sort((a, b) => fullName(a).localeCompare(fullName(b), "tr")),
                );
            })
            .catch((e) => !cancelled && setPeopleError(readableError(e)))
            .finally(() => !cancelled && setPeopleLoading(false));
        return () => {
            cancelled = true;
        };
    }, [isCreate]);

    // Esc ile kapat (kaydederken değil)
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape" && !saving) onClose();
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [onClose, saving]);

    function setField<K extends keyof AssetForm>(field: K, value: AssetForm[K]) {
        setForm((prev) => ({ ...prev, [field]: value }));
    }

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving) return;
        setError(null);

        if (isCreate && !form.userId) {
            setError("Personel seçilmedi.");
            return;
        }
        if (!form.category) {
            setError("Kategori seçilmedi.");
            return;
        }
        if (form.category === "OTHER" && !form.categoryOther.trim()) {
            setError("\"Diğer\" seçildiğinde demirbaşın ne olduğunu yazın.");
            return;
        }
        if (!form.pcBrand.trim() || !form.pcModel.trim() || !form.receivedAt) {
            setError("Marka, model ve teslim tarihi zorunludur.");
            return;
        }
        if (form.returnedAt && form.returnedAt < form.receivedAt) {
            setError("İade tarihi teslim tarihinden önce olamaz.");
            return;
        }
        if (file && file.size > DOCUMENT_MAX_SIZE) {
            setError("Tutanak dosyası 10 MB'tan büyük olamaz.");
            return;
        }

        const input: PersonnelAssetInput = {
            category: form.category,
            categoryOther: form.category === "OTHER" ? form.categoryOther.trim() : null,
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
            const userId = editingAsset ? editingAsset.userId : Number(form.userId);
            const saved = editingAsset
                ? await updatePersonnelAsset(userId, editingAsset.id, input)
                : await addPersonnelAsset(userId, input);

            const message = isCreate ? "Zimmet kaydı oluşturuldu." : "Zimmet kaydı güncellendi.";

            if (file) {
                try {
                    await uploadPersonnelAssetReport(userId, saved.id, file);
                } catch (e) {
                    onSaved(message, `Tutanak yüklenemedi: ${readableError(e)}`);
                    return;
                }
            }
            onSaved(message);
        } catch (e) {
            setError(readableError(e));
        } finally {
            setSaving(false);
        }
    }

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:p-8"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget && !saving) onClose();
            }}
        >
            <form
                role="dialog"
                aria-modal="true"
                aria-labelledby="asset-dialog-title"
                onSubmit={(e) => void save(e)}
                className="w-full max-w-xl rounded-lg border border-border bg-card shadow-xl"
            >
                <div className="flex items-start justify-between gap-3 border-b border-border p-5">
                    <div>
                        <h2 id="asset-dialog-title" className="text-lg font-semibold">
                            {isCreate ? "Yeni Zimmet" : "Zimmeti Düzenle"}
                        </h2>
                        <p className="text-sm text-muted-foreground">
                            {isCreate
                                ? "Bir demirbaşı personele teslim edin."
                                : `${editingAsset?.person?.fullName ?? "Personel"} · ${editingAsset?.pcBrand} ${editingAsset?.pcModel}`}
                        </p>
                    </div>
                    <button
                        type="button"
                        aria-label="Kapat"
                        disabled={saving}
                        onClick={onClose}
                        className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                <div className="space-y-4 p-5">
                    {isCreate && (
                        <label className="block space-y-1 text-xs font-medium">
                            Personel *
                            <select
                                autoFocus
                                required
                                className={inputClass}
                                value={form.userId}
                                disabled={peopleLoading || !!peopleError}
                                onChange={(e) => setField("userId", e.target.value)}
                            >
                                <option value="">
                                    {peopleLoading ? "Personel listesi yükleniyor..." : "Personel seçin…"}
                                </option>
                                {people.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {fullName(p)}
                                    </option>
                                ))}
                            </select>
                            {peopleError && (
                                <span className="block font-normal text-destructive">{peopleError}</span>
                            )}
                        </label>
                    )}

                    <label className="block space-y-1 text-xs font-medium">
                        Kategori *
                        <select
                            required
                            autoFocus={!isCreate}
                            className={inputClass}
                            value={form.category}
                            onChange={(e) => setField("category", e.target.value as AssetCategory | "")}
                        >
                            <option value="">Kategori seçin…</option>
                            {ASSET_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                    {ASSET_CATEGORY_LABELS[c]}
                                </option>
                            ))}
                        </select>
                    </label>

                    {form.category === "OTHER" && (
                        <label className="block space-y-1 text-xs font-medium">
                            Demirbaş nedir? *
                            <input
                                autoFocus
                                required
                                className={inputClass}
                                maxLength={100}
                                value={form.categoryOther}
                                onChange={(e) => setField("categoryOther", e.target.value)}
                                placeholder="ör. Yazıcı, Klavye-mouse seti, Harici disk"
                            />
                        </label>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 text-xs font-medium">
                            Marka *
                            <input className={inputClass} maxLength={100} required value={form.pcBrand} onChange={(e) => setField("pcBrand", e.target.value)} placeholder="ör. Lenovo, Samsung, Epson" />
                        </label>
                        <label className="space-y-1 text-xs font-medium">
                            Model *
                            <input className={inputClass} maxLength={150} required value={form.pcModel} onChange={(e) => setField("pcModel", e.target.value)} placeholder="ör. ThinkPad E14, Galaxy A55" />
                        </label>
                        <label className="space-y-1 text-xs font-medium">
                            Teslim tarihi *
                            <input type="date" className={inputClass} required value={form.receivedAt} onChange={(e) => setField("receivedAt", e.target.value)} />
                        </label>
                        <label className="space-y-1 text-xs font-medium">
                            İade tarihi
                            <input type="date" className={inputClass} min={form.receivedAt || undefined} value={form.returnedAt} onChange={(e) => setField("returnedAt", e.target.value)} />
                            <span className="block font-normal text-muted-foreground">
                                Cihaz geri alındığında doldurun.
                            </span>
                        </label>
                    </div>

                    <label className="block space-y-1 text-xs font-medium">
                        Özellikler / seri numarası
                        <textarea className={textAreaClass} maxLength={2000} value={form.specifications} onChange={(e) => setField("specifications", e.target.value)} placeholder="Seri numarası, işlemci, RAM, renk, aksesuarlar vb." />
                    </label>

                    <div className="flex flex-wrap gap-5 text-sm">
                        <label className="inline-flex items-center gap-2">
                            <input type="checkbox" checked={form.isChanged} onChange={(e) => setField("isChanged", e.target.checked)} /> Cihaz değiştirildi
                        </label>
                        <label className="inline-flex items-center gap-2">
                            <input type="checkbox" checked={form.hasFault} onChange={(e) => setField("hasFault", e.target.checked)} /> Arıza mevcut
                        </label>
                    </div>

                    {(form.isChanged || form.hasFault || form.changeReason) && (
                        <label className="block space-y-1 text-xs font-medium">
                            Değişim / arıza açıklaması
                            <textarea className={textAreaClass} maxLength={2000} value={form.changeReason} onChange={(e) => setField("changeReason", e.target.value)} />
                        </label>
                    )}

                    <div className="space-y-1 text-xs font-medium">
                        Zimmet tutanağı
                        <label className="flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed border-border bg-secondary/30 px-4 py-5 text-center hover:bg-secondary/60">
                            <Upload className="size-5 text-muted-foreground" aria-hidden />
                            <span className="text-sm font-medium">
                                {file
                                    ? file.name
                                    : editingAsset?.reportFileName
                                        ? "Tutanağı değiştirmek için dosya seçin"
                                        : "Dosya seçin"}
                            </span>
                            <span className="font-normal text-muted-foreground">
                                {editingAsset?.reportFileName && !file
                                    ? `Mevcut: ${editingAsset.reportFileName}`
                                    : "PDF, Word veya görsel · en fazla 10 MB · sonradan da yüklenebilir"}
                            </span>
                            <input
                                type="file"
                                className="sr-only"
                                accept={DOCUMENT_ACCEPT}
                                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                            />
                        </label>
                    </div>

                    {error && (
                        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                            {error}
                        </p>
                    )}
                </div>

                <div className="flex justify-end gap-2 border-t border-border bg-secondary/30 p-4">
                    <button type="button" className={buttonClass} disabled={saving} onClick={onClose}>
                        Vazgeç
                    </button>
                    <button type="submit" className={primaryButtonClass} disabled={saving}>
                        {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                        {isCreate ? "Zimmeti Kaydet" : "Değişiklikleri Kaydet"}
                    </button>
                </div>
            </form>
        </div>
    );
}