"use client";

import { useEffect, useId, useState } from "react";
import {
    Activity,
    Briefcase,
    Building2,
    Clock,
    CalendarCheck,
    CalendarClock,
    CalendarDays,
    CalendarX,
    Check,
    Copy,
    DoorOpen,
    Eye,
    EyeOff,
    FileText,
    FolderOpen,
    HeartHandshake,
    History,
    IdCard,
    KeyRound,
    Landmark,
    Languages,
    LayoutGrid,
    Link2,
    Loader2,
    Lock,
    Mail,
    MapPin,
    Pencil,
    PhoneCall,
    PhoneForwarded,
    PiggyBank,
    Plus,
    ShieldCheck,
    ShieldPlus,
    Smartphone,
    Tag,
    Timer,
    UserRound,
    Users,
    type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* İkonlar: alan ve bölüm adına göre otomatik seçilir                   */
/* Yeni bir alan eklenince buraya bir satır eklemek yeterli; listede    */
/* olmayan alan ikonsuz görünür.                                        */
/* ------------------------------------------------------------------ */

const SECTION_ICONS: Record<string, LucideIcon> = {
    Genel: LayoutGrid,
    Kurum: Building2,
    "İletişim": PhoneCall,
    "İş bilgileri": Briefcase,
    "Mesai / vardiya": Timer,
    "Özlük": IdCard,
    Evraklar: FolderOpen,
    Aile: Users,
    "Acil durum": PhoneCall,
    "Yıllık izin": CalendarCheck,
    "İzin hareketleri": History,
    "Kullandığı izinler": CalendarDays,
    "Erişim kaydı": History,
};

const FIELD_ICONS: Record<string, LucideIcon> = {
    // Genel
    "Ad Soyad": UserRound,
    "Doğum tarihi": CalendarDays,
    Cinsiyet: Users,
    "Medeni durum": HeartHandshake,
    // Kurum
    Firma: Building2,
    "Çalışma durumu": Activity,
    "Çalışma şekli": Clock,
    Unvan: Briefcase,
    "Title (EN)": Languages,
    "Sistem rolü": ShieldCheck,
    // İletişim
    "Outlook e-posta (giriş)": Mail,
    "Diğer": Mail,
    "Şahsi e-posta": Mail,
    "Şirket cep": Smartphone,
    "Şahsi cep": Smartphone,
    "Cep telefonu": Smartphone,
    Dahili: PhoneForwarded,
    "Gmail şifresi": KeyRound,
    // İş bilgileri
    "İşe başlama (resmi)": CalendarClock,
    "İşten ayrılış": CalendarX,
    "İşten ayrılış tarihi": CalendarX,
    "Ayrılış nedeni": DoorOpen,
    BES: PiggyBank,
    "İEP": ShieldPlus,
    // Mesai / vardiya
    "Mesai / vardiya adı": Tag,
    "Mesai başlama saati": Clock,
    "Mesai bitiş saati": Clock,
    "Günlük toplam çalışma": CalendarClock,
    "Günlük toplam çalışma (S:DD)": CalendarClock,
    // Özlük
    "TC kimlik no": IdCard,
    IBAN: Landmark,
    "İkametgah adresi": MapPin,
    // Evraklar
    "Evrak türü": FileText,
    "Evrak adı": Tag,
    "Açıklama (isteğe bağlı)": Tag,
    "Geçerlilik tarihi (varsa)": CalendarCheck,
    // Aile / Acil durum
    "Yakınlık": Link2,
    Telefon: Smartphone,
};

/** Okuma görünümündeki ikon kutusu: açık turkuaz kare, koyu petrol ikon */
function FieldIcon({ label }: { label: string }) {
    const Icon = FIELD_ICONS[label];
    if (!Icon) return null;
    return (
        <span
            aria-hidden
            className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-accent/60 text-primary"
        >
            <Icon className="size-3.5" />
        </span>
    );
}

/** Düzenleme formundaki etiketin önündeki küçük ikon */
function LabelIcon({ label }: { label: string }) {
    const Icon = FIELD_ICONS[label];
    if (!Icon) return null;
    return <Icon className="size-3 shrink-0 text-ring" aria-hidden />;
}

/** Bölüm başlıklarındaki küçük butonlar ("Düzenle", "Ekle") */
const headerButtonClass =
    "inline-flex h-7 items-center gap-1 rounded-md border border-accent bg-accent/50 px-2.5 text-xs font-medium text-primary transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/* ------------------------------------------------------------------ */
/* Bölüm kutusu                                                        */
/* ------------------------------------------------------------------ */

export function Section({
    id,
    title,
    description,
    editing,
    canEdit,
    saving,
    onEdit,
    onCancel,
    onSave,
    addLabel,
    addIcon: AddIcon = Plus,
    onAdd,
    children,
}: {
    id: string;
    title: string;
    description?: string;
    editing?: boolean;
    canEdit?: boolean;
    saving?: boolean;
    onEdit?: () => void;
    onCancel?: () => void;
    onSave?: () => void;
    addLabel?: string;
    /** Ekle butonunun ikonu; verilmezse + */
    addIcon?: LucideIcon;
    onAdd?: () => void;
    children: React.ReactNode;
}) {
    const TitleIcon = SECTION_ICONS[title];

    return (
        <section
            id={id}
            aria-labelledby={`${id}-title`}
            className={cn(
                "scroll-mt-4 overflow-hidden rounded-xl border bg-card shadow-sm transition-colors",
                editing ? "border-ring" : "border-border",
            )}
        >
            <header className="flex min-h-11 items-center justify-between gap-3 border-b border-border bg-accent/25 px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                    {TitleIcon && (
                        <span
                            aria-hidden
                            className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-sidebar-primary"
                        >
                            <TitleIcon className="size-3.5" />
                        </span>
                    )}
                    <h3 id={`${id}-title`} className="shrink-0 text-[14px] font-semibold">
                        {title}
                    </h3>
                    {description && (
                        <p className="truncate text-[11px] text-subtle">{description}</p>
                    )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                    {editing ? (
                        <>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-xs"
                                onClick={onCancel}
                                disabled={saving}
                            >
                                Vazgeç
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                className="h-7 gap-1 px-2.5 text-xs"
                                onClick={onSave}
                                disabled={saving}
                            >
                                {saving && <Loader2 className="size-3.5 animate-spin" />}
                                Kaydet
                            </Button>
                        </>
                    ) : (
                        <>
                            {canEdit && onAdd && (
                                <button
                                    type="button"
                                    className={headerButtonClass}
                                    onClick={onAdd}
                                >
                                    <AddIcon className="size-3.5" aria-hidden />
                                    {addLabel ?? "Ekle"}
                                </button>
                            )}
                            {canEdit && onEdit && (
                                <button
                                    type="button"
                                    className={headerButtonClass}
                                    onClick={onEdit}
                                >
                                    <Pencil className="size-3.5" aria-hidden />
                                    Düzenle
                                </button>
                            )}
                        </>
                    )}
                </div>
            </header>
            <div className="px-3.5 py-3">{children}</div>
        </section>
    );
}

