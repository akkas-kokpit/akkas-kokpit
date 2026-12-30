"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { BellRing, Check, CircleAlert, Landmark, Package, Pencil, Plus, Truck, X } from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    createCarrier,
    createPackageType,
    fetchShipmentSettings,
    updateCarrier,
    updatePackageType,
    updateReminderDays,
    type ShipmentSettings,
} from "@/lib/shipments";

const PLACEHOLDER = "{takipNo}";

/**
 * Kargo Ayarları: kargo firmaları (takip sayfası adresiyle), paket türleri ve
 * gelen kargonun kaç iş günü sonra "geciken" sayılacağı. Listeler firmaya
 * özel; kayıtlar silinmez, pasife alınır. Lokasyonlar Ziyaretçi Ayarları'ndan.
 */
export function ShipmentSettingsScreen() {
    const [settings, setSettings] = useState<ShipmentSettings | null>(null);
    const [error, setError] = useState<string | null>(null);
    const { toasts, showToast, dismissToast } = useToasts();

    const load = useCallback(async () => {
        try {
            setSettings(await fetchShipmentSettings());
            setError(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Ayarlar yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    /** Kaydeder, listeyi yeniler; hata olursa mesajı döner */
    const save = useCallback(
        async (action: () => Promise<unknown>, success: string): Promise<string | null> => {
            try {
                await action();
                await load();
                showToast({ kind: "success", title: success });
                return null;
            } catch (err) {
                return err instanceof Error ? err.message : "Kaydedilemedi.";
            }
        },
        [load, showToast],
    );

    return (
        <div className="compact-scale flex flex-col gap-5">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <header className="flex flex-col gap-0.5 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl md:text-xl">Kargo Ayarları</h1>
                <p className="text-sm text-muted-foreground">
                    Kargo formlarındaki firma ve paket türü seçenekleri. Kullanılmayanı silmek yerine pasife al; eski
                    kayıtlarda görünmeye devam eder. Lokasyonlar Ziyaretçi Ayarları&apos;ndan yönetilir.
                </p>
            </header>

            {error && (
                <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}

            {!settings ? (
                <p className="text-sm text-muted-foreground">Yükleniyor...</p>
            ) : (
                <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
                        <div className="flex flex-col gap-0.5">
                            <h2 className="flex items-center gap-2 text-base font-semibold">
                                <Truck className="size-4 text-muted-foreground" aria-hidden />
                                Kargo firmaları
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                Takip adresinde <code className="rounded bg-secondary px-1 font-mono text-xs">{PLACEHOLDER}</code>{" "}
                                yerine takip numarası yazılır ve listede numara bu adrese bağlanır. Adres boşsa bağlantı
                                gösterilmez (kurye, elden teslim gibi).
                            </p>
                        </div>
                        <ul className="flex flex-col gap-1 divide-y divide-border/60">
                            {settings.carriers.map((carrier) => (
                                <li key={carrier.id} className="pt-1">
                                    <ItemRow
                                        name={carrier.name}
                                        isActive={carrier.isActive}
                                        detail={carrier.trackingUrl}
                                        detailLabel="Takip adresi"
                                        onSave={(name, trackingUrl) =>
                                            save(
                                                () => updateCarrier(carrier.id, { name, trackingUrl }),
                                                "Kargo firması güncellendi.",
                                            )
                                        }
                                        onToggle={() =>
                                            save(
                                                () => updateCarrier(carrier.id, { isActive: !carrier.isActive }),
                                                carrier.isActive ? "Kargo firması pasife alındı." : "Kargo firması yeniden açıldı.",
                                            )
                                        }
                                    />
                                </li>
                            ))}
                        </ul>
                        <AddCarrierRow
                            onAdd={(name, trackingUrl) =>
                                save(() => createCarrier({ name, trackingUrl }), "Kargo firması eklendi.")
                            }
                        />
                    </section>

                    <div className="flex flex-col gap-5">
                        <ReminderCard
                            key={settings.reminderDays}
                            value={settings.reminderDays}
                            onSave={(days) =>
                                save(() => updateReminderDays(days), `Hatırlatma süresi ${days} iş günü olarak kaydedildi.`)
                            }
                        />

                        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
                            <div className="flex flex-col gap-0.5">
                                <h2 className="flex items-center gap-2 text-base font-semibold">
                                    <Package className="size-4 text-muted-foreground" aria-hidden />
                                    Paket türleri
                                </h2>
                                <p className="text-sm text-muted-foreground">
                                    <Landmark className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
                                    işaretli türler (tebligat, resmi evrak) listede öne çıkar.
                                </p>
                            </div>
                            <ul className="flex flex-col gap-1">
                                {settings.packageTypes.map((item) => (
                                    <li key={item.id}>
                                        <PackageTypeRow
                                            name={item.name}
                                            isOfficial={item.isOfficial}
                                            isActive={item.isActive}
                                            onRename={(name) =>
                                                save(() => updatePackageType(item.id, { name }), "Paket türü güncellendi.")
                                            }
                                            onToggleOfficial={() =>
                                                save(
                                                    () => updatePackageType(item.id, { isOfficial: !item.isOfficial }),
                                                    item.isOfficial
                                                        ? `${item.name} artık öne çıkmayacak.`
                                                        : `${item.name} listede öne çıkacak.`,
                                                )
                                            }
                                            onToggle={() =>
                                                save(
                                                    () => updatePackageType(item.id, { isActive: !item.isActive }),
                                                    item.isActive ? "Paket türü pasife alındı." : "Paket türü yeniden açıldı.",
                                                )
                                            }
                                        />
                                    </li>
                                ))}
                            </ul>
                            <AddPackageTypeRow
                                onAdd={(name, isOfficial) =>
                                    save(() => createPackageType({ name, isOfficial }), "Paket türü eklendi.")
                                }
                            />
                        </section>
                    </div>
                </div>
            )}
        </div>
    );
}

/* ---------- Satırlar ---------- */

const inputClass = "h-9 rounded-lg border border-input bg-background px-2.5 text-sm placeholder:text-subtle";

function checkUrl(value: string): string | null {
    if (!value.trim()) return null;
    if (!/^https?:\/\/\S+$/i.test(value.trim())) return "Adres http:// ya da https:// ile başlamalı, boşluk içermemeli.";
    return null;
}

function ReminderCard({ value, onSave }: { value: number; onSave: (days: number) => Promise<string | null> }) {
    const [days, setDays] = useState(String(value));
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const parsed = Number(days);
    const isDirty = parsed !== value;

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) {
            setError("1 ile 30 arasında bir sayı girin.");
            return;
        }
        setIsSaving(true);
        setError(await onSave(parsed));
        setIsSaving(false);
    }

    return (
        <form onSubmit={submit} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
                <BellRing className="size-4 text-muted-foreground" aria-hidden />
                Bekleyen kargo hatırlatması
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>Gelen kargo</span>
                <input
                    type="number"
                    min={1}
                    max={30}
                    inputMode="numeric"
                    aria-label="İş günü"
                    value={days}
                    onChange={(e) => {
                        setDays(e.target.value);
                        setError(null);
                    }}
                    className={cn(inputClass, "w-16 text-center")}
                />
                <span>iş günü teslim alınmazsa geciken sayılsın.</span>
                {isDirty && (
                    <Button type="submit" size="sm" disabled={isSaving}>
                        {isSaving ? "Kaydediliyor..." : "Kaydet"}
                    </Button>
                )}
            </div>
            <p className="text-xs text-muted-foreground">
                Geciken kargolar resepsiyon ekranında turuncu görünür. Hafta sonu sayılmaz.
            </p>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
    );
}

/** Kargo firması satırı: ad ve takip adresi düzenlenir, pasife alınır */
function ItemRow({
    name,
    isActive,
    detail,
    detailLabel,
    onSave,
    onToggle,
}: {
    name: string;
    isActive: boolean;
    detail: string | null;
    detailLabel: string;
    onSave: (name: string, detail: string | null) => Promise<string | null>;
    onToggle: () => Promise<string | null>;
}) {
    const [isEditing, setIsEditing] = useState(false);
    const [value, setValue] = useState(name);
    const [url, setUrl] = useState(detail ?? "");
    const [error, setError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!value.trim()) return setError("Ad boş olamaz.");
        const urlError = checkUrl(url);
        if (urlError) return setError(urlError);
        setIsBusy(true);
        const message = await onSave(value.trim(), url.trim() || null);
        setIsBusy(false);
        if (message) setError(message);
        else setIsEditing(false);
    }

    async function toggle() {
        setIsBusy(true);
        setError(await onToggle());
        setIsBusy(false);
    }

    if (isEditing) {
        return (
            <form onSubmit={submit} className="flex flex-col gap-1.5 py-1.5">
                <div className="flex flex-wrap items-center gap-2">
                    <input
                        aria-label="Firma adı"
                        autoFocus
                        maxLength={100}
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        className={cn(inputClass, "w-48 md:w-60")}
                    />
                    <input
                        aria-label={detailLabel}
                        maxLength={300}
                        placeholder={`https://…${PLACEHOLDER} (boş: bağlantı yok)`}
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        className={cn(inputClass, "min-w-0 flex-1 font-mono text-xs")}
                    />
                    <Button type="submit" size="icon-lg" aria-label="Kaydet" disabled={isBusy}>
                        <Check aria-hidden />
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        aria-label="Vazgeç"
                        onClick={() => {
                            setIsEditing(false);
                            setValue(name);
                            setUrl(detail ?? "");
                            setError(null);
                        }}
                    >
                        <X aria-hidden />
                    </Button>
                </div>
                {url.trim() && !url.includes(PLACEHOLDER) && !checkUrl(url) && (
                    <p className="text-xs text-muted-foreground">
                        Adreste {PLACEHOLDER} yok: bağlantı numarasız açılır, numarayı sayfada elle yazmak gerekir.
                    </p>
                )}
                {error && <p className="text-xs text-destructive">{error}</p>}
            </form>
        );
    }

    return (
        <div className="flex flex-col gap-1">
            <div className={cn("flex items-center gap-2 py-1", !isActive && "opacity-60")}>
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">
                        {name}
                        {!isActive && (
                            <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                Pasif
                            </span>
                        )}
                    </span>
                    <span className="truncate font-mono text-[11px] text-muted-foreground" title={detail ?? undefined}>
                        {detail ?? "Takip bağlantısı yok"}
                    </span>
                </div>
                <Button variant="ghost" size="icon-lg" aria-label={`${name} düzenle`} onClick={() => setIsEditing(true)}>
                    <Pencil aria-hidden />
                </Button>
                <Button variant="outline" size="lg" onClick={() => void toggle()} disabled={isBusy}>
                    {isActive ? "Pasife al" : "Aktif et"}
                </Button>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    );
}

function AddCarrierRow({ onAdd }: { onAdd: (name: string, trackingUrl: string | null) => Promise<string | null> }) {
    const [name, setName] = useState("");
    const [url, setUrl] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!name.trim()) return setError("Firma adını yazın.");
        const urlError = checkUrl(url);
        if (urlError) return setError(urlError);
        setIsBusy(true);
        const message = await onAdd(name.trim(), url.trim() || null);
        setIsBusy(false);
        if (message) return setError(message);
        setName("");
        setUrl("");
        setError(null);
    }

    return (
        <form onSubmit={submit} className="flex flex-col gap-1 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    aria-label="Kargo firması ekle"
                    maxLength={100}
                    placeholder="Firma adı (örn. Kolay Gelsin)"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={cn(inputClass, "w-48 md:w-60")}
                />
                <input
                    aria-label="Takip adresi"
                    maxLength={300}
                    placeholder={`Takip adresi, isteğe bağlı (…${PLACEHOLDER})`}
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    className={cn(inputClass, "min-w-0 flex-1 font-mono text-xs")}
                />
                <Button type="submit" variant="outline" size="lg" disabled={isBusy}>
                    <Plus aria-hidden />
                    Ekle
                </Button>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
    );
}

