"use client";

import { useEffect, useId, useState } from "react";
import { Eye, EyeOff, Loader2, Mail, Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Person } from "@/lib/users";
import {
    addGmailAccount,
    deleteGmailAccount,
    revealGmailAccountPassword,
    revealSensitive,
    updateGmailAccount,
    type PersonnelGmailAccount,
    type PersonnelProfile,
} from "@/lib/personnel";
import {
    Field, FieldGrid, InputField, MiniButton, ReadonlyField,
    Section, SensitiveValue, SubHeading, TextInput, Value,
} from "../person-card-ui";
import type { EditProps } from "../person-sections";


const digits = (value: string) => value.replace(/\D/g, "");
const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

function formatPhone(raw: string): string {
    let d = raw.replace(/\D/g, "");
    if (d.startsWith("90")) d = d.slice(2);
    if (d && !d.startsWith("0")) d = `0${d}`;
    d = d.slice(0, 11);
    return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean).join(" ");
}

function useBlurErrors(editing: boolean, draft: EditProps["draft"], errors: NonNullable<EditProps["errors"]>) {
    const [blurred, setBlurred] = useState<Record<string, boolean>>({});
    if (!editing && Object.keys(blurred).length > 0) setBlurred({});
    const fieldError = (key: "extension" | "personalEmail" | "personalPhone") => {
        if (!draft) return undefined;
        if (key === "extension") return draft.extension.trim() && !/^\d{2,6}$/.test(draft.extension.trim()) ? "Dahili 2–6 haneli olmalı." : undefined;
        if (key === "personalEmail") return draft.personalEmail.trim() && !isEmail(draft.personalEmail.trim()) ? "Geçerli bir e-posta girin." : undefined;
        return draft.personalPhone.trim() && !/^0\d{10}$/.test(digits(draft.personalPhone)) ? "0 ile başlayan 11 haneli bir numara girin." : undefined;
    };
    return {
        blur: (key: "extension" | "personalEmail" | "personalPhone") => () => setBlurred((b) => ({ ...b, [key]: true })),
        live: (key: "extension" | "personalEmail" | "personalPhone") => errors[key] ?? (blurred[key] ? fieldError(key) : undefined),
    };
}

const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

function ClearToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
    return <Button type="button" variant="outline" size="sm" className={cn("h-8 shrink-0", active && "border-red-500 text-red-600")} onClick={onToggle}>{active ? "Vazgeç" : "Sil"}</Button>;
}

