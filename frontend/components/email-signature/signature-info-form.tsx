"use client";

/**
 * İmza bilgileri formu: unvan ve şirket cebi. Mail İmzaları, Mail İmzam ve
 * kişi kartındaki imza bölümü aynı formu kullanır.
 * Yetki: "Mail imzası bilgilerini düzenle" (signatures:edit). Kaydedilenler
 * kişi kartına yazılır. Unvanın İngilizcesi isteğe bağlıdır.
 */

import { useEffect, useState, type ReactNode } from "react";
import { Check, ChevronDown, CircleAlert, Loader2, type LucideIcon } from "lucide-react";

import { InputField, SelectInput, TextInput } from "@/app/(dashboard)/_components/screens/people/person-card-ui";
import { Button } from "@/components/ui/button";
import {
    createSignatureJobTitle,
    renameSignatureJobTitle,
    type SignatureJobTitle,
    fetchSignatureJobTitles,
    updateSignatureInfo,
    type SignaturePersonRow,
} from "@/lib/signatures";
import { cn } from "@/lib/utils";

const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

/* ------------------------------------------------------------------ */
/* Bilgi formu                                                         */
/* ------------------------------------------------------------------ */

/** Unvan listesi sayfa açık kaldıkça bir kez yüklenir */
let jobTitlesCache: Promise<SignatureJobTitle[]> | null = null;

function loadJobTitles(): Promise<SignatureJobTitle[]> {
    jobTitlesCache ??= fetchSignatureJobTitles().catch((err) => {
        jobTitlesCache = null; // hata olursa bir sonraki açılışta yeniden denenir
        throw err;
    });
    return jobTitlesCache;
}