/* ------------------------------------------------------------------ */
/* Okuma görünümü                                                      */
/* ------------------------------------------------------------------ */

export function FieldGrid({ children }: { children: React.ReactNode }) {
    return (
        <div className="grid grid-cols-2 gap-x-5 gap-y-3 md:grid-cols-3 xl:grid-cols-4">
            {children}
        </div>
    );
}

export function SubHeading({ children }: { children: React.ReactNode }) {
    return (
        <p className="col-span-full -mb-0.5 mt-1 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-ring first:mt-0">
            {children}
            <span aria-hidden className="h-px flex-1 bg-border" />
        </p>
    );
}

export function Field({
    label,
    hint,
    wide,
    children,
}: {
    label: string;
    hint?: string;
    wide?: boolean;
    children: React.ReactNode;
}) {
    return (
        <div className={cn("flex min-w-0 items-start gap-2.5", wide && "col-span-2")}>
            <FieldIcon label={label} />
            <div className="flex min-w-0 flex-col">
                <span className="text-[11px] leading-4 text-subtle">{label}</span>
                <div className="min-w-0 break-words text-[13px] font-medium leading-5">{children}</div>
                {hint && <p className="text-[10px] leading-4 text-subtle">{hint}</p>}
            </div>
        </div>
    );
}

export function Empty() {
    return <span className="text-subtle">—</span>;
}

export function Value({ children }: { children: React.ReactNode }) {
    if (children === null || children === undefined || children === "") {
        return <Empty />;
    }
    return <>{children}</>;
}

/* ------------------------------------------------------------------ */
/* Düzenleme girdileri                                                 */
/* ------------------------------------------------------------------ */

const inputClass =
    "h-8 w-full min-w-0 rounded-md border border-input bg-popover px-2.5 text-[13px] outline-none transition-colors placeholder:text-subtle focus:border-ring disabled:opacity-50";

