"use client";

import { useState } from "react";
import { Loader2, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    addEmergencyContact,
    deleteEmergencyContact,
    updateEmergencyContact,
    type EmergencyContact,
} from "@/lib/personnel";
import { ConfirmDialog } from "../../../confirm-dialog";
import { InputField, Section, TextInput } from "../person-card-ui";
import type { Notify } from "../person-sections";
import { EditRuleInfo, EditWindowBadge, RecordActions } from "./record-actions";

const digits = (v: string) => v.replace(/\D/g, "");
const lettersOnly = (v: string) => v.replace(/[^\p{L}\s'.-]/gu, "");
const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

/** Türkiye telefonu: yazarken "0532 123 45 67" biçimine sokar */
function formatPhone(raw: string): string {
    let d = raw.replace(/\D/g, "");
    if (d.startsWith("90")) d = d.slice(2);
    if (d && !d.startsWith("0")) d = `0${d}`;
    d = d.slice(0, 11);
    return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)]
        .filter(Boolean)
        .join(" ");
}

/** 0 ile başlayan 11 hane (cep veya sabit hat) */
const isPhone = (v: string) => /^0\d{10}$/.test(digits(v));

/* ---------------------------- Acil durum --------------------------- */

type ContactDraft = { fullName: string; relationship: string; phone: string };

const RELATIONSHIP_SUGGESTIONS = ["Anne", "Baba", "Eş", "Kardeş", "Çocuk", "Akraba", "Arkadaş"];

/**
 * Acil durum kişileri: yetkili kişi yeni kayıt ekleyebilir. Kişi kartından
 * eklenen kayıt 7 gün boyunca buradan düzenlenip silinebilir, sonra kilitlenir.
 * Çalışanın Profilim'den eklediği kayda buradan dokunulamaz (Admin hariç).
 */
