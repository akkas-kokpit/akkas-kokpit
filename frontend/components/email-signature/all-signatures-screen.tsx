"use client";

/**
 * Mail İmzaları (/mail-imzalari): çalışan herkesin e-posta imzası.
 * Yalnızca "Tüm çalışanların mail imzalarını görüntüle" izni olanlar görür.
 *
 * Liste kişi kartlarından gelir: kartı açılan her yeni çalışan burada
 * kendiliğinden çıkar, unvanı ya da cebi değişince imzası da değişir.
 *
 * "Mail imzası bilgilerini düzenle" izni olanlar unvanı ve şirket cebini buradan
 * doldurabilir. Değerler kişi kartına yazılır; kart ve imza birlikte güncellenir.
 * Unvan alanı kişi kartındaki (Kurum bölümü) ile aynı çalışır: listeden seçilir,
 * listede yoksa "Yeni" ile Türkçe + İngilizce eklenir (aynı izinle).
 * İmzadaki cep: şirket cebi, yoksa kişi kartındaki şahsi telefon.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
    Briefcase,
    Building2,
    Check,
    ChevronDown,
    CircleAlert,
    CircleCheck,
    Copy,
    Download,
    ImageIcon,
    Loader2,
    Mail,
    RefreshCw,
    Search,
    Signature,
    UserRoundPen,
} from "lucide-react";

import { InputField, SelectInput, TextInput } from "@/app/(dashboard)/_components/screens/people/person-card-ui";
import { Button } from "@/components/ui/button";
import {
    buildSignatureForJpeg,
    copyPlainText,
    downloadDataUrl,
    renderSignatureJpeg,
    SIGNATURE_LEGAL_TEXT,
    signatureAssetBaseUrl,
    signatureJpegFileName,
} from "@/lib/email-signature";
import type { JobTitle } from "@/lib/personnel";
import {
    createSignatureJobTitle,
    fetchAllSignatures,
    fetchSignatureJobTitles,
    signatureMissingFields,
    updateSignatureInfo,
    type SignaturePersonRow,
} from "@/lib/signatures";
import { cn } from "@/lib/utils";

type Filter = "all" | "ready" | "missing";

type Rendered =
    | { kind: "loading" }
    | { kind: "image"; imageUrl: string; fileName: string }
    | { kind: "error"; message: string };

/** İmzayı etkileyen bilgiler değişince resim yeniden çizilsin */
function signatureKey(p: SignaturePersonRow): string {
    return [p.userId, p.fullName, p.lastName, p.titleTr, p.titleEn, p.signaturePhone, p.email].join("|");
}

function normalize(s: string): string {
    return s.toLocaleLowerCase("tr-TR");
}

/** "Tuba Bulan" -> "TB" */
function initialsOf(fullName: string): string {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? "";
    const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
    return (first + last).toLocaleUpperCase("tr-TR");
}

const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

/* ------------------------------------------------------------------ */
/* Sayfa                                                               */
/* ------------------------------------------------------------------ */