function PackageTypeRow({
    name,
    isOfficial,
    isActive,
    onRename,
    onToggleOfficial,
    onToggle,
}: {
    name: string;
    isOfficial: boolean;
    isActive: boolean;
    onRename: (name: string) => Promise<string | null>;
    onToggleOfficial: () => Promise<string | null>;
    onToggle: () => Promise<string | null>;
}) {
    const [isEditing, setIsEditing] = useState(false);
    const [value, setValue] = useState(name);
    const [error, setError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);

    async function run(action: () => Promise<string | null>) {
        setIsBusy(true);
        setError(await action());
        setIsBusy(false);
    }

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!value.trim()) return setError("Ad boş olamaz.");
        setIsBusy(true);
        const message = await onRename(value.trim());
        setIsBusy(false);
        if (message) setError(message);
        else setIsEditing(false);
    }

    if (isEditing) {
        return (
            <form onSubmit={submit} className="flex flex-col gap-1 py-1">
                <div className="flex items-center gap-2">
                    <input
                        aria-label="Paket türü adı"
                        autoFocus
                        maxLength={100}
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        className={cn(inputClass, "min-w-0 flex-1")}
                    />
                    <Button type="submit" size="icon-lg" aria-label="Kaydet" disabled={isBusy}>
                        <Check aria-hidden />
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        aria-label="Vazgeç"
                        onClick={() => {
                            setIsEditing(false);
                            setValue(name);
                            setError(null);
                        }}
                    >
                        <X aria-hidden />
                    </Button>
                </div>
                {error && <p className="text-xs text-destructive">{error}</p>}
            </form>
        );
    }

    return (
        <div className="flex flex-col gap-1">
            <div className={cn("flex items-center gap-2 py-1", !isActive && "opacity-60")}>
                <span className="min-w-0 flex-1 truncate text-sm">
                    {name}
                    {!isActive && (
                        <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            Pasif
                        </span>
                    )}
                </span>
                <Button
                    variant="ghost"
                    size="icon-lg"
                    aria-pressed={isOfficial}
                    aria-label={isOfficial ? `${name}: öne çıkarmayı kapat` : `${name}: resmi evrak olarak öne çıkar`}
                    title={isOfficial ? "Resmi evrak: öne çıkıyor" : "Resmi evrak olarak öne çıkar"}
                    onClick={() => void run(onToggleOfficial)}
                    disabled={isBusy}
                    className={cn(isOfficial ? "text-rose-600 dark:text-rose-300" : "text-muted-foreground/60")}
                >
                    <Landmark aria-hidden />
                </Button>
                <Button variant="ghost" size="icon-lg" aria-label={`${name} adını düzenle`} onClick={() => setIsEditing(true)}>
                    <Pencil aria-hidden />
                </Button>
                <Button variant="outline" size="lg" onClick={() => void run(onToggle)} disabled={isBusy}>
                    {isActive ? "Pasife al" : "Aktif et"}
                </Button>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    );
}

function AddPackageTypeRow({ onAdd }: { onAdd: (name: string, isOfficial: boolean) => Promise<string | null> }) {
    const [name, setName] = useState("");
    const [isOfficial, setIsOfficial] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!name.trim()) return setError("Adı yazın.");
        setIsBusy(true);
        const message = await onAdd(name.trim(), isOfficial);
        setIsBusy(false);
        if (message) return setError(message);
        setName("");
        setIsOfficial(false);
        setError(null);
    }

    return (
        <form onSubmit={submit} className="flex flex-col gap-1.5 pt-1">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    aria-label="Paket türü ekle"
                    maxLength={100}
                    placeholder="Yeni paket türü (örn. Numune)"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={cn(inputClass, "min-w-0 flex-1")}
                />
                <Button type="submit" variant="outline" size="lg" disabled={isBusy}>
                    <Plus aria-hidden />
                    Ekle
                </Button>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                    type="checkbox"
                    checked={isOfficial}
                    onChange={(e) => setIsOfficial(e.target.checked)}
                    className="size-3.5 accent-primary"
                />
                Resmi evrak (listede öne çıksın)
            </label>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
    );
}