"use client";

import { useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    addDependent, deleteDependent, updateDependent, revealSensitive,
    DEPENDENT_RELATION_LABELS,
    type Dependent, type DependentRelation,
} from "@/lib/personnel";
import {
    formatDate, InputField, MiniButton, orNull, Section, SelectInput,
    SensitiveValue, TextInput, Value,
} from "../person-card-ui";
import { DateField, todayIso } from "./date-field";
import type { Notify } from "../person-sections";

const digits = (v: string) => v.replace(/\D/g, "");
const lettersOnly = (v: string) => v.replace(/[^\p{L}\s'.-]/gu, "");
const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;
const options = <T extends string>(labels: Record<T, string>) =>
    (Object.keys(labels) as T[]).map(value => ({ value, label: labels[value] }));

function isValidTcNo(value: string): boolean {
    if (!/^[1-9]\d{10}$/.test(value)) return false;
    const d = value.split("").map(Number);
    const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
    const even = d[1]! + d[3]! + d[5]! + d[7]!;
    const d10 = (((odd * 7 - even) % 10) + 10) % 10;
    const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
    return d[9] === d10 && d[10] === d11;
}

function Saved({ value }: { value: string }) {
    return (
        <>
            Kayıtlı:{" "}
            <span className="font-mono font-medium tracking-wide text-foreground">{value}</span>
        </>
    );
}

function Ok({ children }: { children: React.ReactNode }) {
    return <span className="text-emerald-700 dark:text-emerald-400">✓ {children}</span>;
}

function ClearToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("h-8 shrink-0", active && "border-red-500 text-red-600")}
            onClick={onToggle}
        >
            {active ? "Vazgeç" : "Sil"}
        </Button>
    );
}

/* ------------------------------- Aile ------------------------------ */

type DependentDraft = {
    relation: DependentRelation;
    fullName: string;
    tcNo: string; // boş = değiştirme (düzenlemede)
    clearTcNo: boolean;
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

    function open(item: Dependent | null) {
        setEditingId(item ? item.id : "new");
        setDraft({
            relation: item?.relation ?? (items.some((i) => i.relation === "SPOUSE") ? "CHILD" : "SPOUSE"),
            fullName: item?.fullName ?? "",
            tcNo: "",
            clearTcNo: false,
            birthDate: item?.birthDate ?? "",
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
        const tc = digits(draft.tcNo);
        if (!draft.clearTcNo && tc && !isValidTcNo(tc)) {
            setError("Geçerli bir T.C. kimlik numarası girin.");
            return;
        }

        setBusy(true);
        try {
            if (editingId === "new") {
                const row = await addDependent(userId, {
                    relation: draft.relation,
                    fullName: orNull(draft.fullName),
                    tcNo: tc || null,
                    birthDate: draft.birthDate || null,
                });
                onChange([...items, row]);
            } else {
                const row = await updateDependent(userId, editingId, {
                    relation: draft.relation,
                    fullName: orNull(draft.fullName),
                    birthDate: draft.birthDate || null,
                    ...(draft.clearTcNo ? { tcNo: null } : tc ? { tcNo: tc } : {}),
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

    const sorted = [...items].sort((a, b) =>
        a.relation === b.relation ? 0 : a.relation === "SPOUSE" ? -1 : 1,
    );

    return (
        <Section
            id="pc-family"
            title="Aile"
            description="Eş ve çocuklar"
            canEdit={canEdit && editingId === null}
            addLabel="Kişi ekle"
            onAdd={() => open(null)}
        >
            <div className="flex flex-col divide-y divide-secondary">
                {editingId === "new" && draft && (
                    <DependentForm draft={draft} setDraft={setDraft} error={error} busy={busy} onCancel={close} onSave={save} />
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
                            existingMasked={item.tcNoMasked}
                            onCancel={close}
                            onSave={save}
                        />
                    ) : (
                        <div key={item.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 py-2 first:pt-0 last:pb-0">
                            <div className="flex min-w-[160px] flex-1 flex-col">
                                <span className="text-sm font-medium">
                                    <Value>{item.fullName}</Value>
                                </span>
                                <span className="text-xs text-subtle">
                                    {DEPENDENT_RELATION_LABELS[item.relation]}
                                    {item.birthDate && ` · ${formatDate(item.birthDate)}`}
                                </span>
                            </div>
                            <div className="flex min-w-[180px] flex-col gap-0.5">
                                <span className="text-xs text-subtle">TC kimlik no</span>
                                <SensitiveValue
                                    label={`${item.fullName ?? "Kişi"} TC`}
                                    masked={item.tcNoMasked}
                                    canReveal
                                    onReveal={() =>
                                        revealSensitive(userId, { field: "DEPENDENT_TC_NO", dependentId: item.id })
                                    }
                                />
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
    existingMasked,
    onCancel,
    onSave,
}: {
    draft: DependentDraft;
    setDraft: React.Dispatch<React.SetStateAction<DependentDraft | null>>;
    error: string | null;
    busy: boolean;
    existingMasked?: string | null;
    onCancel: () => void;
    onSave: () => void;
}) {
    const up = <K extends keyof DependentDraft>(k: K, v: DependentDraft[K]) =>
        setDraft((d) => (d ? { ...d, [k]: v } : d));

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
                <InputField label="Ad soyad">
                    {({ id }) => <TextInput id={id} autoFocus value={draft.fullName} onChange={(v) => up("fullName", lettersOnly(v))} />}
                </InputField>
                <InputField
                    label="TC kimlik no"
                    hint={draft.clearTcNo ? "Kaydedince silinecek." : digits(draft.tcNo).length === 11 && isValidTcNo(digits(draft.tcNo)) ? <Ok>Geçerli</Ok> : existingMasked ? <Saved value={existingMasked} /> : undefined}
                >
                    {({ id }) => (
                        <div className="flex gap-1.5">
                            <TextInput
                                id={id}
                                inputMode="numeric"
                                maxLength={11}
                                autoComplete="off"
                                placeholder={existingMasked ? "Yeni TC" : "11 haneli TC"}
                                disabled={draft.clearTcNo}
                                value={draft.tcNo}
                                onChange={(v) => up("tcNo", digits(v).slice(0, 11))}
                                className="font-mono"
                            />
                            {existingMasked && (
                                <ClearToggle active={draft.clearTcNo} onToggle={() => setDraft((d) => d && { ...d, clearTcNo: !d.clearTcNo, tcNo: "" })} />
                            )}
                        </div>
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