export function AllSignaturesScreen() {
    const [people, setPeople] = useState<SignaturePersonRow[] | null>(null);
    const [canEdit, setCanEdit] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<Filter>("all");
    const [selectedId, setSelectedId] = useState<number | null>(null);

    const load = useCallback(async () => {
        setRefreshing(true);
        setLoadError(null);
        try {
            const { people: rows, canEdit: editable } = await fetchAllSignatures();
            setPeople(rows);
            setCanEdit(editable);
            setSelectedId((current) =>
                current !== null && rows.some((r) => r.userId === current)
                    ? current
                    : (rows[0]?.userId ?? null),
            );
        } catch (err) {
            setLoadError(errMsg(err, "Liste yüklenemedi."));
        } finally {
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    const counts = useMemo(() => {
        const list = people ?? [];
        const missing = list.filter((p) => signatureMissingFields(p).length > 0).length;
        return { all: list.length, ready: list.length - missing, missing };
    }, [people]);

    const visible = useMemo(() => {
        const q = normalize(query.trim());
        return (people ?? []).filter((p) => {
            const isMissing = signatureMissingFields(p).length > 0;
            if (filter === "ready" && isMissing) return false;
            if (filter === "missing" && !isMissing) return false;
            if (!q) return true;
            return [p.fullName, p.email, p.titleTr ?? "", p.company ?? ""].some((v) =>
                normalize(v).includes(q),
            );
        });
    }, [people, query, filter]);

    const selected = people?.find((p) => p.userId === selectedId) ?? null;

    /** Kaydedilen kişi listede de güncellenir: imza ve eksik etiketi hemen değişir */
    const onSaved = useCallback((updated: SignaturePersonRow) => {
        setPeople((list) =>
            list?.map((p) => (p.userId === updated.userId ? updated : p)) ?? list,
        );
    }, []);

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                    <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Mail İmzaları</h1>
                    <p className="text-[13px] text-muted-foreground">
                        Çalışanların imzaları kişi kartlarından otomatik oluşur.
                    </p>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5"
                    disabled={refreshing}
                    onClick={() => void load()}
                >
                    <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} aria-hidden />
                    Yenile
                </Button>
            </div>

            {loadError && !people ? (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-warning-border border-l-4 bg-warning-muted px-4 py-3 text-sm text-warning"
                >
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span className="flex-1">{loadError}</span>
                    <Button size="sm" variant="outline" className="h-7" onClick={() => void load()}>
                        Tekrar dene
                    </Button>
                </div>
            ) : !people ? (
                <div
                    aria-busy="true"
                    className="flex items-center justify-center gap-2 rounded-lg border border-border bg-card py-24 text-sm text-muted-foreground"
                >
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    Liste yükleniyor...
                </div>
            ) : (
                <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
                    {/* ---------------- Kişi listesi ---------------- */}
                    <section
                        aria-label="Kişiler"
                        className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3 shadow-sm lg:sticky lg:top-4"
                    >
                        <label className="relative block">
                            <span className="sr-only">Kişi ara</span>
                            <Search
                                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle"
                                aria-hidden
                            />
                            <input
                                type="search"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Ad, e-posta, unvan ara"
                                className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm outline-none transition-colors placeholder:text-subtle focus-visible:border-teal-600 focus-visible:ring-2 focus-visible:ring-teal-600/20"
                            />
                        </label>

                        <div
                            role="tablist"
                            aria-label="Filtre"
                            className="grid grid-cols-3 gap-1 rounded-md bg-secondary/70 p-1 text-[12px]"
                        >
                            {(
                                [
                                    ["all", "Tümü", counts.all],
                                    ["ready", "Hazır", counts.ready],
                                    ["missing", "Eksik", counts.missing],
                                ] as const
                            ).map(([key, label, count]) => (
                                <button
                                    key={key}
                                    type="button"
                                    role="tab"
                                    aria-selected={filter === key}
                                    onClick={() => setFilter(key)}
                                    className={cn(
                                        "inline-flex items-center justify-center gap-1.5 rounded px-2 py-1.5 font-medium transition-colors",
                                        filter === key
                                            ? "bg-card text-foreground shadow-sm"
                                            : "text-muted-foreground hover:text-foreground",
                                    )}
                                >
                                    {label}
                                    <span
                                        className={cn(
                                            "rounded-full px-1.5 text-[11px] leading-[18px] tabular-nums",
                                            key === "missing" && count > 0
                                                ? "bg-warning-muted text-warning"
                                                : filter === key
                                                  ? "bg-teal-600 text-white"
                                                  : "bg-secondary text-muted-foreground",
                                        )}
                                    >
                                        {count}
                                    </span>
                                </button>
                            ))}
                        </div>

                        <ul className="-mx-1 flex max-h-[calc(100dvh-300px)] min-h-40 flex-col gap-0.5 overflow-y-auto px-1 py-0.5">
                            {visible.length === 0 ? (
                                <li className="px-2 py-10 text-center text-sm text-muted-foreground">
                                    Aramaya uyan kişi yok.
                                </li>
                            ) : (
                                visible.map((p) => (
                                    <PersonRow
                                        key={p.userId}
                                        person={p}
                                        active={p.userId === selectedId}
                                        onSelect={() => setSelectedId(p.userId)}
                                    />
                                ))
                            )}
                        </ul>
                    </section>

                    {/* ---------------- Seçilen kişi ---------------- */}
                    <div className="flex min-w-0 flex-col gap-4">
                        {selected ? (
                            <PersonPanel
                                key={selected.userId}
                                person={selected}
                                canEdit={canEdit}
                                onSaved={onSaved}
                            />
                        ) : (
                            <div className="rounded-lg border border-border bg-card py-24 text-center text-sm text-muted-foreground">
                                Soldaki listeden bir kişi seçin.
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Liste satırı                                                        */
/* ------------------------------------------------------------------ */

function PersonRow({
    person,
    active,
    onSelect,
}: {
    person: SignaturePersonRow;
    active: boolean;
    onSelect: () => void;
}) {
    const missing = signatureMissingFields(person);
    return (
        <li>
            <button
                type="button"
                onClick={onSelect}
                aria-current={active ? "true" : undefined}
                className={cn(
                    "flex w-full items-center gap-2.5 rounded-md border-l-[3px] px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                        ? "border-teal-600 bg-teal-500/10"
                        : "border-transparent hover:bg-secondary",
                )}
            >
                <span
                    aria-hidden
                    className={cn(
                        "relative flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ring-1 ring-inset ring-border",
                        active ? "bg-teal-600 text-white ring-teal-600" : "bg-accent text-accent-foreground",
                    )}
                >
                    {initialsOf(person.fullName)}
                    <span
                        className={cn(
                            "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-card",
                            missing.length > 0 ? "bg-amber-500" : "bg-emerald-500",
                        )}
                    />
                </span>
                <span className="flex min-w-0 flex-col">
                    <span
                        className={cn(
                            "truncate text-[13px] font-medium",
                            active && "text-teal-900 dark:text-teal-100",
                        )}
                    >
                        {person.fullName}
                    </span>
                    <span
                        className={cn(
                            "truncate text-[12px]",
                            missing.length > 0 ? "text-warning" : "text-muted-foreground",
                        )}
                    >
                        {missing.length > 0
                            ? `Eksik: ${missing.join(", ")}`
                            : person.signaturePhoneSource === "personal"
                              ? `${person.titleTr ?? person.email} · şahsi telefon`
                              : (person.titleTr ?? person.email)}
                    </span>
                </span>
                <span className="sr-only">
                    {missing.length > 0 ? "Eksik bilgi var" : "İmza hazır"}
                </span>
            </button>
        </li>
    );
}

/* ------------------------------------------------------------------ */
/* Seçilen kişinin paneli                                              */
/* ------------------------------------------------------------------ */

function PersonPanel({
    person,
    canEdit,
    onSaved,
}: {
    person: SignaturePersonRow;
    canEdit: boolean;
    onSaved: (person: SignaturePersonRow) => void;
}) {
    const missing = signatureMissingFields(person);

    return (
        <>
            {/* Başlık: kişi kartı başlığıyla aynı düzen */}
            <header className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-lg border border-border bg-card px-4 py-3 shadow-sm">
                <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground ring-1 ring-inset ring-border"
                >
                    {initialsOf(person.fullName)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h2 className="truncate text-lg font-semibold leading-tight tracking-tight">
                            {person.fullName}
                        </h2>
                        {missing.length > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-warning-muted px-2 text-[11px] font-medium leading-5 text-warning">
                                <CircleAlert className="size-3" aria-hidden />
                                {missing.length} bilgi eksik
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 text-[11px] font-medium leading-5 text-emerald-700 dark:text-emerald-300">
                                <CircleCheck className="size-3" aria-hidden />
                                İmza hazır
                            </span>
                        )}
                    </div>
                    <p className="flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground">
                        {person.titleTr && (
                            <span className="inline-flex items-center gap-1">
                                <Briefcase className="size-3.5 text-subtle" aria-hidden />
                                {person.titleTr}
                            </span>
                        )}
                        {person.company && (
                            <span className="inline-flex items-center gap-1">
                                <Building2 className="size-3.5 text-subtle" aria-hidden />
                                {person.company}
                            </span>
                        )}
                        <span className="inline-flex min-w-0 items-center gap-1">
                            <Mail className="size-3.5 text-subtle" aria-hidden />
                            <span className="truncate">{person.email}</span>
                        </span>
                    </p>
                </div>
            </header>

            {/* İmza bilgileri */}
            {/* Bilgiler tamamsa kapalı gelir, eksikse açık; başlığa tıklayınca açılır/kapanır */}
            <Card
                icon={UserRoundPen}
                title="İmza bilgileri"
                aside={canEdit ? "Kaydedilenler kişi kartına da yazılır" : undefined}
                collapsible
                defaultOpen={missing.length > 0}
                openLabel={canEdit ? "Düzenle" : "Göster"}
                summary={
                    <>
                        {person.titleTr ?? "Unvan yok"}
                        <span aria-hidden className="text-subtle"> · </span>
                        <span className="tabular-nums">
                            {person.signaturePhone ?? "Telefon yok"}
                            {person.signaturePhoneSource === "personal" && " (şahsi)"}
                        </span>
                    </>
                }
            >
                {canEdit ? (
                    <SignatureInfoForm
                        // Kaydedince güncel değerlerle yeniden kurulur
                        key={`${person.jobTitleId ?? ""}|${person.phone ?? ""}`}
                        person={person}
                        onSaved={onSaved}
                    />
                ) : (
                    <ReadOnlyInfo person={person} />
                )}
            </Card>

            {/* İmza önizlemesi */}
            <PreviewCard person={person} missing={missing} canEdit={canEdit} />
        </>
    );
}

/**
 * Kişi kartındaki bölümlerle aynı görünen kart: ikonlu başlık + içerik.
 * collapsible: başlığa tıklayınca açılır/kapanır; kapalıyken `summary` görünür.
 */
function Card({
    icon: Icon,
    title,
    aside,
    actions,
    collapsible = false,
    defaultOpen = true,
    openLabel = "Aç",
    summary,
    children,
}: {
    icon: typeof Signature;
    title: string;
    aside?: string;
    actions?: ReactNode;
    collapsible?: boolean;
    defaultOpen?: boolean;
    /** Kapalıyken başlığın sağında yazan söz */
    openLabel?: string;
    summary?: ReactNode;
    children: ReactNode;
}) {
    const [open, setOpen] = useState(defaultOpen);
    const isOpen = !collapsible || open;
    const bodyId = `card-${title.replace(/\s+/g, "-")}`;

    const heading = (
        <>
            <span
                aria-hidden
                className="flex size-7 shrink-0 items-center justify-center rounded-md bg-teal-600 text-white"
            >
                <Icon className="size-4" />
            </span>
            <h3 className="text-sm font-semibold">{title}</h3>
            {isOpen
                ? aside && <span className="text-[12px] text-subtle">· {aside}</span>
                : summary && (
                      <span className="min-w-0 truncate text-[13px] text-muted-foreground">
                          {summary}
                      </span>
                  )}
        </>
    );

    return (
        <section className="rounded-lg border border-border bg-card shadow-sm">
            {collapsible ? (
                <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    onClick={() => setOpen((o) => !o)}
                    className={cn(
                        "flex w-full items-center gap-x-2.5 rounded-lg px-4 py-2.5 text-left transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        isOpen && "rounded-b-none border-b border-border",
                    )}
                >
                    {heading}
                    <span className="ml-auto flex shrink-0 items-center gap-1 text-[12px] text-muted-foreground">
                        {isOpen ? "Kapat" : openLabel}
                        <ChevronDown
                            className={cn("size-4 transition-transform", isOpen && "rotate-180")}
                            aria-hidden
                        />
                    </span>
                </button>
            ) : (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-border px-4 py-2.5">
                    {heading}
                    {actions && <div className="ml-auto flex flex-wrap items-center gap-1.5">{actions}</div>}
                </div>
            )}
            {isOpen && (
                <div id={bodyId} className="p-4">
                    {children}
                </div>
            )}
        </section>
    );
}

function ReadOnlyInfo({ person }: { person: SignaturePersonRow }) {
    const rows: [string, string | null][] = [
        ["Unvan", person.titleTr],
        ["Title (EN)", person.titleEn],
        ["Şirket cep", person.phone],
        [
            "İmzadaki cep",
            person.signaturePhone &&
                `${person.signaturePhone}${person.signaturePhoneSource === "personal" ? " (şahsi telefon)" : ""}`,
        ],
        ["Outlook e-posta", person.email],
    ];
    return (
        <div className="flex flex-col gap-3">
            <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                {rows.map(([label, value]) => (
                    <div key={label} className="flex flex-col gap-0.5">
                        <dt className="text-[12px] text-muted-foreground">{label}</dt>
                        <dd className={cn("text-sm", !value && "text-subtle")}>{value || "Girilmemiş"}</dd>
                    </div>
                ))}
            </dl>
            <p className="text-[12px] text-muted-foreground">
                Bu bilgileri &quot;Mail imzası bilgilerini düzenle&quot; yetkisi olanlar değiştirebilir.
            </p>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Bilgi formu                                                         */
/* ------------------------------------------------------------------ */

/** Unvan listesi sayfa açık kaldıkça bir kez yüklenir */
let jobTitlesCache: Promise<JobTitle[]> | null = null;

function loadJobTitles(): Promise<JobTitle[]> {
    jobTitlesCache ??= fetchSignatureJobTitles().catch((err) => {
        jobTitlesCache = null; // hata olursa bir sonraki açılışta yeniden denenir
        throw err;
    });
    return jobTitlesCache;
}

function sortTitles(list: JobTitle[]): JobTitle[] {
    return [...list].sort((a, b) => a.nameTr.localeCompare(b.nameTr, "tr-TR"));
}

/** Yalnızca rakamlar; +90 / 90 ile başlıyorsa ülke kodu atılır */
function phoneDigits(value: string | null | undefined): string {
    let d = (value ?? "").replace(/\D/g, "");
    if (d.startsWith("90") && d.length > 11) d = d.slice(2);
    return d;
}

/**
 * Yazarken biçimlendirir: en fazla 11 rakam, "0 5xx xxx xx xx".
 * Başa 0 yazılmadıysa (5xx...) eklenir.
 */
function formatPhoneInput(value: string | null | undefined): string {
    let d = phoneDigits(value);
    if (d && d[0] !== "0") d = `0${d}`;
    d = d.slice(0, 11);
    return [d.slice(0, 1), d.slice(1, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)]
        .filter(Boolean)
        .join(" ");
}

/** Türkiye cep numarası: 05 ile başlayan 11 hane */
function isValidMobile(value: string): boolean {
    return /^05\d{9}$/.test(phoneDigits(value));
}

/**
 * Unvan ve şirket cebi. Yalnızca değişen alan gönderilir.
 * Unvan alanı kişi kartındakiyle aynı: listeden seç ya da "Yeni" ile ekle.
 */
function SignatureInfoForm({
    person,
    onSaved,
}: {
    person: SignaturePersonRow;
    onSaved: (person: SignaturePersonRow) => void;
}) {

    const [titles, setTitles] = useState<JobTitle[] | null>(null);
    const [titlesError, setTitlesError] = useState<string | null>(null);
    const [jobTitleId, setJobTitleId] = useState(person.jobTitleId ? String(person.jobTitleId) : "");
    const [phone, setPhone] = useState(formatPhoneInput(person.phone));
    const [newTitle, setNewTitle] = useState<{ tr: string; en: string } | null>(null);
    const [adding, setAdding] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [savedAt, setSavedAt] = useState(0);
    const [savedText, setSavedText] = useState("Kaydedildi");
    /** Şirket cebi boşken kaydet: "şahsi telefonla devam edilsin mi?" sorusu açık */
    const [askPersonal, setAskPersonal] = useState(false);

    useEffect(() => {
        let active = true;
        loadJobTitles()
            .then((list) => {
                if (active) setTitles(sortTitles(list));
            })
            .catch((err) => {
                if (active) setTitlesError(errMsg(err, "Unvanlar yüklenemedi."));
            });
        return () => {
            active = false;
        };
    }, []);

    // "Kaydedildi" yazısı birkaç saniye görünür
    useEffect(() => {
        if (!savedAt) return;
        const t = setTimeout(() => setSavedAt(0), 2500);
        return () => clearTimeout(t);
    }, [savedAt]);

    const selectedTitle = titles?.find((t) => String(t.id) === jobTitleId) ?? null;
    const phoneValue = phone.trim();
    // Telefon rakamlarına göre karşılaştırılır: yalnızca boşluk farkı değişiklik sayılmaz.
    // İkisi de boşsa değişiklik yok (şirket cebi zorunlu değil; şahsi telefon kullanılabilir).
    const phoneChanged = phoneDigits(phoneValue) !== phoneDigits(person.phone);
    const dirty =
        (jobTitleId ? Number(jobTitleId) : null) !== person.jobTitleId || phoneChanged;
    // Şirket cebi boş, imzada şahsi telefon kullanılıyor: değişiklik olmasa da
    // Kaydet açık kalır ve "şahsi telefonla devam edilsin mi?" diye sorar
    const usesPersonal =
        !phoneValue && !person.phone && person.signaturePhoneSource === "personal";

    async function addTitle() {
        const tr = newTitle?.tr.trim();
        if (!tr) return;
        setAdding(true);
        setError(null);
        try {
            const t = await createSignatureJobTitle(tr, newTitle?.en.trim() || null);
            const next = sortTitles([...(titles ?? []), t]);
            setTitles(next);
            jobTitlesCache = Promise.resolve(next);
            setJobTitleId(String(t.id));
            setNewTitle(null);
        } catch (err) {
            setError(errMsg(err, "Unvan eklenemedi."));
        } finally {
            setAdding(false);
        }
    }

    async function onSubmit(e: React.FormEvent) {
        e.preventDefault();
        await save(false);
    }

    /** personalConfirmed: kullanıcı "şahsi telefonla devam et" dedi */
    async function save(personalConfirmed: boolean) {
        setError(null);
        setAskPersonal(false);

        if (!jobTitleId) {
            setError("Unvan seçin.");
            return;
        }
        if (!phoneValue && person.phone) {
            setError("Kayıtlı şirket cebi bu sayfadan silinemez; Hesap bilgilerinden silin.");
            return;
        }
        if (!phoneValue && !person.signaturePhone) {
            setError("Şirket cep numarasını yazın. Şahsi telefonu da kayıtlı değil.");
            return;
        }
        if (phoneValue && !isValidMobile(phoneValue)) {
            setError("Cep numarası 05 ile başlamalı ve 11 haneli olmalı (ör. 0 552 226 23 87).");
            return;
        }
        // Şirket cebi boş: imzada şahsi telefon kullanılacak, önce sorulur
        if (!phoneValue && person.signaturePhoneSource === "personal" && !personalConfirmed) {
            setAskPersonal(true);
            return;
        }

        const input: { jobTitleId?: number; phone?: string } = {};
        if (Number(jobTitleId) !== person.jobTitleId) input.jobTitleId = Number(jobTitleId);
        if (phoneChanged) input.phone = formatPhoneInput(phoneValue);
        if (input.jobTitleId === undefined && input.phone === undefined) {
            // Kaydedilecek bir şey yok; şahsi telefon onaylandıysa yalnızca bilgi verilir
            if (personalConfirmed) {
                setSavedText("İmzada şahsi telefon kullanılacak");
                setSavedAt(Date.now());
            }
            return;
        }

        setSaving(true);
        try {
            const updated = await updateSignatureInfo(person.userId, input);
            setSavedText("Kaydedildi");
            setSavedAt(Date.now());
            onSaved(updated);
        } catch (err) {
            setError(errMsg(err, "Kaydedilemedi."));
        } finally {
            setSaving(false);
        }
    }

    return (
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">
                <InputField
                    label="Unvan"
                    wide
                    hint={
                        newTitle
                            ? "İngilizcesi imzada Türkçe unvanın altında görünür."
                            : selectedTitle
                              ? selectedTitle.nameEn
                                  ? `İngilizcesi: ${selectedTitle.nameEn}`
                                  : "Bu unvanın İngilizcesi girilmemiş; imzada yalnızca Türkçesi görünür."
                              : "Listede yoksa \"Yeni\" ile ekleyin; baş harfler kendiliğinden büyür."
                    }
                >
                    {({ id }) =>
                        newTitle === null ? (
                            <div className="flex gap-1.5">
                                <SelectInput
                                    id={id}
                                    value={jobTitleId}
                                    onChange={(v) => setJobTitleId(v)}
                                    options={(titles ?? []).map((t) => ({
                                        value: String(t.id),
                                        label: t.nameTr,
                                    }))}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 shrink-0"
                                    disabled={!titles}
                                    onClick={() => setNewTitle({ tr: "", en: "" })}
                                >
                                    Yeni
                                </Button>
                            </div>
                        ) : (
                            <div className="flex flex-col gap-1.5 sm:flex-row">
                                <TextInput
                                    id={id}
                                    autoFocus
                                    placeholder="Unvan (Türkçe)"
                                    value={newTitle.tr}
                                    onChange={(v) => setNewTitle((t) => t && { ...t, tr: v })}
                                />
                                <TextInput
                                    placeholder="Title (English)"
                                    value={newTitle.en}
                                    onChange={(v) => setNewTitle((t) => t && { ...t, en: v })}
                                />
                                <div className="flex gap-1.5">
                                    <Button
                                        type="button"
                                        size="sm"
                                        className="h-8"
                                        onClick={() => void addTitle()}
                                        disabled={adding || !newTitle.tr.trim()}
                                    >
                                        {adding && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                                        Ekle
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-8"
                                        onClick={() => setNewTitle(null)}
                                    >
                                        Vazgeç
                                    </Button>
                                </div>
                            </div>
                        )
                    }
                </InputField>

                <InputField
                    label="Şirket cep"
                    hint={
                        !person.phone && person.signaturePhoneSource === "personal"
                            ? `Boş kalırsa imzada şahsi telefon (${person.signaturePhone}) kullanılır.`
                            : "Şirket cebi yoksa imzada kişi kartındaki şahsi telefon kullanılır."
                    }
                >
                    {({ id }) => (
                        <TextInput
                            id={id}
                            placeholder="0 5xx xxx xx xx"
                            value={phone}
                            onChange={(v) => setPhone(formatPhoneInput(v))}
                        />
                    )}
                </InputField>

                <InputField label="Outlook e-posta" hint="Hesap bilgilerinden değişir.">
                    {({ id }) => (
                        <div
                            id={id}
                            className="flex h-8 items-center truncate rounded-md border border-border bg-secondary/50 px-2.5 text-sm text-muted-foreground"
                        >
                            {person.email}
                        </div>
                    )}
                </InputField>
            </div>

            {askPersonal && (
                <div
                    role="alertdialog"
                    aria-labelledby="ask-personal-title"
                    className="flex flex-col gap-3 rounded-md border border-warning-border border-l-4 bg-warning-muted px-4 py-3 text-warning"
                >
                    <div className="flex items-start gap-2.5">
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        <div className="flex flex-col gap-1 text-sm">
                            <p id="ask-personal-title" className="font-semibold">
                                Şirket cep numarası boş bırakıldı.
                            </p>
                            <p className="text-[13px]">
                                İmzada kişinin şahsi telefonu (
                                <strong className="tabular-nums">{person.signaturePhone}</strong>)
                                kullanılacak. Bu numara imzalı her mailde, şirket dışına da
                                görünür. Şahsi telefonla devam etmek istiyor musunuz?
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 bg-card"
                            onClick={() => setAskPersonal(false)}
                        >
                            Şirket cebini gireyim
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            className="h-8"
                            autoFocus
                            onClick={() => void save(true)}
                        >
                            Şahsi telefonla devam et
                        </Button>
                    </div>
                </div>
            )}

            {(error || titlesError) && (
                <p role="alert" className="flex items-center gap-1.5 text-[13px] text-red-600 dark:text-red-400">
                    <CircleAlert className="size-3.5 shrink-0" aria-hidden />
                    {error ?? titlesError}
                </p>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-border pt-3">
                {savedAt > 0 && (
                    <span role="status" className="inline-flex items-center gap-1 text-[13px] text-emerald-700 dark:text-emerald-300">
                        <Check className="size-3.5" aria-hidden />
                        {savedText}
                    </span>
                )}
                {dirty && !saving && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8"
                        onClick={() => {
                            setJobTitleId(person.jobTitleId ? String(person.jobTitleId) : "");
                            setPhone(formatPhoneInput(person.phone));
                            setNewTitle(null);
                            setError(null);
                        }}
                    >
                        Vazgeç
                    </Button>
                )}
                <Button
                    type="submit"
                    size="sm"
                    className="h-8 gap-1.5 px-4"
                    disabled={saving || !(dirty || usesPersonal) || newTitle !== null}
                >
                    {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                    Kaydet
                </Button>
            </div>
        </form>
    );
}

/* ------------------------------------------------------------------ */
/* Önizleme                                                            */
/* ------------------------------------------------------------------ */

/** Çizilen resimler sayfa açık kaldıkça akılda tutulur (kişi + bilgileri) */
const renderedCache = new Map<string, { imageUrl: string; fileName: string }>();

function PreviewCard({
    person,
    missing,
    canEdit,
}: {
    person: SignaturePersonRow;
    missing: string[];
    canEdit: boolean;
}) {
    const key = signatureKey(person);
    const [rendered, setRendered] = useState<Rendered>(() => {
        const hit = renderedCache.get(key);
        return hit ? { kind: "image", ...hit } : { kind: "loading" };
    });
    const [copied, setCopied] = useState(false);
    const requestRef = useRef(0);

    const render = useCallback(async () => {
        const requestId = ++requestRef.current;
        const hit = renderedCache.get(key);
        if (hit) {
            setRendered({ kind: "image", ...hit });
            return;
        }
        setRendered({ kind: "loading" });
        try {
            const imageUrl = await renderSignatureJpeg(
                buildSignatureForJpeg(
                    {
                        fullName: person.fullName,
                        lastName: person.lastName,
                        titleTr: person.titleTr,
                        titleEn: person.titleEn,
                        mobile: person.signaturePhone,
                        email: person.email,
                    },
                    signatureAssetBaseUrl(),
                ),
            );
            const value = { imageUrl, fileName: signatureJpegFileName(person.fullName) };
            renderedCache.set(key, value);
            // Bu arada bilgiler değiştiyse eski resim ekrana yazılmaz
            if (requestId === requestRef.current) setRendered({ kind: "image", ...value });
        } catch (err) {
            if (requestId !== requestRef.current) return;
            setRendered({ kind: "error", message: errMsg(err, "İmza oluşturulamadı.") });
        }
    }, [key, person]);

    useEffect(() => {
        if (missing.length > 0) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void render();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    async function onCopy() {
        try {
            await copyPlainText(SIGNATURE_LEGAL_TEXT);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            /* Tarayıcı izin vermezse düğme değişmez */
        }
    }

    const image = missing.length === 0 && rendered.kind === "image" ? rendered : null;

    return (
        <Card
            icon={Signature}
            title="İmza önizlemesi"
            actions={
                <>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5"
                        disabled={!image}
                        onClick={() => image && downloadDataUrl(image.imageUrl, image.fileName)}
                    >
                        <Download className="size-3.5" aria-hidden />
                        Resmi indir
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5"
                        onClick={() => void onCopy()}
                    >
                        {copied ? (
                            <Check className="size-3.5 text-emerald-600" aria-hidden />
                        ) : (
                            <Copy className="size-3.5" aria-hidden />
                        )}
                        {copied ? "Kopyalandı" : "KVKK metnini kopyala"}
                    </Button>
                </>
            }
        >
            {missing.length > 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-warning-border bg-warning-muted/60 px-6 py-10 text-center text-warning">
                    <ImageIcon className="size-7" aria-hidden />
                    <p className="text-sm font-semibold">İmza henüz oluşturulamıyor</p>
                    <p className="text-[13px]">
                        Eksik: <strong>{missing.join(", ")}</strong>.{" "}
                        {canEdit
                            ? "Yukarıdan doldurup kaydedince imza burada oluşur."
                            : "Kişi kartı tamamlanınca imza burada oluşur."}
                    </p>
                </div>
            ) : rendered.kind === "error" ? (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-md border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
                >
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span className="flex-1">{rendered.message}</span>
                    <Button size="sm" variant="outline" className="h-7" onClick={() => void render()}>
                        Tekrar dene
                    </Button>
                </div>
            ) : image ? (
                <div className="flex flex-col gap-3">
                    <div className="flex justify-center rounded-md bg-secondary/40 p-3 sm:p-5">
                        {/* eslint-disable-next-line @next/next/no-img-element -- data: adresli, üretilmiş resim */}
                        <img
                            src={image.imageUrl}
                            alt={`${person.fullName} e-posta imzası`}
                            width={700}
                            className="block h-auto w-full max-w-[700px] rounded bg-white shadow-md ring-1 ring-border"
                        />
                    </div>
                    <p className="text-[12px] text-muted-foreground">
                        Outlook&apos;a eklemek için:{" "}
                        <strong className="font-medium text-foreground">
                            Dosya › Seçenekler › Posta › İmzalar
                        </strong>
                        . Önce resmi ekleyin, altına KVKK metnini yapıştırın.
                    </p>
                </div>
            ) : (
                <div
                    aria-busy="true"
                    className="flex items-center justify-center gap-2 rounded-md bg-secondary/40 py-20 text-sm text-muted-foreground"
                >
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    İmza hazırlanıyor...
                </div>
            )}
        </Card>
    );
}
