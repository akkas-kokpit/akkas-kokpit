"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, CircleAlert, Clock, MapPin, Pencil, Plus, Tag, X } from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    createLocation,
    createPurpose,
    createRoom,
    fetchVisitSettings,
    updateLocation,
    updatePurpose,
    updateRoom,
    type SettingItem,
    type VisitSettings,
} from "@/lib/visitors";

/**
 * Ziyaretçi Ayarları: lokasyonlar, her lokasyonun toplantı yerleri ve
 * ziyaret amaçları. Bu listeler firmaya özel; formlardaki seçenekler buradan
 * gelir. Kayıtlar silinmez, pasife alınır (eski ziyaretlerde görünmeye devam eder).
 */
export function VisitorSettingsScreen() {
    const [settings, setSettings] = useState<VisitSettings | null>(null);
    const [error, setError] = useState<string | null>(null);
    const { toasts, showToast, dismissToast } = useToasts();

    const load = useCallback(async () => {
        try {
            setSettings(await fetchVisitSettings());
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
        <div className="compact-scale flex flex-col gap-3">
            <Toaster toasts={toasts} onDismiss={dismissToast} />

            <header className="flex flex-col gap-0.5 rounded-2xl border border-border bg-card px-4 py-2.5">
                <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Ziyaretçi Ayarları</h1>
                <p className="text-sm text-muted-foreground">
                    Ziyaretçi formlarındaki lokasyon, toplantı yeri ve ziyaret amacı seçenekleri. Kullanılmayanı
                    silmek yerine pasife al; eski kayıtlarda görünmeye devam eder.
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
                <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                    <section className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-3 sm:p-4">
                        <div className="flex flex-col gap-0.5">
                            <h2 className="flex items-center gap-2 text-base font-semibold">
                                <MapPin className="size-4 text-muted-foreground" aria-hidden />
                                Lokasyonlar ve toplantı yerleri
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                Tek lokasyon varsa formlarda lokasyon sorulmaz. Toplantı yeri seçmek isteğe bağlıdır.
                            </p>
                        </div>

                        {settings.locations.map((location) => (
                            <div key={location.id} className="flex flex-col gap-1.5 rounded-xl border border-border p-2.5">
                                <EditableRow
                                    item={location}
                                    strong
                                    onRename={(name) => save(() => updateLocation(location.id, { name }), "Lokasyon güncellendi.")}
                                    onToggle={() =>
                                        save(
                                            () => updateLocation(location.id, { isActive: !location.isActive }),
                                            location.isActive ? "Lokasyon pasife alındı." : "Lokasyon yeniden açıldı.",
                                        )
                                    }
                                />
                                <AutoCheckoutRow
                                    // Kaydedilince yeni değerle baştan kurulur
                                    key={location.autoCheckoutTime ?? "off"}
                                    value={location.autoCheckoutTime}
                                    onSave={(autoCheckoutTime) =>
                                        save(
                                            () => updateLocation(location.id, { autoCheckoutTime }),
                                            autoCheckoutTime
                                                ? `Otomatik çıkış saati ${autoCheckoutTime} olarak kaydedildi.`
                                                : "Otomatik çıkış kapatıldı.",
                                        )
                                    }
                                />
                                <ul className="flex flex-col border-l-2 border-border pl-3">
                                    {location.rooms.map((room) => (
                                        <li key={room.id}>
                                            <EditableRow
                                                item={room}
                                                capacity={room.capacity}
                                                onRename={(name, capacity) =>
                                                    save(() => updateRoom(room.id, { name, capacity }), "Toplantı yeri güncellendi.")
                                                }
                                                onToggle={() =>
                                                    save(
                                                        () => updateRoom(room.id, { isActive: !room.isActive }),
                                                        room.isActive ? "Toplantı yeri pasife alındı." : "Toplantı yeri yeniden açıldı.",
                                                    )
                                                }
                                            />
                                        </li>
                                    ))}
                                    <li>
                                        <AddRow
                                            placeholder="Toplantı yeri adı (örn. Toplantı Odası 1)"
                                            withCapacity
                                            label="Toplantı yeri ekle"
                                            onAdd={(name, capacity) =>
                                                save(
                                                    () => createRoom({ locationId: location.id, name, capacity }),
                                                    "Toplantı yeri eklendi.",
                                                )
                                            }
                                        />
                                    </li>
                                </ul>
                            </div>
                        ))}

                        <AddRow
                            placeholder="Lokasyon adı (örn. Ankara Şube)"
                            label="Lokasyon ekle"
                            onAdd={(name) => save(() => createLocation(name), "Lokasyon eklendi.")}
                        />
                    </section>

                    <section className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-3 sm:p-4">
                        <h2 className="flex items-center gap-2 text-base font-semibold">
                            <Tag className="size-4 text-muted-foreground" aria-hidden />
                            Ziyaret amaçları
                        </h2>
                        <ul className="flex flex-col">
                            {settings.purposes.map((purpose) => (
                                <li key={purpose.id}>
                                    <EditableRow
                                        item={purpose}
                                        onRename={(name) => save(() => updatePurpose(purpose.id, { name }), "Ziyaret amacı güncellendi.")}
                                        onToggle={() =>
                                            save(
                                                () => updatePurpose(purpose.id, { isActive: !purpose.isActive }),
                                                purpose.isActive ? "Ziyaret amacı pasife alındı." : "Ziyaret amacı yeniden açıldı.",
                                            )
                                        }
                                    />
                                </li>
                            ))}
                        </ul>
                        <AddRow
                            placeholder="Yeni ziyaret amacı (örn. Denetim)"
                            label="Ziyaret amacı ekle"
                            onAdd={(name) => save(() => createPurpose(name), "Ziyaret amacı eklendi.")}
                        />
                    </section>
                </div>
            )}
        </div>
    );
}