export function InputField({
    label,
    hint,
    wide,
    error,
    children,
}: {
    label: string;
    hint?: React.ReactNode;
    wide?: boolean;
    error?: string;
    children: (props: { id: string; invalid: boolean }) => React.ReactNode;
}) {
    const id = useId();
    return (
        <div className={cn("flex min-w-0 flex-col gap-0.5", wide && "sm:col-span-2")}>
            <label htmlFor={id} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <LabelIcon label={label} />
                {label}
            </label>
            {children({ id, invalid: Boolean(error) })}
            {error ? (
                <p className="text-[11px] leading-4 text-red-600 dark:text-red-400">{error}</p>
            ) : (
                hint && <div className="text-[11px] leading-4 text-muted-foreground">{hint}</div>
            )}
        </div>
    );
}

/** Düzenlemede değiştirilemeyen alan: diğer kutularla aynı boyda */
export function ReadonlyField({
    label,
    note,
    children,
}: {
    label: string;
    note?: string;
    children: React.ReactNode;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <LabelIcon label={label} />
                {label}
            </span>
            <div
                title={note}
                className="flex h-8 min-w-0 items-center gap-1.5 rounded-md border border-dashed border-border bg-secondary/40 px-2.5 text-[13px] text-muted-foreground"
            >
                <span className="min-w-0 flex-1 truncate">
                    <Value>{children}</Value>
                </span>
                <Lock className="size-3 shrink-0 text-subtle" aria-hidden />
            </div>
        </div>
    );
}

export function TextInput({
    value,
    onChange,
    invalid,
    className,
    ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
    value: string;
    onChange: (value: string) => void;
    invalid?: boolean;
}) {
    return (
        <input
            {...props}
            value={value}
            aria-invalid={invalid || undefined}
            onChange={(e) => onChange(e.target.value)}
            className={cn(
                inputClass,
                invalid && "border-red-500 focus:border-red-500",
                className,
            )}
        />
    );
}

export function TextArea({
    value,
    onChange,
    ...props
}: Omit<
    React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    "value" | "onChange"
> & { value: string; onChange: (value: string) => void }) {
    return (
        <textarea
            {...props}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={2}
            className={cn(inputClass, "h-auto min-h-14 py-1.5 leading-snug")}
        />
    );
}

export function SelectInput<T extends string>({
    value,
    onChange,
    options,
    placeholder = "Seçilmedi",
    id,
    allowEmpty = true,
}: {
    value: T | "";
    onChange: (value: T | "") => void;
    options: { value: T; label: string }[];
    placeholder?: string;
    id?: string;
    allowEmpty?: boolean;
}) {
    return (
        <select
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value as T | "")}
            className={cn(inputClass, "pr-8")}
        >
            {allowEmpty && <option value="">{placeholder}</option>}
            {options.map((o) => (
                <option key={o.value} value={o.value}>
                    {o.label}
                </option>
            ))}
        </select>
    );
}

/** Evet / Hayır / Bilinmiyor (null) */
export function TriState({
    value,
    onChange,
    label,
}: {
    value: boolean | null;
    onChange: (value: boolean | null) => void;
    label: string;
}) {
    const items: { v: boolean | null; text: string }[] = [
        { v: true, text: "Var" },
        { v: false, text: "Yok" },
        { v: null, text: "Bilinmiyor" },
    ];
    return (
        <div
            role="radiogroup"
            aria-label={label}
            className="flex w-fit rounded-md border border-border bg-popover p-0.5"
        >
            {items.map((item) => (
                <button
                    key={String(item.v)}
                    type="button"
                    role="radio"
                    aria-checked={value === item.v}
                    onClick={() => onChange(item.v)}
                    className={cn(
                        "h-6 rounded px-2 text-[11px] transition-colors",
                        value === item.v
                            ? "bg-accent font-medium text-accent-foreground"
                            : "text-muted-foreground hover:text-foreground",
                    )}
                >
                    {item.text}
                </button>
            ))}
        </div>
    );
}

export function TriStateText({ value }: { value: boolean | null }) {
    if (value === null) return <Empty />;
    return value ? (
        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
            <Check className="size-3.5" aria-hidden /> Var
        </span>
    ) : (
        <span className="text-muted-foreground">Yok</span>
    );
}

/* ------------------------------------------------------------------ */
/* Hassas değer: maskeli + Göster                                      */
/* ------------------------------------------------------------------ */

const REVEAL_SECONDS = 30;

