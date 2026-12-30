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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ArrowLeft,
    Briefcase,
    Building2,
    Check,
    CircleAlert,
    CircleCheck,
    Copy,
    Download,
    ImageIcon,
    Loader2,
    Mail,
    Phone,
    RefreshCw,
    Search,
    Signature,
    UserRoundPen,
} from "lucide-react";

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
import {
    fetchAllSignatures,
    signatureMissingFields,
    type SignaturePersonRow,
    type SignatureJobTitle,
    duplicatePhones,
} from "@/lib/signatures";
import { PersonAvatar } from "@/components/person-avatar";
import { cn } from "@/lib/utils";

import { Card, SignatureInfoForm } from "./signature-info-form";

type Filter = "all" | "ready" | "missing" | "duplicate";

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
    /** Telefon / tablet: liste ile kişi paneli aynı anda sığmaz; biri gösterilir */
    const [showDetail, setShowDetail] = useState(false);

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

    /** İmzasında başkasıyla aynı numara görünenler (eski kayıtlardan kalan tekrarlar) */
    const sameNumber = useMemo(() => duplicatePhones(people ?? []), [people]);

    const counts = useMemo(() => {
        const list = people ?? [];
        const missing = list.filter((p) => signatureMissingFields(p).length > 0).length;
        return { all: list.length, ready: list.length - missing, missing, duplicate: sameNumber.size };
    }, [people, sameNumber]);

    const visible = useMemo(() => {
        const q = normalize(query.trim());
        return (people ?? []).filter((p) => {
            const isMissing = signatureMissingFields(p).length > 0;
            if (filter === "ready" && isMissing) return false;
            if (filter === "missing" && !isMissing) return false;
            if (filter === "duplicate" && !sameNumber.has(p.userId)) return false;
            if (!q) return true;
            return [p.fullName, p.email, p.titleTr ?? "", p.company ?? ""].some((v) =>
                normalize(v).includes(q),
            );
        });
    }, [people, query, filter, sameNumber]);

    const selected = people?.find((p) => p.userId === selectedId) ?? null;

    /** Kaydedilen kişi listede de güncellenir: imza ve eksik etiketi hemen değişir */
    const onSaved = useCallback((updated: SignaturePersonRow) => {
        setPeople((list) =>
            list?.map((p) => (p.userId === updated.userId ? updated : p)) ?? list,
        );
    }, []);

    /** Unvan listede düzeltildi: o unvanı kullanan herkesin satırı ve imzası güncellenir */
    const onTitleRenamed = useCallback((t: SignatureJobTitle) => {
        setPeople((list) =>
            list?.map((p) =>
                p.jobTitleId === t.id ? { ...p, titleTr: t.nameTr, titleEn: t.nameEn } : p,
            ) ?? list,
        );
    }, []);

    return (
        <div className="person-card-scale signature-fit flex flex-col gap-4 lg:gap-2">
            <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5 lg:flex-row lg:items-baseline lg:gap-2">
                    <h1 className="truncate text-lg font-semibold tracking-tight md:text-[18px]">Mail İmzaları</h1>
                    <p className="hidden text-[13px] text-muted-foreground sm:block">
                        Çalışanların imzaları kişi kartlarından otomatik oluşur.
                    </p>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 md:text-xs"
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
                <div className="grid items-start gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[280px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch lg:gap-2.5">
                    {/* ---------------- Kişi listesi ---------------- */}
                    <section
                        aria-label="Kişiler"
                        className={cn(
                            "flex-col gap-2.5 rounded-lg border border-border bg-card p-3 shadow-sm lg:flex lg:min-h-0 lg:gap-2",
                            showDetail ? "hidden" : "flex",
                        )}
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

                        {/* Aynı numarayı kullananlar: ortak hat olabilir, yanlışlıkla girilmiş de olabilir */}
                        {(counts.duplicate > 0 || filter === "duplicate") && (
                            <button
                                type="button"
                                onClick={() => setFilter(filter === "duplicate" ? "all" : "duplicate")}
                                className={cn(
                                    "flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-[12px] transition-colors",
                                    filter === "duplicate"
                                        ? "border-border bg-secondary text-foreground"
                                        : "border-transparent text-muted-foreground hover:bg-secondary/60",
                                )}
                            >
                                <Phone className="size-3.5 shrink-0" aria-hidden />
                                <span className="flex-1">
                                    {counts.duplicate} kişi ortak numara kullanıyor
                                </span>
                                <span className="font-medium underline-offset-2 hover:underline">
                                    {filter === "duplicate" ? "Tümünü göster" : "Göster"}
                                </span>
                            </button>
                        )}

                        <ul className="relative -mx-1 flex max-h-[calc(100dvh-300px)] min-h-40 flex-col gap-0.5 overflow-y-auto px-1 py-0.5 lg:max-h-none lg:min-h-0 lg:flex-1">
                            {visible.length === 0 ? (
                                <li className="px-2 py-10 text-center text-sm text-muted-foreground">
                                    Aramaya uyan kişi yok.
                                </li>
                            ) : (
                                visible.map((p) => (
                                    <PersonRow
                                        key={p.userId}
                                        person={p}
                                        sameNumberAs={sameNumber.get(p.userId)}
                                        active={p.userId === selectedId}
                                        onSelect={() => {
                                            setSelectedId(p.userId);
                                            // Dar ekranda kişi paneline geç ve sayfanın başına dön
                                            setShowDetail(true);
                                            window.scrollTo({ top: 0 });
                                            document.querySelector("main")?.scrollTo({ top: 0 });
                                        }}
                                    />
                                ))
                            )}
                        </ul>
                    </section>

                    {/* ---------------- Seçilen kişi ---------------- */}
                    <div className={cn("min-w-0 flex-col gap-4 lg:flex lg:min-h-0 lg:gap-2.5 lg:overflow-y-auto", showDetail ? "flex" : "hidden")}>
                        {/* Dar ekranda listeye dönüş */}
                        <button
                            type="button"
                            onClick={() => setShowDetail(false)}
                            className="inline-flex h-9 w-fit items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium lg:hidden"
                        >
                            <ArrowLeft className="size-4" aria-hidden />
                            Kişiler
                        </button>
                        {selected ? (
                            <PersonPanel
                                key={selected.userId}
                                person={selected}
                                sameNumberAs={sameNumber.get(selected.userId)}
                                canEdit={canEdit}
                                onSaved={onSaved}
                                onTitleRenamed={onTitleRenamed}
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
    sameNumberAs,
}: {
    person: SignaturePersonRow;
    active: boolean;
    onSelect: () => void;
    /** Aynı numarayı kullanan diğer kişiler */
    sameNumberAs?: string[];
}) {
    const missing = signatureMissingFields(person);
    const warn = missing.length > 0;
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
                <span aria-hidden className="relative shrink-0">
                    <PersonAvatar
                        person={{ id: person.userId, fullName: person.fullName }}
                        className={cn(
                            "size-8 text-[11px] ring-1 ring-inset ring-border",
                            active && "bg-teal-600 text-white ring-2 ring-teal-600",
                        )}
                    />
                    <span
                        className={cn(
                            "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-card",
                            warn ? "bg-amber-500" : "bg-emerald-500",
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
                            warn ? "text-warning" : "text-muted-foreground",
                        )}
                    >
                        {missing.length > 0
                            ? `Eksik: ${missing.join(", ")}`
                            : sameNumberAs
                              ? `Ortak numara: ${sameNumberAs.join(", ")}`
                              : person.signaturePhoneSource === "personal"
                                ? `${person.titleTr ?? person.email} · şahsi telefon`
                                : (person.titleTr ?? person.email)}
                    </span>
                </span>
                <span className="sr-only">
                    {missing.length > 0 ? "Eksik bilgi var" : sameNumberAs ? "İmza hazır, ortak numara" : "İmza hazır"}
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
    onTitleRenamed,
    sameNumberAs,
}: {
    person: SignaturePersonRow;
    canEdit: boolean;
    onSaved: (person: SignaturePersonRow) => void;
    onTitleRenamed: (title: SignatureJobTitle) => void;
    /** Aynı numarayı kullanan diğer kişiler */
    sameNumberAs?: string[];
}) {
    const missing = signatureMissingFields(person);

    return (
        <>
            {/* Başlık: kişi kartı başlığıyla aynı düzen */}
            <header className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-lg border border-border bg-card px-4 py-3 shadow-sm lg:shrink-0 lg:py-2">
                <PersonAvatar
                    person={{ id: person.userId, fullName: person.fullName }}
                    className="size-10 text-sm ring-1 ring-inset ring-border"
                />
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
                        {sameNumberAs && (
                            <span
                                className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 text-[11px] font-medium leading-5 text-muted-foreground"
                                title={`Ortak numara: ${sameNumberAs.join(", ")}`}
                            >
                                <Phone className="size-3" aria-hidden />
                                Ortak numara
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

            {sameNumberAs && (
                <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-lg border border-border bg-secondary/50 px-4 py-3 text-[13px] lg:shrink-0 lg:py-1.5 text-muted-foreground"
                >
                    <Phone className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <p>
                        İmzadaki numara (<strong className="tabular-nums text-foreground">{person.signaturePhone}</strong>){" "}
                        <strong className="text-foreground">{sameNumberAs.join(", ")}</strong> kişisinde de kayıtlı.
                        Ortak kullanılan bir hatsa sorun yok. Yanlışlıkla girildiyse bu kişide doğru numarayı yazın.
                    </p>
                </div>
            )}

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
                        onTitleRenamed={onTitleRenamed}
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
            fill
            actions={
                <>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 md:text-xs"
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
                        className="h-8 gap-1.5 md:text-xs"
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
                <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:gap-2">
                    {/* Bilgisayarda resim, kalan alana sığacak kadar büyür/küçülür: sayfa kaymaz */}
                    <div className="flex justify-center rounded-md bg-secondary/40 p-3 sm:p-5 lg:min-h-0 lg:flex-1 lg:items-center lg:p-2 lg:[container-type:size]">
                        {/* eslint-disable-next-line @next/next/no-img-element -- data: adresli, üretilmiş resim */}
                        <img
                            src={image.imageUrl}
                            alt={`${person.fullName} e-posta imzası`}
                            width={700}
                            className="block h-auto w-full max-w-[700px] lg:w-[min(100cqw,900px,186cqh)] lg:max-w-none rounded bg-white shadow-md ring-1 ring-border"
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