function sortTitles(list: SignatureJobTitle[]): SignatureJobTitle[] {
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
export function SignatureInfoForm({
    person,
    onSaved,
    onTitleRenamed,
}: {
    person: SignaturePersonRow;
    onSaved: (person: SignaturePersonRow) => void;
    /** Unvan listede düzeltildi: aynı unvanı kullanan diğer kişiler de güncellensin */
    onTitleRenamed?: (title: SignatureJobTitle) => void;
}) {

    const [titles, setTitles] = useState<SignatureJobTitle[] | null>(null);
    const [titlesError, setTitlesError] = useState<string | null>(null);
    const [jobTitleId, setJobTitleId] = useState(person.jobTitleId ? String(person.jobTitleId) : "");
    const [phone, setPhone] = useState(formatPhoneInput(person.phone));
    /**
     * Unvan taslağı: "new" = Yeni ile ekleme, "edit" = seçili unvanı düzeltme.
     * enEdited: İngilizce elle değiştirildi.
     */
    const [newTitle, setNewTitle] = useState<{
        mode: "new" | "edit";
        id?: number;
        tr: string;
        en: string;
        enEdited: boolean;
    } | null>(null);
    const [adding, setAdding] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [savedAt, setSavedAt] = useState(0);
    const [savedText, setSavedText] = useState("Kaydedildi");
    /** Şirket cebi boşken kaydet: "şahsi telefonla devam edilsin mi?" sorusu açık */
    const [askPersonal, setAskPersonal] = useState(false);
    /** Numara başkasının şirket cebi: "ortak hat olarak kullanılsın mı?" sorusu (sunucunun mesajı) */
    const [askShared, setAskShared] = useState<string | null>(null);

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

    /** Seçili unvanı listede düzeltir: unvanı kullanan herkese yansır */
    async function renameTitle() {
        const tr = newTitle?.tr.trim();
        const id = newTitle?.id;
        if (!tr || !id) return;
        setAdding(true);
        setError(null);
        try {
            const t = await renameSignatureJobTitle(id, tr, newTitle?.en.trim() || null);
            const next = sortTitles((titles ?? []).map((x) => (x.id === t.id ? t : x)));
            setTitles(next);
            jobTitlesCache = Promise.resolve(next);
            setNewTitle(null);
            setSavedText("Unvan düzeltildi");
            setSavedAt(Date.now());
            onTitleRenamed?.(t);
            if (person.jobTitleId === t.id) {
                onSaved({ ...person, titleTr: t.nameTr, titleEn: t.nameEn });
            }
        } catch (err) {
            setError(errMsg(err, "Unvan düzeltilemedi."));
        } finally {
            setAdding(false);
        }
    }

    async function onSubmit(e: React.FormEvent) {
        e.preventDefault();
        await save(false);
    }

    /**
     * personalConfirmed: kullanıcı "şahsi telefonla devam et" dedi
     * sharedConfirmed: numara başkasının şirket cebi, kullanıcı "ortak hat, yine de kaydet" dedi
     */
    async function save(personalConfirmed: boolean, sharedConfirmed = false) {
        setError(null);
        setAskPersonal(false);
        setAskShared(null);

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

        const input: { jobTitleId?: number; phone?: string; allowSharedPhone?: boolean } = {};
        if (Number(jobTitleId) !== person.jobTitleId) input.jobTitleId = Number(jobTitleId);
        if (phoneChanged) input.phone = formatPhoneInput(phoneValue);
        if (phoneChanged && sharedConfirmed) input.allowSharedPhone = true;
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
            const msg = errMsg(err, "Kaydedilemedi.");
            // Numara başka birinin şirket cebi: hata yerine "ortak hat mı?" diye sorulur
            if (!sharedConfirmed && phoneChanged && /\(şirket cebi\)\.?$/.test(msg)) {
                setAskShared(msg);
            } else {
                setError(msg);
            }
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
                        newTitle?.mode === "edit"
                            ? (() => {
                                  const n = titles?.find((t) => t.id === newTitle.id)?.userCount;
                                  return n && n > 1
                                      ? `Bu unvan ${n} kişide kullanılıyor; düzeltme hepsinin kişi kartına ve imzasına yansır. Yalnızca bu kişinin unvanı yanlışsa doğru unvanı seçin.`
                                      : "Unvanın yazımı düzeltilir; yeni unvan oluşmaz. İngilizcesi boş bırakılabilir.";
                              })()
                            : newTitle
                            ? "İngilizcesi imzada Türkçe unvanın altında görünür. Boş bırakılabilir."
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
                                    onClick={() => setNewTitle({ mode: "new", tr: "", en: "", enEdited: false })}
                                >
                                    Yeni
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 shrink-0"
                                    disabled={!selectedTitle}
                                    title="Seçili unvanın yazımını düzelt"
                                    onClick={() =>
                                        selectedTitle &&
                                        setNewTitle({
                                            mode: "edit",
                                            id: selectedTitle.id,
                                            tr: selectedTitle.nameTr,
                                            en: selectedTitle.nameEn ?? "",
                                            enEdited: Boolean(selectedTitle.nameEn),
                                        })
                                    }
                                >
                                    Düzenle
                                </Button>
                            </div>
                        ) : (
                            <div className="flex flex-col gap-1.5 sm:flex-row">
                                <TextInput
                                    id={id}
                                    autoFocus
                                    placeholder="Unvan (Türkçe)"
                                    value={newTitle.tr}
                                    onChange={(v) =>
                                        setNewTitle((t) => t && { ...t, tr: v })
                                    }
                                />
                                <TextInput
                                    placeholder="Title (English)"
                                    value={newTitle.en}
                                    onChange={(v) => setNewTitle((t) => t && { ...t, en: v, enEdited: true })}
                                />
                                <div className="flex gap-1.5">
                                    <Button
                                        type="button"
                                        size="sm"
                                        className="h-8"
                                        onClick={() =>
                                            void (newTitle.mode === "edit" ? renameTitle() : addTitle())
                                        }
                                        disabled={adding || !newTitle.tr.trim()}
                                    >
                                        {adding && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                                        {newTitle.mode === "edit" ? "Düzelt" : "Ekle"}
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

            {askShared && (
                <div
                    role="alertdialog"
                    aria-labelledby="ask-shared-title"
                    className="flex flex-col gap-3 rounded-md border border-warning-border border-l-4 bg-warning-muted px-4 py-3 text-warning"
                >
                    <div className="flex items-start gap-2.5">
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        <div className="flex flex-col gap-1 text-sm">
                            <p id="ask-shared-title" className="font-semibold">
                                {askShared}
                            </p>
                            <p className="text-[13px]">
                                Bu numara ortak kullanılan bir hatsa iki kişide de kalabilir.
                                Yine de bu kişiye de kaydedilsin mi?
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 bg-card"
                            onClick={() => setAskShared(null)}
                        >
                            Vazgeç
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            className="h-8"
                            autoFocus
                            onClick={() => void save(true, true)}
                        >
                            Ortak hat, yine de kaydet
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

/**
 * Kişi kartındaki bölümlerle aynı görünen kart: ikonlu başlık + içerik.
 * collapsible: başlığa tıklayınca açılır/kapanır; kapalıyken `summary` görünür.
 */
export function Card({
    icon: Icon,
    title,
    aside,
    actions,
    collapsible = false,
    fill = false,
    defaultOpen = true,
    openLabel = "Aç",
    summary,
    children,
}: {
    icon: LucideIcon;
    title: string;
    aside?: string;
    actions?: ReactNode;
    collapsible?: boolean;
    /** Bilgisayarda kalan yüksekliği doldurur (imza önizlemesi) */
    fill?: boolean;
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
        <section
            className={cn(
                "rounded-lg border border-border bg-card shadow-sm",
                fill ? "lg:flex lg:min-h-[260px] lg:flex-1 lg:flex-col" : "lg:shrink-0",
            )}
        >
            {collapsible ? (
                <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    onClick={() => setOpen((o) => !o)}
                    className={cn(
                        "flex w-full items-center gap-x-2.5 rounded-lg px-4 py-2.5 text-left lg:py-1.5 transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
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
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-border px-4 py-2.5 lg:py-1.5">
                    {heading}
                    {actions && <div className="ml-auto flex flex-wrap items-center gap-1.5">{actions}</div>}
                </div>
            )}
            {isOpen && (
                <div id={bodyId} className={cn("p-4 lg:p-3", fill && "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col")}>
                    {children}
                </div>
            )}
        </section>
    );
}