/* ---------- Satırlar ---------- */

const inputClass = "h-8 rounded-lg border border-input bg-background px-2.5 text-sm placeholder:text-subtle";

/**
 * Lokasyonun otomatik çıkış saati: açıkken içeride görünen ziyaretler bu saatte
 * "otomatik çıkış" olarak kapanır. Kapalıysa çıkışı unutulan kayıt içeride kalır.
 */
function AutoCheckoutRow({
    value,
    onSave,
}: {
    value: string | null;
    onSave: (value: string | null) => Promise<string | null>;
}) {
    const [enabled, setEnabled] = useState(value !== null);
    const [time, setTime] = useState(value ?? "18:00");
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const next = enabled ? time : null;
    const isDirty = next !== value;

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!isDirty || isSaving) return;
        if (enabled && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
            setError("Saati SS:DD biçiminde girin.");
            return;
        }
        setIsSaving(true);
        setError(await onSave(next));
        setIsSaving(false);
    }

    return (
        <form onSubmit={submit} className="flex flex-col gap-1 rounded-lg bg-secondary/40 px-2.5 py-1.5">
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <Clock className="size-4 text-muted-foreground" aria-hidden />
                <label className="flex items-center gap-2">
                    <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => {
                            setEnabled(e.target.checked);
                            setError(null);
                        }}
                        className="size-4 accent-primary"
                    />
                    Otomatik çıkış
                </label>
                {enabled ? (
                    <input
                        type="time"
                        aria-label="Otomatik çıkış saati"
                        value={time}
                        onChange={(e) => {
                            setTime(e.target.value);
                            setError(null);
                        }}
                        className="h-7 rounded-md border border-input bg-background px-2 text-sm"
                    />
                ) : (
                    <span className="text-xs text-muted-foreground">Kapalı</span>
                )}
                {isDirty && (
                    <Button type="submit" size="sm" disabled={isSaving}>
                        {isSaving ? "Kaydediliyor..." : "Kaydet"}
                    </Button>
                )}
            </div>
            <p className="text-xs text-muted-foreground">
                {enabled
                    ? `Çıkışı verilmeyen ziyaretçiler ${time || "bu saatte"} otomatik çıkış yapmış sayılır.`
                    : "Çıkışı verilmeyen ziyaretçiler çıkış verilene kadar içeride görünür."}
            </p>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
    );
}

function parseCapacity(value: string): number | null | "invalid" {
    if (!value.trim()) return null;
    const number = Number(value);
    return Number.isInteger(number) && number >= 1 && number <= 1000 ? number : "invalid";
}