export function EmergencySection({
    userId,
    items,
    canEdit,
    onChange,
    onNotify,
}: {
    userId: number;
    items: EmergencyContact[];
    canEdit: boolean;
    onChange: (items: EmergencyContact[]) => void;
    onNotify: Notify;
}) {
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState<ContactDraft | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    /** Düzenlenen kaydın numarası (null = yeni kayıt ya da form kapalı) */
    const [editingId, setEditingId] = useState<number | null>(null);
    /** Silme onayı bekleyen kayıt */
    const [pendingDelete, setPendingDelete] = useState<EmergencyContact | null>(null);
    const [deleting, setDeleting] = useState(false);

    function open() {
        setEditingId(null);
        setAdding(true);
        setDraft({ fullName: "", relationship: "", phone: "" });
        setError(null);
    }

    function startEdit(item: EmergencyContact) {
        setAdding(false);
        setEditingId(item.id);
        setDraft({ fullName: item.fullName, relationship: item.relationship, phone: item.phone });
        setError(null);
    }

    function close() {
        setAdding(false);
        setEditingId(null);
        setDraft(null);
        setError(null);
    }

    async function save() {
        if (!draft || (!adding && editingId === null)) return;
        const input = {
            fullName: draft.fullName.trim(),
            relationship: draft.relationship.trim(),
            phone: draft.phone.trim(),
        };
        if (!input.fullName || !input.relationship || !input.phone) {
            setError("Ad soyad, yakınlık ve telefon zorunlu.");
            return;
        }
        if (!isPhone(input.phone)) {
            setError("Telefon 0 ile başlayan 11 haneli olmalı.");
            return;
        }

        setBusy(true);
        try {
            if (editingId !== null) {
                const row = await updateEmergencyContact(userId, editingId, input);
                onChange(items.map((i) => (i.id === row.id ? row : i)));
                onNotify({ kind: "success", title: "Acil durum kişisi güncellendi." });
            } else {
                const row = await addEmergencyContact(userId, input);
                onChange([...items, row]);
                onNotify({ kind: "success", title: "Acil durum kişisi kaydedildi." });
            }
            close();
        } catch (err) {
            setError(errMsg(err, "Kaydedilemedi."));
        } finally {
            setBusy(false);
        }
    }

    async function confirmDelete() {
        if (!pendingDelete) return;
        setDeleting(true);
        try {
            await deleteEmergencyContact(userId, pendingDelete.id);
            onChange(items.filter((i) => i.id !== pendingDelete.id));
            setPendingDelete(null);
            onNotify({ kind: "success", title: "Acil durum kişisi silindi." });
        } catch (err) {
            setPendingDelete(null);
            onNotify({ kind: "error", title: errMsg(err, "Silinemedi.") });
        } finally {
            setDeleting(false);
        }
    }

    const formOpen = adding || editingId !== null;

    const form = draft && (
        <div className="my-1 flex flex-col gap-2.5 rounded-lg bg-secondary/40 p-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <InputField label="Ad soyad">
                    {({ id }) => <TextInput id={id} autoFocus value={draft.fullName} onChange={(v) => setDraft({ ...draft, fullName: lettersOnly(v) })} />}
                </InputField>
                <InputField label="Yakınlık">
                    {({ id }) => (
                        <TextInput
                            id={id}
                            placeholder="Anne, eş, kardeş…"
                            value={draft.relationship}
                            onChange={(v) => setDraft({ ...draft, relationship: v })}
                        />
                    )}
                </InputField>
                <InputField label="Cep telefonu">
                    {({ id }) => <TextInput id={id} type="tel" inputMode="tel" placeholder="05xx xxx xx xx" value={draft.phone} onChange={(v) => setDraft({ ...draft, phone: formatPhone(v) })} className="tabular-nums" />}
                </InputField>
            </div>
            {/* Hızlı seçim: yakınlık (Profilim ile aynı) */}
            <div className="-mt-1 flex flex-wrap gap-1.5">
                {RELATIONSHIP_SUGGESTIONS.map((item) => (
                    <button
                        key={item}
                        type="button"
                        disabled={busy}
                        aria-pressed={draft.relationship === item}
                        onClick={() => setDraft({ ...draft, relationship: item })}
                        className={cn(
                            "rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:opacity-60",
                            draft.relationship === item
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {item}
                    </button>
                ))}
            </div>
            <FormFooter error={error} busy={busy} onCancel={close} onSave={save} />
        </div>
    );

    return (
        <Section
            id="pc-emergency"
            title="Acil durum"
            description="Acil durumda ulaşılacak yakınlar"
            canEdit={canEdit && !formOpen}
            addLabel="Kişi ekle"
            onAdd={open}
        >
            {canEdit && <EditRuleInfo kind="emergency" />}
            <div className="flex flex-col divide-y divide-secondary">
                {adding && form}
                {items.length === 0 && !adding && (
                    <p className="py-2 text-sm text-muted-foreground">Kayıt yok.</p>
                )}
                {items.map((item) => editingId === item.id ? (
                    <div key={item.id}>{form}</div>
                ) : (
                    // Sütunlar Aile sekmesiyle aynı: telefon adın hemen yanında
                    <div
                        key={item.id}
                        className="grid grid-cols-1 items-center gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_4rem]"
                    >
                        <div className="flex min-w-0 flex-col">
                            <span className="truncate text-sm font-medium leading-5">{item.fullName}</span>
                            <div className="flex flex-wrap items-center gap-1">
                                <span className="w-fit rounded border border-border px-1 text-[10px] leading-4 text-subtle">
                                    {item.relationship}
                                </span>
                                {canEdit && (
                                    <EditWindowBadge
                                        editableUntil={item.editableUntil}
                                        otherSource={item.source === "MY_PROFILE" ? "Çalışan ekledi" : undefined}
                                    />
                                )}
                            </div>
                        </div>
                        <div className="flex min-w-0 items-center gap-2 text-sm">
                            <span
                                aria-hidden
                                className="flex size-7 shrink-0 items-center justify-center rounded-md bg-accent/60 text-primary"
                            >
                                <Smartphone className="size-3.5" />
                            </span>
                            <span className="sr-only">Telefon: </span>
                            <a
                                href={`tel:${item.phone.replace(/\s+/g, "")}`}
                                className="truncate tabular-nums hover:underline"
                            >
                                {item.phone}
                            </a>
                        </div>
                        {/* Aile ile aynı hizada kalsın: 3. sütun boş */}
                        <span className="hidden sm:block" aria-hidden />

                        {/* Düzenle / sil (7 gün) ya da kilit */}
                        {canEdit && (
                            <RecordActions
                                canEdit={item.canEdit}
                                editableUntil={item.editableUntil}
                                disabled={formOpen}
                                lockedHint={
                                    item.source === "MY_PROFILE"
                                        ? "Bu kişiyi çalışan Profilim'den ekledi; yalnızca kendisi düzenleyip silebilir."
                                        : undefined
                                }
                                onEdit={() => startEdit(item)}
                                onDelete={() => setPendingDelete(item)}
                            />
                        )}
                    </div>
                ))}
            </div>

            <ConfirmDialog
                open={pendingDelete !== null}
                title="Acil durum kişisi silinsin mi?"
                confirmLabel="Sil"
                busyLabel="Siliniyor…"
                isBusy={deleting}
                onConfirm={confirmDelete}
                onCancel={() => setPendingDelete(null)}
            >
                {pendingDelete?.fullName ?? "Bu kişi"} acil durum kişilerinden silinecek. Bu işlem geri alınamaz.
            </ConfirmDialog>
        </Section>
    );
}

/* ----------------------------- Ortak ------------------------------- */

function FormFooter({
    error,
    busy,
    onCancel,
    onSave,
}: {
    error: string | null;
    busy: boolean;
    onCancel: () => void;
    onSave: () => void;
}) {
    return (
        <div className="flex flex-wrap items-center justify-end gap-2">
            {error && (
                <p className="mr-auto text-xs text-red-600 dark:text-red-400">{error}</p>
            )}
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={onCancel} disabled={busy}>
                Vazgeç
            </Button>
            <Button type="button" size="sm" className="h-8 gap-1.5" onClick={onSave} disabled={busy}>
                {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                Kaydet
            </Button>
        </div>
    );
}