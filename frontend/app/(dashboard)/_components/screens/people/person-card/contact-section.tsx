"use client";

import { Children, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, Mail, PhoneCall, Plus, Pencil, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Person } from "@/lib/users";
import {
    addGmailAccount,
    deleteGmailAccount,
    revealGmailAccountPassword,
    revealSensitive,
    updateGmailAccount,
    type AccountKind,
    type PersonnelGmailAccount,
    type PersonnelProfile,
    PERSONAL_EMAIL_MAX,
    PLATE_RE,
} from "@/lib/personnel";
import {
    InputField, MiniButton, ReadonlyField,
    Section, SensitiveValue, TextInput,
} from "../person-card-ui";
import type { EditProps } from "../person-sections";
import { formatPhoneInput } from "@/lib/phone";
import { formatPhone as formatPhoneDisplay } from "@/lib/phone";


const digits = (value: string) => value.replace(/\D/g, "");
/** Türkçe karakter (ç, ş, ı...) gibi ASCII dışı harfler */
const NON_ASCII = /[^\x21-\x7E]/;
const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

function formatPhone(raw: string): string {
    return formatPhoneInput(raw);
}

type ContactKey = "extension" | "personalEmails" | "personalPhone" | "personalVehiclePlate";

function useBlurErrors(editing: boolean, draft: EditProps["draft"], errors: NonNullable<EditProps["errors"]>) {
    const [blurred, setBlurred] = useState<Record<string, boolean>>({});
    if (!editing && Object.keys(blurred).length > 0) setBlurred({});
    const fieldError = (key: ContactKey) => {
        if (!draft) return undefined;
        if (key === "extension") return draft.extension.trim() && !/^\d{2,6}$/.test(draft.extension.trim()) ? "Dahili 2–6 haneli olmalı." : undefined;
        if (key === "personalEmails") {
            const list = draft.personalEmails.map((v) => v.trim()).filter(Boolean);
            if (list.some((v) => NON_ASCII.test(v))) return "E-posta adresinde Türkçe karakter olamaz.";
            const bad = list.find((v) => !isEmail(v));
            return bad ? `Geçerli bir e-posta girin: ${bad}` : undefined;
        }
        if (key === "personalVehiclePlate") {
            const v = draft.personalVehiclePlate.replace(/\s/g, "").toLocaleUpperCase("en-US");
            return v && !PLATE_RE.test(v) ? "Plaka 34 ABC 123 biçiminde olmalı." : undefined;
        }
        return draft.personalPhone.trim() && !/^0\d{10}$/.test(digits(draft.personalPhone)) ? "0 ile başlayan 11 haneli bir numara girin." : undefined;
    };
    return {
        blur: (key: ContactKey) => () => setBlurred((b) => ({ ...b, [key]: true })),
        live: (key: ContactKey) => errors[key] ?? (blurred[key] ? fieldError(key) : undefined),
    };
}

const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

function ClearToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
    return <Button type="button" variant="outline" size="sm" className={cn("h-8 shrink-0", active && "border-red-500 text-red-600 dark:text-red-400")} onClick={onToggle}>{active ? "Vazgeç" : "Sil"}</Button>;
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
                <div className="grid gap-2.5 md:grid-cols-2">
                    <MiniCard icon={Mail} title="Outlook hesapları">
                        <GmailAccountsBlock
                            kind="OUTLOOK"
                            className="min-w-0"
                            title={null}
                            userId={profile.userId}
                            initialAccounts={profile.gmailAccounts ?? []}
                            legacyEmail={null}
                            editing={editing}
                            canReveal={canSeeSensitive}
                            leading={
                                <MainOutlookRow
                                    email={person.email}
                                    userId={profile.userId}
                                    hasPassword={profile.hasOutlookPassword}
                                    canEditPassword={canSeeSensitive}
                                    password={draft.outlookPassword}
                                    clearPassword={draft.clearOutlookPassword}
                                    onPasswordChange={(v) => set("outlookPassword", v)}
                                    onClearToggle={() => {
                                        set("clearOutlookPassword", !draft.clearOutlookPassword);
                                        set("outlookPassword", "");
                                    }}
                                />
                            }
                        />
                    </MiniCard>

                    <MiniCard icon={Mail} title="Diğer (Gmail)">
                        <GmailAccountsBlock
                            kind="GMAIL"
                            className="min-w-0"
                            title={null}
                            userId={profile.userId}
                            initialAccounts={profile.gmailAccounts ?? []}
                            legacyEmail={profile.companyGmail}
                            editing={editing}
                            canReveal={canSeeSensitive}
                        />
                    </MiniCard>

                    <MiniCard icon={PhoneCall} title="Şirket iletişim">
                        <div className="grid gap-2.5 sm:grid-cols-2">
                            <ReadonlyField label="Şirket cep" note="Hesap bilgileri panelinden değişir.">
                                {formatPhoneDisplay(person.phone)}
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
                        </div>
                    </MiniCard>

                    {canSeeSensitive && (
                        <MiniCard icon={UserRound} title="Şahsi iletişim">
                            <div className="grid gap-2.5 sm:grid-cols-2">
                                <InputField label="Şahsi e-posta" error={live("personalEmails")}>
                                    {({ id }) => (
                                        <div className="flex flex-col gap-1.5">
                                            {draft.personalEmails.map((email, index) => {
                                                const list = draft.personalEmails;
                                                const onlyEmpty = list.length === 1 && !email;
                                                return (
                                                    <div key={index} className="flex items-center gap-1">
                                                        <TextInput
                                                            id={index === 0 ? id : undefined}
                                                            type="text"
                                                            inputMode="email"
                                                            autoComplete="off"
                                                            autoCapitalize="off"
                                                            spellCheck={false}
                                                            placeholder="ornek@mail.com"
                                                            aria-label={`Şahsi e-posta ${index + 1}`}
                                                            invalid={Boolean(live("personalEmails")) && Boolean(email.trim()) && !isEmail(email.trim())}
                                                            value={email}
                                                            onChange={(v) =>
                                                                set("personalEmails", list.map((e, i) => (i === index ? v.replace(/\s/g, "") : e)))
                                                            }
                                                            onBlur={blur("personalEmails")}
                                                        />
                                                        <MiniButton
                                                            label="E-postayı kaldır"
                                                            danger
                                                            disabled={onlyEmpty}
                                                            onClick={() => {
                                                                const next = list.filter((_, i) => i !== index);
                                                                set("personalEmails", next.length ? next : [""]);
                                                            }}
                                                        >
                                                            <Trash2 className="size-3.5" aria-hidden />
                                                        </MiniButton>
                                                    </div>
                                                );
                                            })}
                                            {draft.personalEmails.length < PERSONAL_EMAIL_MAX && (
                                                <button
                                                    type="button"
                                                    onClick={() => set("personalEmails", [...draft.personalEmails, ""])}
                                                    className="inline-flex w-fit items-center gap-1 text-[12px] font-medium text-primary hover:underline"
                                                >
                                                    <Plus className="size-3.5" aria-hidden />
                                                    E-posta ekle
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </InputField>
                                <InputField label="Şahsi cep" error={live("personalPhone")}>
                                    {({ id, invalid }) => (
                                        <TextInput
                                            id={id}
                                            type="tel"
                                            inputMode="tel"
                                            autoComplete="off"
                                            placeholder="0 5xx xxx xx xx"
                                            invalid={invalid}
                                            value={draft.personalPhone}
                                            onChange={(v) => set("personalPhone", formatPhone(v))}
                                            onBlur={blur("personalPhone")}
                                            className="tabular-nums"
                                        />
                                    )}
                                </InputField>
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <InputField label="Şahsi araç plakası" error={live("personalVehiclePlate")}>
                                        {({ id, invalid }) => (
                                            <TextInput
                                                id={id}
                                                autoComplete="off"
                                                placeholder="34 ABC 123"
                                                invalid={invalid}
                                                value={draft.personalVehiclePlate}
                                                onChange={(v) => set("personalVehiclePlate", v.toLocaleUpperCase("en-US"))}
                                                onBlur={blur("personalVehiclePlate")}
                                                className="font-mono uppercase"
                                            />
                                        )}
                                    </InputField>
                                    <InputField label="Araç modeli">
                                        {({ id }) => (
                                            <TextInput
                                                id={id}
                                                autoComplete="off"
                                                placeholder="Örn. Fiat Egea"
                                                value={draft.personalVehicleModel}
                                                onChange={(v) => set("personalVehicleModel", v)}
                                            />
                                        )}
                                    </InputField>
                                </div>
                            </div>
                        </MiniCard>
                    )}
                </div>
            ) : (
                <ContactOverview person={person} profile={profile} />
            )}
        </Section>
    );
}