/**
 * Maskeli değeri gösterir. "Göster"e basınca açık değer backend'den
 * istenir (yetki kontrolü + kayıt orada) ve 30 sn sonra tekrar gizlenir.
 * Açık değer sadece bu bileşenin belleğinde tutulur.
 */
export function SensitiveValue({
    masked,
    canReveal,
    onReveal,
    label,
    mono = true,
}: {
    masked: string | null;
    canReveal: boolean;
    onReveal: () => Promise<string>;
    label: string;
    mono?: boolean;
}) {
    const [plain, setPlain] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [expiresAt, setExpiresAt] = useState(0);
    const [now, setNow] = useState(0);
    const [seenMasked, setSeenMasked] = useState(masked);

    // Maskeli değer değişirse (kayıt güncellendi) açık hali unut
    if (masked !== seenMasked) {
        setSeenMasked(masked);
        setPlain(null);
    }

    // 30 sn sonra otomatik gizle
    useEffect(() => {
        if (plain === null) return;
        const timer = setInterval(() => {
            const n = Date.now();
            setNow(n);
            if (n >= expiresAt) setPlain(null);
        }, 500);
        return () => clearInterval(timer);
    }, [plain, expiresAt]);

    const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));

    if (!masked) return <Empty />;

    async function reveal() {
        setLoading(true);
        setError(null);
        try {
            const value = await onReveal();
            const n = Date.now();
            setNow(n);
            setExpiresAt(n + REVEAL_SECONDS * 1000);
            setPlain(value);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Gösterilemedi.");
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

    return (
        <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
                <span className={cn("font-medium text-foreground", mono && "font-mono text-[13px] tracking-wide tabular-nums")}>
                    {plain ?? masked}
                </span>

                {canReveal &&
                    (plain ? (
                        <>
                            <MiniButton label={`${label} gizle`} onClick={() => setPlain(null)}>
                                <EyeOff className="size-3.5" aria-hidden />
                            </MiniButton>
                            <MiniButton label={`${label} kopyala`} onClick={copy}>
                                {copied ? (
                                    <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
                                ) : (
                                    <Copy className="size-3.5" aria-hidden />
                                )}
                            </MiniButton>
                            <span className="text-[11px] tabular-nums text-subtle">
                                {left} sn
                            </span>
                        </>
                    ) : (
                        <button
                            type="button"
                            onClick={reveal}
                            disabled={loading}
                            className="inline-flex h-6 items-center gap-1 rounded-md border border-border px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50"
                            aria-label={`${label} göster`}
                        >
                            {loading ? (
                                <Loader2 className="size-3 animate-spin" aria-hidden />
                            ) : (
                                <Eye className="size-3" aria-hidden />
                            )}
                            Göster
                        </button>
                    ))}
            </div>
            {plain && (
                <p className="text-[11px] text-subtle">Görüntüleme kayda geçti.</p>
            )}
            {error && (
                <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>
            )}
        </div>
    );
}

export function MiniButton({
    label,
    onClick,
    disabled,
    danger,
    children,
}: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    danger?: boolean;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            disabled={disabled}
            className={cn(
                "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
                danger && "hover:bg-red-50 hover:text-red-600 dark:hover:text-red-400 dark:hover:bg-red-950",
            )}
        >
            {children}
        </button>
    );
}

/* ------------------------------------------------------------------ */
/* Biçimlendirme                                                       */
/* ------------------------------------------------------------------ */

/** "1987-07-08" → "08.07.1987" */
export function formatDate(value: string | null): string | null {
    if (!value) return null;
    const [y, m, d] = value.split("-");
    return y && m && d ? `${d}.${m}.${y}` : value;
}

export function formatDateTime(iso: string): string {
    return new Date(iso).toLocaleString("tr-TR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

/** İşe başlamadan bugüne (veya ayrılışa) kıdem: "1 yıl 5 ay" */
export function seniority(start: string | null, end: string | null): string | null {
    if (!start) return null;
    const s = new Date(`${start}T00:00:00`);
    const e = end ? new Date(`${end}T00:00:00`) : new Date();
    let months = (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
    if (e.getDate() < s.getDate()) months -= 1;
    if (months < 0) return null;
    const y = Math.floor(months / 12);
    const m = months % 12;
    if (y === 0 && m === 0) return "1 aydan az";
    return [y && `${y} yıl`, m && `${m} ay`].filter(Boolean).join(" ");
}

/** "" → null, boşluk kırpılmış metin */
export function orNull(value: string): string | null {
    const t = value.trim();
    return t ? t : null;
}