/** Şifre kutusu: sağdaki göz ile yazarken görünür/gizli yapılır */
function PasswordInput({
    id,
    value,
    onChange,
    placeholder,
    disabled,
    maxLength = 200,
}: {
    id?: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    disabled?: boolean;
    maxLength?: number;
}) {
    const [show, setShow] = useState(false);
    const visible = show && !disabled;

    return (
        <div
            className={cn(
                "flex h-8 w-full min-w-0 items-center overflow-hidden rounded-md border border-input bg-popover text-[13px] transition-colors focus-within:border-ring",
                disabled && "opacity-50",
            )}
        >
            <input
                id={id}
                type={visible ? "text" : "password"}
                autoComplete="new-password"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={maxLength}
                disabled={disabled}
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className={cn(
                    "h-full min-w-0 flex-1 bg-transparent px-2.5 outline-none placeholder:text-subtle disabled:cursor-not-allowed",
                    visible && "font-mono tracking-wide",
                )}
            />
            <button
                type="button"
                disabled={disabled}
                onClick={() => setShow((s) => !s)}
                aria-label={visible ? "Şifreyi gizle" : "Şifreyi göster"}
                aria-pressed={visible}
                title={visible ? "Şifreyi gizle" : "Şifreyi göster"}
                className="mr-1 flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
            >
                {visible ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
            </button>
        </div>
    );
}

export function ContactSection({
    person,
    profile,
    editing,
    draft,
    errors = {},
    set,
    ...edit
}: EditProps & { person: Person; profile: PersonnelProfile }) {
    const s = profile.sensitive;
    const canSeeSensitive = s !== null;
    const { blur, live } = useBlurErrors(editing, draft, errors);

    return (
        <Section id="pc-contact" title="İletişim" editing={editing} {...edit}>
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <SubHeading>Şirket</SubHeading>
                    <ReadonlyField label="Outlook e-posta (giriş)" note="Hesap bilgileri panelinden değişir.">
                        {person.email}
                    </ReadonlyField>
                    {canSeeSensitive && (
                        <InputField
                            label="Outlook şifresi"
                            hint={
                                draft.clearOutlookPassword
                                    ? "Kaydedince silinecek."
                                    : profile.hasOutlookPassword
                                        ? "Boş bırakılırsa değişmez."
                                        : "Kayıtlı şifre yok."
                            }
                        >
                            {({ id }) => (
                                <div className="flex gap-1.5">
                                    <PasswordInput
                                        id={id}
                                        placeholder={profile.hasOutlookPassword ? "Yeni şifre" : "Şifre"}
                                        disabled={draft.clearOutlookPassword}
                                        value={draft.outlookPassword}
                                        onChange={(v) => set("outlookPassword", v)}
                                    />
                                    {profile.hasOutlookPassword && (
                                        <ClearToggle
                                            active={draft.clearOutlookPassword}
                                            onToggle={() => {
                                                set("clearOutlookPassword", !draft.clearOutlookPassword);
                                                set("outlookPassword", "");
                                            }}
                                        />
                                    )}
                                </div>
                            )}
                        </InputField>
                    )}
                    <ReadonlyField label="Şirket cep" note="Hesap bilgileri panelinden değişir.">
                        {person.phone}
                    </ReadonlyField>
                    <InputField label="Dahili" error={live("extension")}>
                        {({ id, invalid }) => (
                            <TextInput
                                id={id}
                                inputMode="numeric"
                                maxLength={6}
                                autoComplete="off"
                                placeholder="Örn. 1204"
                                invalid={invalid}
                                value={draft.extension}
                                onChange={(v) => set("extension", digits(v).slice(0, 6))}
                                onBlur={blur("extension")}
                                className="tabular-nums"
                            />
                        )}
                    </InputField>
                    <GmailAccountsBlock
                        userId={profile.userId}
                        initialAccounts={profile.gmailAccounts ?? []}
                        legacyEmail={profile.companyGmail}
                        editing={editing}
                        canReveal={canSeeSensitive}
                    />
                </div>
            ) : (
                <FieldGrid>
                    <SubHeading>Şirket</SubHeading>
                    <Field label="Outlook e-posta (giriş)">
                        <a href={`mailto:${person.email}`} className="hover:underline">
                            {person.email}
                        </a>
                    </Field>
                    {canSeeSensitive && (
                        <Field label="Outlook şifresi">
                            <SensitiveValue
                                label="Outlook şifresi"
                                masked={profile.hasOutlookPassword ? "••••••••" : null}
                                canReveal
                                onReveal={() =>
                                    revealSensitive(profile.userId, { field: "OUTLOOK_PASSWORD" })
                                }
                            />
                        </Field>
                    )}
                    <Field label="Şirket cep">
                        {person.phone ? (
                            <a href={`tel:${person.phone.replace(/\s+/g, "")}`} className="tabular-nums hover:underline">
                                {person.phone}
                            </a>
                        ) : (
                            <Value>{null}</Value>
                        )}
                    </Field>
                    <Field label="Dahili">
                        <Value>{profile.extension}</Value>
                    </Field>
                    <GmailAccountsBlock
                        userId={profile.userId}
                        initialAccounts={profile.gmailAccounts ?? []}
                        legacyEmail={profile.companyGmail}
                        editing={editing}
                        canReveal={canSeeSensitive}
                    />
                </FieldGrid>
            )}
            {canSeeSensitive && (
                editing && draft ? (
                    <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        <SubHeading>Şahsi</SubHeading>
                        <InputField label="Şahsi e-posta" error={live("personalEmail")}>
                            {({ id, invalid }) => (
                                <TextInput
                                    id={id}
                                    type="email"
                                    inputMode="email"
                                    autoComplete="off"
                                    placeholder="ornek@mail.com"
                                    invalid={invalid}
                                    value={draft.personalEmail}
                                    onChange={(v) => set("personalEmail", v.replace(/\s/g, ""))}
                                    onBlur={blur("personalEmail")}
                                />
                            )}
                        </InputField>
                        <InputField label="Şahsi cep" error={live("personalPhone")}>
                            {({ id, invalid }) => (
                                <TextInput
                                    id={id}
                                    type="tel"
                                    inputMode="tel"
                                    autoComplete="off"
                                    placeholder="05xx xxx xx xx"
                                    invalid={invalid}
                                    value={draft.personalPhone}
                                    onChange={(v) => set("personalPhone", formatPhone(v))}
                                    onBlur={blur("personalPhone")}
                                    className="tabular-nums"
                                />
                            )}
                        </InputField>
                    </div>
                ) : (
                    <FieldGrid>
                        <SubHeading>Şahsi</SubHeading>
                        <Field label="Şahsi e-posta">
                            <Value>{s.personalEmail}</Value>
                        </Field>
                        <Field label="Şahsi cep">
                            {s.personalPhone ? (
                                <a href={`tel:${s.personalPhone.replace(/\s+/g, "")}`} className="tabular-nums hover:underline">
                                    {s.personalPhone}
                                </a>
                            ) : (
                                <Value>{null}</Value>
                            )}
                        </Field>
                    </FieldGrid>
                )
            )}
        </Section>
    );
}


