"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { revealSensitive, type PersonnelProfile } from "@/lib/personnel";
import {
    Field, FieldGrid, InputField, Section, SensitiveValue,
    TextArea, TextInput, Value,
} from "../person-card-ui";
import type { EditProps } from "../person-sections";

const digits = (value: string) => value.replace(/\D/g, "");

function validTcNo(value: string): boolean {
    if (!/^[1-9]\d{10}$/.test(value)) return false;
    const d = value.split("").map(Number);
    const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
    const even = d[1]! + d[3]! + d[5]! + d[7]!;
    const d10 = (((odd * 7 - even) % 10) + 10) % 10;
    const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
    return d[9] === d10 && d[10] === d11;
}

function validIban(value: string): boolean {
    if (!/^TR\d{24}$/.test(value)) return false;
    const r = (value.slice(4) + value.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
    let rem = 0;
    for (const ch of r) rem = (rem * 10 + Number(ch)) % 97;
    return rem === 1;
}

function identityFieldError(key: "tcNo" | "iban", draft: NonNullable<EditProps["draft"]>): string | undefined {
    if (key === "tcNo") {
        return !draft.clearTcNo && draft.tcNo.trim() && !validTcNo(digits(draft.tcNo))
            ? "Geçersiz TC kimlik no (11 hane ve kontrol haneleri tutmalı)."
            : undefined;
    }
    if (draft.clearIban || !draft.iban.trim()) return undefined;
    const iban = draft.iban.replace(/\s+/g, "").toUpperCase();
    if (!/^TR\d{24}$/.test(iban)) return "IBAN, TR ile birlikte 26 karakter (TR + 24 rakam) olmalıdır.";
    return validIban(iban) ? undefined : "IBAN kontrol basamakları geçersiz. Lütfen numarayı kontrol edin.";
}

function Saved({ value }: { value: string }) {
    return <>Kayıtlı: <span className="font-mono font-medium tracking-wide text-foreground">{value}</span></>;
}
function Ok({ children }: { children: ReactNode }) {
    return <span className="text-emerald-700 dark:text-emerald-400">✓ {children}</span>;
}

export function IdentityCard({
    userId,
    profile,
    editing,
    draft,
    errors = {},
    set,
    ...edit
}: EditProps & { userId: number; profile: PersonnelProfile }) {
    const s = profile.sensitive!;

    const tcFull = draft ? digits(draft.tcNo).length === 11 : false;
    const ibanFull = draft ? digits(draft.iban).length === 24 : false;
    const tcError = errors.tcNo ?? (draft && tcFull ? identityFieldError("tcNo", draft) : undefined);
    const ibanError = errors.iban ?? (draft && ibanFull ? identityFieldError("iban", draft) : undefined);

    return (
        <Section
            id="pc-identity"
            title="Özlük"
            description="TC ve IBAN şifreli saklanır. Görüntüleme ve değişiklikler kayda geçer."
            editing={editing}
            {...edit}
        >
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <InputField
                        label="TC kimlik no"
                        error={tcError}
                        hint={
                            draft.clearTcNo ? (
                                "Kaydedince silinecek."
                            ) : tcFull ? (
                                <Ok>Geçerli TC kimlik no</Ok>
                            ) : s.tcNoMasked ? (
                                <Saved value={s.tcNoMasked} />
                            ) : (
                                "11 hane, sadece rakam"
                            )
                        }
                    >
                        {({ id, invalid }) => (
                            <div className="flex gap-1.5">
                                <TextInput
                                    id={id}
                                    inputMode="numeric"
                                    maxLength={11}
                                    autoComplete="off"
                                    placeholder={s.tcNoMasked ? "Yeni TC" : "11 haneli TC"}
                                    invalid={invalid}
                                    disabled={draft.clearTcNo}
                                    value={draft.tcNo}
                                    onChange={(v) => set("tcNo", digits(v).slice(0, 11))}
                                    className="font-mono tracking-wide"
                                />
                                {s.tcNoMasked && (
                                    <ClearToggle active={draft.clearTcNo} onToggle={() => { set("clearTcNo", !draft.clearTcNo); set("tcNo", ""); }} />
                                )}
                            </div>
                        )}
                    </InputField>
                    <InputField
                        label="IBAN"
                        wide
                        error={ibanError}
                        hint={
                            draft.clearIban ? (
                                "Kaydedince silinecek."
                            ) : ibanFull ? (
                                <Ok>Geçerli IBAN</Ok>
                            ) : s.ibanMasked ? (
                                <Saved value={s.ibanMasked} />
                            ) : (
                                "TR otomatik, 24 hane rakam"
                            )
                        }
                    >
                        {({ id, invalid }) => (
                            <div className="flex gap-1.5">
                                <IbanInput
                                    id={id}
                                    invalid={invalid}
                                    disabled={draft.clearIban}
                                    value={draft.iban}
                                    onChange={(v) => set("iban", v)}
                                />
                                {s.ibanMasked && (
                                    <ClearToggle active={draft.clearIban} onToggle={() => { set("clearIban", !draft.clearIban); set("iban", ""); }} />
                                )}
                            </div>
                        )}
                    </InputField>
                    <div className="col-span-full">
                        <InputField label="İkametgah adresi">
                            {({ id }) => <TextArea id={id} value={draft.address} onChange={(v) => set("address", v)} />}
                        </InputField>
                    </div>
                </div>
            ) : (
                <FieldGrid>
                    <Field label="TC kimlik no">
                        <SensitiveValue
                            label="TC kimlik no"
                            masked={s.tcNoMasked}
                            canReveal
                            onReveal={() => revealSensitive(userId, { field: "TC_NO" })}
                        />
                    </Field>
                    <Field label="IBAN">
                        <SensitiveValue
                            label="IBAN"
                            masked={s.ibanMasked}
                            canReveal
                            onReveal={() => revealSensitive(userId, { field: "IBAN" })}
                        />
                    </Field>
                    <Field label="İkametgah adresi" wide>
                        <Value>{s.address}</Value>
                    </Field>
                </FieldGrid>
            )}
        </Section>
    );
}

