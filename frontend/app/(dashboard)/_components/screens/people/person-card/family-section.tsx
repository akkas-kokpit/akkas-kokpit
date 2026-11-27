"use client";

import { useState } from "react";
import { CalendarDays, Loader2, Pencil, Smartphone, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    addDependent, deleteDependent, updateDependent,
    DEPENDENT_RELATION_LABELS,
    type Dependent, type DependentRelation,
} from "@/lib/personnel";
import {
    formatDate, InputField, MiniButton, orNull, Section, SelectInput,
    TextInput, Value,
} from "../person-card-ui";
import { DateField, todayIso } from "./date-field";
import type { Notify } from "../person-sections";

const digits = (v: string) => v.replace(/\D/g, "");
const lettersOnly = (v: string) => v.replace(/[^\p{L}\s'.-]/gu, "");
const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;
const options = <T extends string>(labels: Record<T, string>) =>
    (Object.keys(labels) as T[]).map(value => ({ value, label: labels[value] }));

/** Türkiye telefonu: yazarken "0532 123 45 67" biçimine sokar (Acil durum ile aynı) */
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

type DraftErrors = Partial<Record<"fullName" | "phone", string>>;

/** Alan hataları: yazarken, alandan çıkınca ve kaydederken aynı kural */
function draftErrors(d: DependentDraft): DraftErrors {
    const e: DraftErrors = {};
    if (!d.fullName.trim()) e.fullName = "Ad soyad zorunlu.";
    const phone = d.phone.trim();
    if (phone && !isPhone(phone)) {
        e.phone = `Telefon 0 ile başlayan 11 haneli olmalı (şu an ${digits(phone).length} hane).`;
    }
    return e;
}

/** "YYYY-MM-DD" → bugünkü yaş */
function ageOf(birthDate: string): number | null {
    const [y, m, d] = birthDate.split("-").map(Number);
    if (!y || !m || !d) return null;
    const now = new Date();
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    return age >= 0 ? age : null;
}

/** Kayıt satırındaki tek bilgi: ikon + değer; boşsa soluk "yok" yazısı */
function RowInfo({
    icon: Icon,
    label,
    children,
}: {
    icon: typeof Smartphone;
    label: string;
    children: React.ReactNode;
}) {
    return (
        <div className="flex min-w-0 items-center gap-2 text-sm">
            <span
                aria-hidden
                className="flex size-7 shrink-0 items-center justify-center rounded-md bg-accent/60 text-primary"
            >
                <Icon className="size-3.5" />
            </span>
            <span className="sr-only">{label}: </span>
            {children}
        </div>
    );
}

function Ok({ children }: { children: React.ReactNode }) {
    return <span className="text-emerald-700 dark:text-emerald-400">✓ {children}</span>;
}

/** Listede sıra: eş, çocuklar, anne, baba (aynı yakınlıkta eklenme sırası korunur) */
const RELATION_ORDER: Record<DependentRelation, number> = {
    SPOUSE: 0,
    CHILD: 1,
    MOTHER: 2,
    FATHER: 3,
};

/* ------------------------------- Aile ------------------------------ */

type DependentDraft = {
    relation: DependentRelation;
    fullName: string;
    phone: string; // boş = temizle
    birthDate: string;
};

export function FamilySection({
    userId,
    items,
    canEdit,
    onChange,
    onNotify,
}: {
    userId: number;
    items: Dependent[];
    canEdit: boolean;
    onChange: (items: Dependent[]) => void;
    onNotify: Notify;
}) {
    const [editingId, setEditingId] = useState<number | "new" | null>(null);
    const [draft, setDraft] = useState<DependentDraft | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [confirmId, setConfirmId] = useState<number | null>(null);
    /** Kaydet'e basıldı: tüm alan hataları gösterilir */
    const [submitted, setSubmitted] = useState(false);

    function open(item: Dependent | null) {
        setEditingId(item ? item.id : "new");
        setDraft({
            relation: item?.relation ?? (items.some((i) => i.relation === "SPOUSE") ? "CHILD" : "SPOUSE"),
            fullName: item?.fullName ?? "",
            phone: item?.phone ? formatPhone(item.phone) : "",
            birthDate: item?.birthDate ?? "",
        });
        setError(null);
        setSubmitted(false);
        setConfirmId(null);
    }

    function close() {
        setEditingId(null);
        setDraft(null);
        setError(null);
        setSubmitted(false);
    }

    async function save() {
        if (!draft || editingId === null) return;
        setSubmitted(true);
        if (Object.keys(draftErrors(draft)).length > 0) return;
        const phone = draft.phone.trim();

        setBusy(true);
        try {
            if (editingId === "new") {
                const row = await addDependent(userId, {
                    relation: draft.relation,
                    fullName: orNull(draft.fullName),
                    phone: phone || null,
                    birthDate: draft.birthDate || null,
                });
                onChange([...items, row]);
            } else {
                const row = await updateDependent(userId, editingId, {
                    relation: draft.relation,
                    fullName: orNull(draft.fullName),
                    phone: phone || null,
                    birthDate: draft.birthDate || null,
                });
                onChange(items.map((i) => (i.id === row.id ? row : i)));
            }
            close();
            onNotify({ kind: "success", title: "Aile bilgisi kaydedildi." });
        } catch (err) {
            setError(errMsg(err, "Kaydedilemedi."));
        } finally {
            setBusy(false);
        }
    }

    async function remove(id: number) {
        setBusy(true);
        try {
            await deleteDependent(userId, id);
            onChange(items.filter((i) => i.id !== id));
            setConfirmId(null);
            onNotify({ kind: "success", title: "Kayıt silindi." });
        } catch (err) {
            onNotify({ kind: "error", title: "Silinemedi.", description: errMsg(err, "") });
        } finally {
            setBusy(false);
        }
    }

    const sorted = [...items].sort(
        (a, b) => RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation],
    );

    return (
        <Section
            id="pc-family"
            title="Aile"
            description="Eş, çocuklar, anne ve baba"
            canEdit={canEdit && editingId === null}
            addLabel="Kişi ekle"
            onAdd={() => open(null)}
        >
            <div className="flex flex-col divide-y divide-secondary">
                {editingId === "new" && draft && (
                    <DependentForm draft={draft} setDraft={setDraft} error={error} busy={busy} submitted={submitted} onCancel={close} onSave={save} />
                )}

                {sorted.length === 0 && editingId !== "new" && (
                    <p className="py-2 text-sm text-muted-foreground">Kayıt yok.</p>
                )}

                {sorted.map((item) =>
                    editingId === item.id && draft ? (
                        <DependentForm
                            key={item.id}
                            draft={draft}
                            setDraft={setDraft}
                            error={error}
                            busy={busy}
                            submitted={submitted}
                            onCancel={close}
                            onSave={save}
                        />
                    ) : (
                        <div
                            key={item.id}
                            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_auto]"
                        >
                            {/* Ad, yakınlık */}
                            <div className="flex min-w-0 items-center">
                                <div className="flex min-w-0 flex-col">
                                    <span className="truncate text-sm font-medium leading-5">
                                        <Value>{item.fullName}</Value>
                                    </span>
                                    <span className="w-fit rounded border border-border px-1 text-[10px] leading-4 text-subtle">
                                        {DEPENDENT_RELATION_LABELS[item.relation]}
                                    </span>
                                </div>
                            </div>

                            {/* Telefon ve doğum tarihi: telefonda adın altına iner */}
                            <div className="col-span-2 row-start-2 flex flex-wrap gap-x-6 gap-y-1.5 sm:contents">
                                <RowInfo icon={Smartphone} label="Telefon">
                                    {item.phone ? (
                                        <a
                                            href={`tel:${item.phone.replace(/\s+/g, "")}`}
                                            className="truncate tabular-nums hover:underline"
                                        >
                                            {item.phone}
                                        </a>
                                    ) : (
                                        <span className="text-subtle">Telefon yok</span>
                                    )}
                                </RowInfo>
                                <RowInfo icon={CalendarDays} label="Doğum tarihi">
                                    {item.birthDate ? (
                                        <span className="truncate tabular-nums">
                                            {formatDate(item.birthDate)}
                                            {ageOf(item.birthDate) !== null && (
                                                <span className="text-subtle"> · {ageOf(item.birthDate)} yaş</span>
                                            )}
                                        </span>
                                    ) : (
                                        <span className="text-subtle">Doğum tarihi yok</span>
                                    )}
                                </RowInfo>
                            </div>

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

function DependentForm({
    draft,
    setDraft,
    error,
    busy,
    submitted,
    onCancel,
    onSave,
}: {
    draft: DependentDraft;
    setDraft: React.Dispatch<React.SetStateAction<DependentDraft | null>>;
    error: string | null;
    busy: boolean;
    submitted: boolean;
    onCancel: () => void;
    onSave: () => void;
}) {
    const up = <K extends keyof DependentDraft>(k: K, v: DependentDraft[K]) =>
        setDraft((d) => (d ? { ...d, [k]: v } : d));

    // Hata, alandan çıkınca (ya da Kaydet'e basınca) görünür; sonra yazdıkça anlık güncellenir
    const [touched, setTouched] = useState<Record<keyof DraftErrors, boolean>>({
        fullName: false,
        phone: false,
    });
    const errors = draftErrors(draft);
    const show = (k: keyof DraftErrors) => (submitted || touched[k] ? errors[k] : undefined);
    const touch = (k: keyof DraftErrors) => setTouched((t) => (t[k] ? t : { ...t, [k]: true }));

    return (
        <div className="my-1 flex flex-col gap-2.5 rounded-lg bg-secondary/40 p-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                <InputField label="Yakınlık">
                    {({ id }) => (
                        <SelectInput
                            id={id}
                            allowEmpty={false}
                            value={draft.relation}
                            onChange={(v) => up("relation", (v || "CHILD") as DependentRelation)}
                            options={options(DEPENDENT_RELATION_LABELS)}
                        />
                    )}
                </InputField>
                <InputField label="Ad soyad" error={show("fullName")}>
                    {({ id, invalid }) => (
                        <TextInput
                            id={id}
                            autoFocus
                            invalid={invalid}
                            value={draft.fullName}
                            onBlur={() => touch("fullName")}
                            onChange={(v) => up("fullName", lettersOnly(v))}
                        />
                    )}
                </InputField>
                <InputField
                    label="Telefon"
                    error={show("phone")}
                    hint={isPhone(draft.phone) ? <Ok>Geçerli</Ok> : undefined}
                >
                    {({ id, invalid }) => (
                        <TextInput
                            id={id}
                            invalid={invalid}
                            onBlur={() => touch("phone")}
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            placeholder="05xx xxx xx xx"
                            value={draft.phone}
                            onChange={(v) => up("phone", formatPhone(v))}
                            className="tabular-nums"
                        />
                    )}
                </InputField>
                <InputField label="Doğum tarihi">
                    {({ id }) => (
                        <DateField id={id} max={todayIso()} value={draft.birthDate} onChange={(v) => up("birthDate", v)} />
                    )}
                </InputField>
            </div>
            <FormFooter error={error} busy={busy} onCancel={onCancel} onSave={onSave} />
        </div>
    );
}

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