type GmailDraft = { email: string; password: string; clearPassword: boolean };
const emptyGmailDraft = (): GmailDraft => ({ email: "", password: "", clearPassword: false });


function GmailAccountsBlock({
    userId,
    initialAccounts,
    legacyEmail,
    editing,
    canReveal,
}: {
    userId: number;
    initialAccounts: PersonnelGmailAccount[];
    legacyEmail: string | null;
    editing: boolean;
    canReveal: boolean;
}) {
    const [accounts, setAccounts] = useState(initialAccounts);
    // İletişim düzenlemeye açıldığında Gmail alanı da doğrudan düzenlenebilir.
    // Kayıt varsa ilk hesabı, yoksa boş bir yeni hesap formunu aç.
    const [editingId, setEditingId] = useState<number | "new" | null>(
        () => editing ? (initialAccounts[0]?.id ?? "new") : null,
    );
    const [draft, setDraft] = useState<GmailDraft>(() => ({
        email: editing ? (initialAccounts[0]?.email ?? "") : "",
        password: "",
        clearPassword: false,
    }));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setAccounts(initialAccounts);
    }, [initialAccounts]);

    function close() {
        setEditingId(null);
        setError(null);
        setDraft(emptyGmailDraft());
    }

    function open(item?: PersonnelGmailAccount) {
        setEditingId(item?.id ?? "new");
        setDraft({ email: item?.email ?? "", password: "", clearPassword: false });
        setConfirmDelete(null);
        setError(null);
    }

    async function saveAccount() {
        const email = draft.email.trim().toLowerCase();
        if (!isEmail(email) || !/@(gmail|googlemail)\.com$/i.test(email)) {
            setError("Geçerli bir @gmail.com adresi girin.");
            return;
        }
        if (!canReveal && (draft.password || draft.clearPassword)) {
            setError("Şifre düzenleme yetkiniz yok.");
            return;
        }
        setBusy(true);
        setError(null);
        try {
            if (editingId === "new") {
                const account = await addGmailAccount(userId, {
                    email,
                    ...(canReveal && draft.password ? { password: draft.password } : {}),
                });
                setAccounts((old) => [...old, account]);
            } else if (typeof editingId === "number") {
                const account = await updateGmailAccount(userId, editingId, {
                    email,
                    ...(canReveal && draft.clearPassword ? { password: null }
                        : canReveal && draft.password ? { password: draft.password } : {}),
                });
                setAccounts((old) => old.map((x) => x.id === account.id ? account : x));
            }
            close();
        } catch (e) {
            setError(errMsg(e, "Gmail hesabı kaydedilemedi."));
        } finally {
            setBusy(false);
        }
    }

    async function removeAccount(id: number) {
        setBusy(true);
        setError(null);
        try {
            await deleteGmailAccount(userId, id);
            setAccounts((old) => old.filter((x) => x.id !== id));
            setConfirmDelete(null);
        } catch (e) {
            setError(errMsg(e, "Gmail hesabı silinemedi."));
        } finally {
            setBusy(false);
        }
    }

    const showNewForm = editing && editingId === "new";
    const isEmpty = accounts.length === 0 && !showNewForm;
    const formProps = {
        draft,
        onChange: setDraft,
        canEditPassword: canReveal,
        busy,
        error,
        onCancel: close,
        onSave: () => void saveAccount(),
    };

    return (
        <div className="col-span-full flex min-w-0 flex-col gap-1 py-0.5">
            {/* Başlık + Ekle */}
            <div className="flex min-h-6 items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    Şirket Gmail
                    {accounts.length > 0 && (
                        <span className="rounded-full bg-secondary px-1.5 text-[10px] font-medium leading-4 tabular-nums">
                            {accounts.length}
                        </span>
                    )}
                </span>
                {editing && editingId !== "new" && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 gap-1 px-1.5 text-xs"
                        onClick={() => open()}
                        disabled={busy}
                    >
                        <Plus className="size-3.5" aria-hidden /> Hesap ekle
                    </Button>
                )}
            </div>

            {/* Boş durum */}
            {isEmpty &&
                (editing ? (
                    <p className="rounded-md border border-dashed border-border px-2.5 py-1.5 text-[13px] text-muted-foreground">
                        Henüz Gmail hesabı eklenmedi.
                    </p>
                ) : (
                    <span className="text-[13px] text-muted-foreground">—</span>
                ))}

            {/* Hesap listesi */}
            {(accounts.length > 0 || showNewForm) && (
                <div className="divide-y divide-secondary overflow-hidden rounded-md border border-border bg-card">
                    {accounts.map((account) => {
                        const isEditingThis = editing && editingId === account.id;
                        return (
                            <div key={account.id}>
                                {isEditingThis ? (
                                    <div className="bg-secondary/40 p-2">
                                        <GmailAccountForm {...formProps} hasPassword={account.hasPassword} />
                                    </div>
                                ) : (
                                    <div className="flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-1">
                                        <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                                        <a
                                            className="min-w-0 flex-1 basis-44 truncate text-[13px] font-medium hover:underline"
                                            href={`mailto:${account.email}`}
                                            title={account.email}
                                        >
                                            {account.email}
                                        </a>
                                        {canReveal && (
                                            <div className="shrink-0">
                                                <SensitiveValue
                                                    label={`${account.email} Gmail şifresi`}
                                                    masked={account.hasPassword ? "••••••••" : null}
                                                    canReveal
                                                    onReveal={() => revealGmailAccountPassword(userId, account.id)}
                                                />
                                            </div>
                                        )}
                                        {editing && editingId === null && confirmDelete !== account.id && (
                                            <div className="flex shrink-0 items-center gap-0.5">
                                                <MiniButton label={`${account.email} düzenle`} onClick={() => open(account)}>
                                                    <Pencil className="size-3.5" aria-hidden />
                                                </MiniButton>
                                                <MiniButton label={`${account.email} sil`} danger onClick={() => setConfirmDelete(account.id)}>
                                                    <Trash2 className="size-3.5" aria-hidden />
                                                </MiniButton>
                                            </div>
                                        )}
                                    </div>
                                )}
                                {editing && confirmDelete === account.id && (
                                    <div className="flex flex-wrap items-center gap-2 bg-red-50/60 px-2.5 py-1.5 text-xs dark:bg-red-950/30">
                                        <span className="mr-auto">Bu Gmail hesabı silinsin mi?</span>
                                        <Button type="button" variant="outline" size="sm" className="h-7" onClick={() => setConfirmDelete(null)} disabled={busy}>
                                            Vazgeç
                                        </Button>
                                        <Button type="button" size="sm" className="h-7 bg-red-600 text-white hover:bg-red-700" onClick={() => void removeAccount(account.id)} disabled={busy}>
                                            Sil
                                        </Button>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {showNewForm && (
                        <div className="bg-secondary/40 p-2">
                            <GmailAccountForm {...formProps} hasPassword={false} />
                        </div>
                    )}
                </div>
            )}

            {error && editingId === null && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            {!!legacyEmail && !accounts.some((a) => a.email.toLowerCase() === legacyEmail.toLowerCase()) && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                    Eski Gmail kaydı yeni hesap listesine henüz aktarılmamış: {legacyEmail}. Veritabanı aktarımını kontrol edin.
                </p>
            )}
        </div>
    );
}

function GmailAccountForm({
    draft,
    onChange,
    canEditPassword,
    hasPassword,
    busy,
    error,
    onCancel,
    onSave,
}: {
    draft: GmailDraft;
    onChange: (v: GmailDraft) => void;
    canEditPassword: boolean;
    hasPassword: boolean;
    busy: boolean;
    error: string | null;
    onCancel: () => void;
    onSave: () => void;
}) {
    const emailId = useId();
    const passId = useId();

    return (
        <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
                <div className="min-w-[190px] flex-1">
                    <label htmlFor={emailId} className="sr-only">Gmail adresi</label>
                    <TextInput
                        id={emailId}
                        type="email"
                        inputMode="email"
                        autoComplete="off"
                        maxLength={254}
                        placeholder="ornek@gmail.com"
                        value={draft.email}
                        onChange={(v) => onChange({ ...draft, email: v.replace(/\s/g, "") })}
                    />
                </div>
                {canEditPassword && (
                    <div className="flex min-w-[190px] flex-1 gap-1.5">
                        <label htmlFor={passId} className="sr-only">Gmail şifresi</label>
                        <PasswordInput
                            id={passId}
                            disabled={draft.clearPassword}
                            placeholder={
                                draft.clearPassword
                                    ? "Kaydedince silinecek"
                                    : hasPassword
                                        ? "Yeni şifre (boşsa değişmez)"
                                        : "Şifre (isteğe bağlı)"
                            }
                            value={draft.password}
                            onChange={(v) => onChange({ ...draft, password: v })}
                        />
                        {hasPassword && (
                            <ClearToggle
                                active={draft.clearPassword}
                                onToggle={() =>
                                    onChange({ ...draft, clearPassword: !draft.clearPassword, password: "" })
                                }
                            />
                        )}
                    </div>
                )}
                <div className="flex shrink-0 items-center gap-1.5">
                    <Button type="button" size="sm" variant="outline" className="h-8" onClick={onCancel} disabled={busy}>
                        Vazgeç
                    </Button>
                    <Button type="button" size="sm" className="h-8 gap-1.5" onClick={onSave} disabled={busy}>
                        {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                        Kaydet
                    </Button>
                </div>
            </div>
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
    );
}