/* ------------------------------------------------------------------ */
/* Okuma görünümü: dört küçük kart (Outlook, Gmail, şirket, şahsi)     */
/* ------------------------------------------------------------------ */

const MASKED = "••••••••";
const REVEAL_SECONDS = 30;

function MiniCard({
    icon: Icon,
    title,
    children,
}: {
    icon: typeof Mail;
    title: string;
    children: ReactNode;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-card px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold">
                <Icon className="size-3.5 text-ring" aria-hidden />
                {title}
            </p>
            <div className="flex flex-col gap-1">{children}</div>
        </div>
    );
}

/** Etiket solda, değer sağda */
/**
 * Tek satırlık bilgi: solda sabit genişlikte etiket, yanında değer.
 * Birden fazla değer (ör. e-postalar) aynı etiketin altında alt alta dizilir.
 */
function InfoLine({ label, children }: { label: string; children: ReactNode }) {
    const rows = Children.toArray(children);
    return (
        <div className="flex min-w-0 items-start gap-2 text-[13px]">
            <span className="w-24 shrink-0 pt-[5px] text-[12px] text-muted-foreground">{label}</span>
            <div className="flex min-w-0 flex-1 flex-col">
                {rows.map((row, i) => (
                    <div key={i} className="flex min-h-7 min-w-0 items-center">
                        <span className="min-w-0 truncate font-medium tabular-nums">{row}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

/**
 * Hesap satırı: üstte küçük etiket, altta adres; sağdaki göz ile şifre
 * açılır (30 sn sonra kendiliğinden gizlenir, her açılış kayda geçer).
 */
function AccountLine({
    label,
    email,
    hasPassword,
    canReveal,
    onReveal,
}: {
    label: string;
    email: string;
    hasPassword: boolean;
    canReveal: boolean;
    onReveal: () => Promise<string>;
}) {
    const [plain, setPlain] = useState<string | null>(null);
    const [left, setLeft] = useState(0);
    const [loading, setLoading] = useState(false);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (plain === null) return;
        const timer = setInterval(() => {
            setLeft((n) => {
                if (n <= 1) {
                    setPlain(null);
                    return 0;
                }
                return n - 1;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [plain]);

    async function toggle() {
        if (plain !== null) {
            setPlain(null);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            setPlain(await onReveal());
            setLeft(REVEAL_SECONDS);
        } catch (err) {
            setError(errMsg(err, "Şifre gösterilemedi."));
        } finally {
            setLoading(false);
        }
    }

    async function copy() {
        if (!plain) return;
        try {
            await navigator.clipboard.writeText(plain);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            /* pano izni yoksa sessizce geç */
        }
    }

    const allowed = canReveal;
    const revealable = canReveal && hasPassword;

    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex min-h-7 min-w-0 items-center gap-2">
                <span className="w-10 shrink-0 rounded-md bg-accent/50 px-1.5 py-px text-center text-[11px] font-medium text-primary">{label}</span>
                <div className="flex min-w-0 flex-1 items-center">
                    <a href={`mailto:${email}`} title={email} className="min-w-0 truncate text-[13px] font-medium hover:text-primary hover:underline">
                        {email}
                    </a>
                </div>
                {allowed && (
                    <div className="flex min-h-7 shrink-0 items-center gap-1.5">
                        <KeyRound className="size-3.5 shrink-0 text-subtle" aria-hidden />
                        {hasPassword ? (
                            <>
                                <span className={cn("font-mono text-[13px] tracking-wide", plain === null && "text-muted-foreground")}>
                                    {plain ?? "••••••••"}
                                </span>
                                {revealable && (
                                    <button
                                        type="button"
                                        onClick={() => void toggle()}
                                        disabled={loading}
                                        aria-label={plain !== null ? `${email} şifresini gizle` : `${email} şifresini göster`}
                                        title={plain !== null ? "Şifreyi gizle" : "Şifreyi göster"}
                                        className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50"
                                    >
                                        {loading ? (
                                            <Loader2 className="size-3.5 animate-spin" aria-hidden />
                                        ) : plain !== null ? (
                                            <EyeOff className="size-3.5" aria-hidden />
                                        ) : (
                                            <Eye className="size-3.5" aria-hidden />
                                        )}
                                    </button>
                                )}
                                {plain !== null && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => void copy()}
                                            aria-label={`${email} şifresini kopyala`}
                                            title="Kopyala"
                                            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                                        >
                                            {copied ? <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                                        </button>
                                        <span className="text-[11px] tabular-nums text-subtle">{left} sn</span>
                                    </>
                                )}
                            </>
                        ) : (
                            <span className="rounded-md border border-dashed border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                                Şifre girilmemiş
                            </span>
                        )}
                    </div>
                )}
            </div>
            {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
        </div>
    );
}

function ContactOverview({ person, profile }: { person: Person; profile: PersonnelProfile }) {
    const s = profile.sensitive;
    const canReveal = s !== null;
    const all = profile.gmailAccounts ?? [];
    const outlook = all.filter((a) => a.kind === "OUTLOOK");
    const gmail = all.filter((a) => (a.kind ?? "GMAIL") === "GMAIL");
    const legacyGmail =
        gmail.length === 0 && profile.companyGmail ? profile.companyGmail : null;

    const phoneLink = (value: string | null | undefined) =>
        value ? (
            <a href={`tel:${value.replace(/\s+/g, "")}`} className="hover:underline">
                {formatPhoneDisplay(value)}
            </a>
        ) : (
            <span className="text-subtle">—</span>
        );

    return (
        <div className="grid gap-2.5 md:grid-cols-2">
            <MiniCard icon={Mail} title="Outlook hesapları">
                <AccountLine
                    label="Ana"
                    email={person.email}
                    hasPassword={profile.hasOutlookPassword}
                    canReveal={canReveal}
                    onReveal={() => revealSensitive(profile.userId, { field: "OUTLOOK_PASSWORD" })}
                />
                {outlook.map((account, i) => (
                    <AccountLine
                        key={account.id}
                        label={outlook.length > 1 ? `Ek ${i + 1}` : "Ek"}
                        email={account.email}
                        hasPassword={account.hasPassword}
                        canReveal={canReveal}
                        onReveal={() => revealGmailAccountPassword(profile.userId, account.id)}
                    />
                ))}
            </MiniCard>

            <MiniCard icon={Mail} title="Diğer (Gmail)">
                {gmail.map((account, i) => (
                    <AccountLine
                        key={account.id}
                        label={gmail.length > 1 ? `${i + 1}` : "1"}
                        email={account.email}
                        hasPassword={account.hasPassword}
                        canReveal={canReveal}
                        onReveal={() => revealGmailAccountPassword(profile.userId, account.id)}
                    />
                ))}
                {legacyGmail && (
                    <AccountLine label="1" email={legacyGmail} hasPassword={false} canReveal={false} onReveal={async () => ""} />
                )}
                {gmail.length === 0 && !legacyGmail && <span className="text-[13px] text-subtle">—</span>}
            </MiniCard>

            <MiniCard icon={PhoneCall} title="Şirket iletişim">
                <InfoLine label="Şirket cep">
                    {phoneLink(person.phone)}
                </InfoLine>
                <InfoLine label="Dahili">
                    {profile.extension ?? <span className="text-subtle">—</span>}
                </InfoLine>
            </MiniCard>

            {s && (
                <MiniCard icon={UserRound} title="Şahsi iletişim">
                    <InfoLine label={s.personalEmails.length > 1 ? "E-postalar" : "E-posta"}>
                        {s.personalEmails.length ? (
                            s.personalEmails.map((email) => (
                                <a key={email} href={`mailto:${email}`} title={email} className="hover:text-primary hover:underline">
                                    {email}
                                </a>
                            ))
                        ) : (
                            <span className="text-subtle">—</span>
                        )}
                    </InfoLine>
                    <InfoLine label="Cep telefonu">
                        {phoneLink(s.personalPhone)}
                    </InfoLine>
                    <InfoLine label="Şahsi araç">
                        {s.personalVehiclePlate ? (
                            <span>
                                <span className="font-mono">{s.personalVehiclePlate}</span>
                                {s.personalVehicleModel && <span className="text-subtle"> · {s.personalVehicleModel}</span>}
                            </span>
                        ) : (
                            <span className="text-subtle">—</span>
                        )}
                    </InfoLine>
                </MiniCard>
            )}
        </div>
    );
}

type GmailDraft = { email: string; password: string; clearPassword: boolean };
const emptyGmailDraft = (): GmailDraft => ({ email: "", password: "", clearPassword: false });


/** Liste başlıkları ve metinler hesap türüne göre */
const KIND_TEXT: Record<AccountKind, { title: string; name: string; placeholder: string; empty: string }> = {
    OUTLOOK: {
        title: "Ek Outlook hesapları",
        name: "Outlook",
        placeholder: "ornek@akkasgroup.com",
        empty: "Henüz ek Outlook hesabı eklenmedi.",
    },
    GMAIL: {
        title: "Diğer (Gmail)",
        name: "Gmail",
        placeholder: "ornek@gmail.com",
        empty: "Henüz Gmail hesabı eklenmedi.",
    },
};

/** Hesap listesindeki tek satır: adres, (varsa) etiket ve şifre */
function AccountRow({
    email,
    badge,
    secret,
    actions,
}: {
    email: string;
    badge?: string;
    secret?: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1">
            <span className="flex min-w-0 flex-1 basis-44 items-center gap-1.5">
                <a className="min-w-0 truncate text-[13px] font-medium hover:underline" href={`mailto:${email}`} title={email}>
                    {email}
                </a>
                {badge && (
                    <span className="shrink-0 rounded bg-accent/60 px-1.5 text-[10px] font-medium leading-4 text-primary">
                        {badge}
                    </span>
                )}
            </span>
            {secret && <div className="shrink-0">{secret}</div>}
            {actions}
        </div>
    );
}

/**
 * Düzenlemede giriş yapılan Outlook hesabı: listedeki diğer satırlar gibi
 * görünür. Kalemle şifre kutusu açılır; şifre bölümün "Kaydet"i ile kaydedilir.
 */
function MainOutlookRow({
    email,
    userId,
    hasPassword,
    canEditPassword,
    password,
    clearPassword,
    onPasswordChange,
    onClearToggle,
}: {
    email: string;
    userId: number;
    hasPassword: boolean;
    canEditPassword: boolean;
    password: string;
    clearPassword: boolean;
    onPasswordChange: (value: string) => void;
    onClearToggle: () => void;
}) {
    const [open, setOpen] = useState(password !== "" || clearPassword);
    const passId = useId();

    if (open && canEditPassword) {
        return (
            <div className="flex flex-col gap-1 bg-accent/20 px-2.5 py-2">
                <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                    <div
                        title="Giriş adresi Hesap bilgileri panelinden değişir."
                        className="flex h-8 min-w-0 items-center gap-1.5 rounded-md border border-dashed border-border bg-secondary/40 px-2.5 text-[13px] text-muted-foreground"
                    >
                        <span className="min-w-0 flex-1 truncate">{email}</span>
                        <span className="shrink-0 rounded bg-accent/60 px-1.5 text-[10px] font-medium leading-4 text-primary">Giriş</span>
                    </div>
                    <div className="flex min-w-0 gap-1.5">
                        <label htmlFor={passId} className="sr-only">Outlook şifresi</label>
                        <PasswordInput
                            id={passId}
                            disabled={clearPassword}
                            placeholder={
                                clearPassword
                                    ? "Kaydedince silinecek"
                                    : hasPassword
                                        ? "Yeni şifre (boşsa değişmez)"
                                        : "Şifre"
                            }
                            value={password}
                            onChange={onPasswordChange}
                        />
                        {hasPassword && <ClearToggle active={clearPassword} onToggle={onClearToggle} />}
                    </div>
                    <div className="flex shrink-0 items-center justify-end">
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2.5 text-xs"
                            onClick={() => {
                                if (password) onPasswordChange("");
                                if (clearPassword) onClearToggle();
                                setOpen(false);
                            }}
                        >
                            İptal
                        </Button>
                    </div>
                </div>
                <p className="text-[11px] text-muted-foreground">Şifre, bölümün üstündeki "Kaydet" ile kaydedilir.</p>
            </div>
        );
    }

    return (
        <AccountRow
            email={email}
            badge="Giriş"
            secret={
                canEditPassword ? (
                    <SensitiveValue
                        label="Outlook şifresi"
                        masked={hasPassword ? "••••••••" : null}
                        canReveal
                        onReveal={() => revealSensitive(userId, { field: "OUTLOOK_PASSWORD" })}
                    />
                ) : null
            }
            actions={
                canEditPassword ? (
                    <div className="flex shrink-0 items-center gap-0.5">
                        <MiniButton label="Outlook şifresini değiştir" onClick={() => setOpen(true)}>
                            <Pencil className="size-3.5" aria-hidden />
                        </MiniButton>
                        {/* Silme butonlu satırlarla hizalı dursun diye boşluk */}
                        <span className="size-6" aria-hidden />
                    </div>
                ) : null
            }
        />
    );
}

function GmailAccountsBlock({
    kind,
    className = "col-span-full max-w-3xl",
    title: titleProp,
    leading,
    userId,
    initialAccounts: allAccounts,
    legacyEmail,
    editing,
    canReveal,
}: {
    /** Ek Outlook hesapları ya da "Diğer (Gmail)" */
    kind: AccountKind;
    className?: string;
    /** Başlık: verilmezse türün adı, null ise başlık yok */
    title?: string | null;
    /** Listenin başındaki sabit satır (okumada giriş yapılan Outlook hesabı) */
    leading?: ReactNode;
    userId: number;
    initialAccounts: PersonnelGmailAccount[];
    legacyEmail: string | null;
    editing: boolean;
    canReveal: boolean;
}) {
    const t = KIND_TEXT[kind];
    // Eski kayıtlarda tür yoksa Gmail sayılır
    const initialAccounts = useMemo(
        () => allAccounts.filter((a) => (a.kind ?? "GMAIL") === kind),
        [allAccounts, kind],
    );
    const [accounts, setAccounts] = useState(initialAccounts);
    // Liste her zaman sade görünür; form yalnızca "Ekle" ya da kalemle açılır
    const [editingId, setEditingId] = useState<number | "new" | null>(null);
    const [draft, setDraft] = useState<GmailDraft>(emptyGmailDraft);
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
        if (kind === "GMAIL" && (!isEmail(email) || !/@(gmail|googlemail)\.com$/i.test(email))) {
            setError("Geçerli bir @gmail.com adresi girin.");
            return;
        }
        if (kind === "OUTLOOK" && !isEmail(email)) {
            setError("Geçerli bir e-posta adresi girin.");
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
                    kind,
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
            setError(errMsg(e, `${t.name} hesabı kaydedilemedi.`));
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
            setError(errMsg(e, `${t.name} hesabı silinemedi.`));
        } finally {
            setBusy(false);
        }
    }

    // Okuma görünümünde ek Outlook hesabı yoksa satır hiç görünmez
    if (kind === "OUTLOOK" && !editing && accounts.length === 0 && !leading) return null;

    // Düzenleme kapanınca açık kalan form da kapansın
    if (!editing && editingId !== null) {
        setEditingId(null);
        setDraft(emptyGmailDraft());
    }

    const showNewForm = editing && editingId === "new";
    const formProps = {
        kindName: t.name,
        placeholder: t.placeholder,
        isNew: false,
        draft,
        onChange: setDraft,
        canEditPassword: canReveal,
        busy,
        error,
        onCancel: close,
        onSave: () => void saveAccount(),
    };
    const showList = accounts.length > 0 || showNewForm || !!leading;
    const title = titleProp === undefined ? (leading ? "Outlook hesapları" : t.title) : titleProp;
    const count = accounts.length + (leading ? 1 : 0);

    return (
        <div className={cn("flex min-w-0 flex-col gap-1.5 pb-2", className)}>
            {title !== null && (
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Mail className="size-3 shrink-0 text-ring" aria-hidden />
                    {title}
                    {count > 1 && (
                        <span className="rounded-full bg-secondary px-1.5 text-[10px] font-medium leading-4 tabular-nums">
                            {count}
                        </span>
                    )}
                </span>
            )}

            {!showList && !editing && <span className="text-[13px] text-subtle">—</span>}

            {showList && (
                <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                    {leading && <li>{leading}</li>}
                    {accounts.map((account) => {
                        const isEditingThis = editing && editingId === account.id;
                        return (
                            <li key={account.id}>
                                {isEditingThis ? (
                                    <div className="bg-accent/20 px-2.5 py-2">
                                        <GmailAccountForm {...formProps} hasPassword={account.hasPassword} />
                                    </div>
                                ) : confirmDelete === account.id ? (
                                    <div className="flex min-h-9 flex-wrap items-center gap-2 bg-red-50/70 px-3 py-1.5 text-xs dark:bg-red-950/30">
                                        <span className="mr-auto">
                                            <span className="font-medium">{account.email}</span> silinsin mi?
                                        </span>
                                        <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => setConfirmDelete(null)} disabled={busy}>
                                            Vazgeç
                                        </Button>
                                        <Button type="button" size="sm" className="h-7 bg-red-600 px-2.5 text-xs text-white hover:bg-red-700" onClick={() => void removeAccount(account.id)} disabled={busy}>
                                            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : "Sil"}
                                        </Button>
                                    </div>
                                ) : (
                                    <AccountRow
                                        email={account.email}
                                        secret={
                                            canReveal ? (
                                                <SensitiveValue
                                                    label={`${account.email} ${t.name} şifresi`}
                                                    masked={account.hasPassword ? "••••••••" : null}
                                                    canReveal
                                                    onReveal={() => revealGmailAccountPassword(userId, account.id)}
                                                />
                                            ) : null
                                        }
                                        actions={
                                            editing && editingId === null ? (
                                                <div className="flex shrink-0 items-center gap-0.5">
                                                    <MiniButton label={`${account.email} düzenle`} onClick={() => open(account)}>
                                                        <Pencil className="size-3.5" aria-hidden />
                                                    </MiniButton>
                                                    <MiniButton label={`${account.email} sil`} danger onClick={() => setConfirmDelete(account.id)}>
                                                        <Trash2 className="size-3.5" aria-hidden />
                                                    </MiniButton>
                                                </div>
                                            ) : null
                                        }
                                    />
                                )}
                            </li>
                        );
                    })}
                    {showNewForm && (
                        <li className="bg-accent/20 px-2.5 py-2">
                            <GmailAccountForm {...formProps} isNew hasPassword={false} />
                        </li>
                    )}
                </ul>
            )}

            {editing && editingId === null && (
                <button
                    type="button"
                    onClick={() => open()}
                    disabled={busy}
                    className="inline-flex h-7 w-fit items-center gap-1 rounded-md border border-dashed border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-ring hover:text-foreground disabled:opacity-50"
                >
                    <Plus className="size-3.5" aria-hidden />
                    {kind === "OUTLOOK" ? "Ek Outlook hesabı ekle" : "Gmail hesabı ekle"}
                </button>
            )}

            {error && editingId === null && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            {kind === "GMAIL" && !!legacyEmail && !accounts.some((a) => a.email.toLowerCase() === legacyEmail.toLowerCase()) && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                    Eski Gmail kaydı yeni hesap listesine henüz aktarılmamış: {legacyEmail}. Veritabanı aktarımını kontrol edin.
                </p>
            )}
        </div>
    );
}

function GmailAccountForm({
    kindName,
    placeholder,
    isNew,
    draft,
    onChange,
    canEditPassword,
    hasPassword,
    busy,
    error,
    onCancel,
    onSave,
}: {
    kindName: string;
    placeholder: string;
    isNew: boolean;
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
        <div
            className="flex flex-col gap-1"
            onKeyDown={(e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    onSave();
                }
                if (e.key === "Escape") onCancel();
            }}
        >
            <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                    <label htmlFor={emailId} className="sr-only">{kindName} adresi</label>
                    <TextInput
                        id={emailId}
                        type="email"
                        inputMode="email"
                        autoComplete="off"
                        autoFocus
                        maxLength={254}
                        placeholder={placeholder}
                        value={draft.email}
                        onChange={(v) => onChange({ ...draft, email: v.replace(/\s/g, "") })}
                    />
                </div>
                {canEditPassword ? (
                    <div className="flex min-w-0 gap-1.5">
                        <label htmlFor={passId} className="sr-only">{kindName} şifresi</label>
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
                ) : (
                    <span aria-hidden />
                )}
                <div className="flex shrink-0 items-center justify-end gap-1">
                    <Button type="button" size="sm" variant="ghost" className="h-8 px-2.5 text-xs" onClick={onCancel} disabled={busy}>
                        İptal
                    </Button>
                    <Button type="button" size="sm" className="h-8 gap-1 px-3 text-xs" onClick={onSave} disabled={busy}>
                        {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                        {isNew ? "Ekle" : "Güncelle"}
                    </Button>
                </div>
            </div>
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
    );
}