/** IBAN: "TR" sabit, sadece 24 rakam; "TR00 0000 …" gruplarıyla gösterir */
function IbanInput({
    id,
    value,
    onChange,
    invalid,
    disabled,
}: {
    id?: string;
    value: string;
    onChange: (value: string) => void;
    invalid?: boolean;
    disabled?: boolean;
}) {
    const n = value.replace(/^TR/i, "").replace(/\D/g, "").slice(0, 24);
    const shown = n.length > 2 ? `${n.slice(0, 2)} ${n.slice(2).replace(/(\d{4})(?=\d)/g, "$1 ")}` : n;
    return (
        <div
            className={cn(
                "flex h-8 w-full min-w-0 items-center overflow-hidden rounded-md border border-input bg-popover text-[13px] transition-colors focus-within:border-ring",
                invalid && "border-red-500 focus-within:border-red-500",
                disabled && "opacity-50",
            )}
        >
            <span className="flex h-full select-none items-center border-r border-input bg-secondary/60 px-2 font-mono font-semibold text-muted-foreground">
                TR
            </span>
            <input
                id={id}
                inputMode="numeric"
                autoComplete="off"
                disabled={disabled}
                aria-invalid={invalid || undefined}
                placeholder="00 0000 0000 0000 0000 0000 00"
                value={shown}
                onChange={(e) => {
                    const d = e.target.value.replace(/\D/g, "").slice(0, 24);
                    onChange(d ? `TR${d}` : "");
                }}
                className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono tracking-wide tabular-nums outline-none placeholder:text-subtle disabled:cursor-not-allowed"
            />
        </div>
    );
}

function ClearToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("h-8 shrink-0", active && "border-red-500 text-red-600 dark:text-red-400")}
            onClick={onToggle}
        >
            {active ? "Vazgeç" : "Sil"}
        </Button>
    );
}

