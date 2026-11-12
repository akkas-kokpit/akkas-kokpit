"use client";

import { useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    addEmergencyContact,
    deleteEmergencyContact,
    updateEmergencyContact,
    type EmergencyContact,
} from "@/lib/personnel";
import { InputField, MiniButton, Section, TextInput } from "../person-card-ui";
import type { Notify } from "../person-sections";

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
    const [editingId, setEditingId] = useState<number | "new" | null>(null);
    const [draft, setDraft] = useState<ContactDraft | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [confirmId, setConfirmId] = useState<number | null>(null);

    function open(item: EmergencyContact | null) {
        setEditingId(item ? item.id : "new");
        setDraft({
            fullName: item?.fullName ?? "",
            relationship: item?.relationship ?? "",
            phone: item?.phone ?? "",
        });
        setError(null);
        setConfirmId(null);
    }

    function close() {
        setEditingId(null);
        setDraft(null);
        setError(null);
    }

    async function save() {
        if (!draft || editingId === null) return;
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
            if (editingId === "new") {
                const row = await addEmergencyContact(userId, input);
                onChange([...items, row]);
            } else {
                const row = await updateEmergencyContact(userId, editingId, input);
                onChange(items.map((i) => (i.id === row.id ? row : i)));
            }
            close();
            onNotify({ kind: "success", title: "Acil durum kişisi kaydedildi." });
        } catch (err) {
            setError(errMsg(err, "Kaydedilemedi."));
        } finally {
            setBusy(false);
        }
    }

    async function remove(id: number) {
        setBusy(true);
        try {
            await deleteEmergencyContact(userId, id);
            onChange(items.filter((i) => i.id !== id));
            setConfirmId(null);
            onNotify({ kind: "success", title: "Kayıt silindi." });
        } catch (err) {
            onNotify({ kind: "error", title: "Silinemedi.", description: errMsg(err, "") });
        } finally {
            setBusy(false);
        }
    }

    const form = draft && (
        <div className="my-1 flex flex-col gap-2.5 rounded-lg bg-secondary/40 p-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <InputField label="Ad soyad">
                    {({ id }) => <TextInput id={id} autoFocus value={draft.fullName} onChange={(v) => setDraft({ ...draft, fullName: lettersOnly(v) })} />}
                </InputField>
                <InputField label="Yakınlık">
                    {({ id }) => (
                        <>
                            <TextInput id={id} list="pc-relationships" value={draft.relationship} onChange={(v) => setDraft({ ...draft, relationship: v })} />
                            <datalist id="pc-relationships">
                                {RELATIONSHIP_SUGGESTIONS.map((r) => (
                                    <option key={r} value={r} />
                                ))}
                            </datalist>
                        </>
                    )}
                </InputField>
                <InputField label="Cep telefonu">
                    {({ id }) => <TextInput id={id} type="tel" inputMode="tel" placeholder="05xx xxx xx xx" value={draft.phone} onChange={(v) => setDraft({ ...draft, phone: formatPhone(v) })} className="tabular-nums" />}
                </InputField>
            </div>
            <FormFooter error={error} busy={busy} onCancel={close} onSave={save} />
        </div>
    );

    return (
        <Section
            id="pc-emergency"
            title="Acil durum"
            description="Acil durumda ulaşılacak yakınlar"
            canEdit={canEdit && editingId === null}
            addLabel="Kişi ekle"
            onAdd={() => open(null)}
        >
            <div className="flex flex-col divide-y divide-secondary">
                {editingId === "new" && form}
                {items.length === 0 && editingId !== "new" && (
                    <p className="py-2 text-sm text-muted-foreground">Kayıt yok.</p>
                )}
                {items.map((item) =>
                    editingId === item.id ? (
                        <div key={item.id}>{form}</div>
                    ) : (
                        <div key={item.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 py-2 first:pt-0 last:pb-0">
                            <div className="flex min-w-[160px] flex-1 flex-col">
                                <span className="text-sm font-medium">{item.fullName}</span>
                                <span className="text-xs text-subtle">{item.relationship}</span>
                            </div>
                            <a href={`tel:${item.phone.replace(/\s+/g, "")}`} className="text-sm tabular-nums hover:underline">
                                {item.phone}
                            </a>
                            {canEdit && editingId === null && (
                                <RowActions
                                    confirming={confirmId === item.id}
                                    busy={busy}
                                    onEdit={() => open(item)}
                                    onAskDelete={() => setConfirmId(item.id)}
                                    onCancelDelete={() => setConfirmId(null)}
                                    onDelete={() => void remove(item.id)}
                                />
                            )}
                        </div>
                    ),
                )}
            </div>
        </Section>
    );
}

/* ----------------------------- Ortak ------------------------------- */

function RowActions({
    confirming,
    busy,
    onEdit,
    onAskDelete,
    onCancelDelete,
    onDelete,
}: {
    confirming: boolean;
    busy: boolean;
    onEdit: () => void;
    onAskDelete: () => void;
    onCancelDelete: () => void;
    onDelete: () => void;
}) {
    if (confirming) {
        return (
            <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Silinsin mi?</span>
                <Button type="button" size="sm" variant="outline" className="h-7" onClick={onCancelDelete} disabled={busy}>
                    Vazgeç
                </Button>
                <Button
                    type="button"
                    size="sm"
                    className="h-7 bg-red-600 text-white hover:bg-red-700"
                    onClick={onDelete}
                    disabled={busy}
                >
                    Sil
                </Button>
            </div>
        );
    }
    return (
        <div className="flex items-center gap-0.5">
            <MiniButton label="Düzenle" onClick={onEdit}>
                <Pencil className="size-3.5" aria-hidden />
            </MiniButton>
            <MiniButton label="Sil" danger onClick={onAskDelete}>
                <Trash2 className="size-3.5" aria-hidden />
            </MiniButton>
        </div>
    );
}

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