function EditableRow({
    item,
    capacity,
    strong = false,
    onRename,
    onToggle,
}: {
    item: SettingItem;
    /** Verilirse (oda) kapasite de düzenlenir */
    capacity?: number | null;
    strong?: boolean;
    onRename: (name: string, capacity: number | null) => Promise<string | null>;
    onToggle: () => Promise<string | null>;
}) {
    const hasCapacity = capacity !== undefined;
    const [isEditing, setIsEditing] = useState(false);
    const [name, setName] = useState(item.name);
    const [cap, setCap] = useState(capacity ? String(capacity) : "");
    const [error, setError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);

    async function submit(event: FormEvent) {
        event.preventDefault();
        const parsed = parseCapacity(cap);
        if (!name.trim()) return setError("Ad boş olamaz.");
        if (parsed === "invalid") return setError("Kapasite 1 ile 1000 arasında olmalı.");
        setIsBusy(true);
        const message = await onRename(name.trim(), parsed);
        setIsBusy(false);
        if (message) setError(message);
        else setIsEditing(false);
    }

    async function toggle() {
        setIsBusy(true);
        const message = await onToggle();
        setIsBusy(false);
        setError(message);
    }

    if (isEditing) {
        return (
            <form onSubmit={submit} className="flex flex-col gap-1 py-0.5">
                <div className="flex flex-wrap items-center gap-2">
                    <input
                        aria-label="Ad"
                        autoFocus
                        maxLength={100}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className={cn(inputClass, "min-w-0 flex-1")}
                    />
                    {hasCapacity && (
                        <input
                            aria-label="Kapasite"
                            inputMode="numeric"
                            placeholder="Kişi"
                            value={cap}
                            onChange={(e) => setCap(e.target.value)}
                            className={cn(inputClass, "w-20")}
                        />
                    )}
                    <Button type="submit" size="icon-sm" aria-label="Kaydet" disabled={isBusy}>
                        <Check aria-hidden />
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Vazgeç"
                        onClick={() => {
                            setIsEditing(false);
                            setName(item.name);
                            setCap(capacity ? String(capacity) : "");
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
            <div className={cn("flex items-center gap-1.5 py-0.5", !item.isActive && "opacity-60")}>
                <span className={cn("min-w-0 flex-1 truncate text-sm", strong && "font-semibold")}>
                    {item.name}
                    {hasCapacity && capacity && (
                        <span className="ml-1.5 text-xs text-muted-foreground">{capacity} kişilik</span>
                    )}
                    {!item.isActive && (
                        <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            Pasif
                        </span>
                    )}
                </span>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${item.name} adını düzenle`}
                    onClick={() => setIsEditing(true)}
                >
                    <Pencil aria-hidden />
                </Button>
                <Button variant="outline" size="sm" onClick={() => void toggle()} disabled={isBusy}>
                    {item.isActive ? "Pasife al" : "Aktif et"}
                </Button>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    );
}

function AddRow({
    placeholder,
    label,
    withCapacity = false,
    onAdd,
}: {
    placeholder: string;
    label: string;
    withCapacity?: boolean;
    onAdd: (name: string, capacity: number | null) => Promise<string | null>;
}) {
    const [name, setName] = useState("");
    const [cap, setCap] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);

    async function submit(event: FormEvent) {
        event.preventDefault();
        const parsed = parseCapacity(cap);
        if (!name.trim()) return setError("Adı yazın.");
        if (parsed === "invalid") return setError("Kapasite 1 ile 1000 arasında olmalı.");
        setIsBusy(true);
        const message = await onAdd(name.trim(), parsed);
        setIsBusy(false);
        if (message) {
            setError(message);
            return;
        }
        setName("");
        setCap("");
        setError(null);
    }

    return (
        <form onSubmit={submit} className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    aria-label={label}
                    maxLength={100}
                    placeholder={placeholder}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={cn(inputClass, "min-w-0 flex-1")}
                />
                {withCapacity && (
                    <input
                        aria-label="Kapasite"
                        inputMode="numeric"
                        placeholder="Kişi"
                        value={cap}
                        onChange={(e) => setCap(e.target.value)}
                        className={cn(inputClass, "w-20")}
                    />
                )}
                <Button type="submit" variant="outline" size="sm" disabled={isBusy}>
                    <Plus aria-hidden />
                    Ekle
                </Button>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
    );
}