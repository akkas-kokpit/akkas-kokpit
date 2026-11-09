"use client";

import {
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    Download,
    Eye,
    EyeOff,
    FileText,
    FileUp,
    History,
    Image as ImageIcon,
    Loader2,
    Mail,
    Plus,
    Paperclip,
    Pencil,
    Trash2,
    X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fullName, ROLE_LABELS, type Person } from "@/lib/users";
import {
    addDependent,
    addGmailAccount,
    addEmergencyContact,
    BLOOD_TYPE_LABELS,
    canPreviewDocument,
    createGroupCompany,
    createJobTitle,
    deleteDependent,
    deleteGmailAccount,
    deleteDocument,
    deleteEmergencyContact,
    DEPENDENT_RELATION_LABELS,
    DOCUMENT_ACCEPT,
    DOCUMENT_MAX_SIZE,
    DOCUMENT_TYPE_LABELS,
    fetchDocumentBlob,
    formatFileSize,
    uploadDocument,
    EMPLOYMENT_STATUS_LABELS,
    fetchGroupCompanies,
    fetchJobTitles,
    fetchProfile,
    fetchSensitiveLogs,
    GENDER_LABELS,
    MARITAL_STATUS_LABELS,
    revealSensitive,
    revealGmailAccountPassword,
    SENSITIVE_ACTION_LABELS,
    SENSITIVE_FIELD_LABELS,
    setOutlookPassword,
    updateDependent,
    updateGmailAccount,
    updateEmergencyContact,
    updateProfile,
    type BloodType,
    type Dependent,
    type DependentRelation,
    type EmergencyContact,
    type EmploymentStatus,
    type Gender,
    type GroupCompany,
    type JobTitle,
    type MaritalStatus,
    type PersonnelDocument,
    type PersonnelGmailAccount,
    type PersonnelDocumentType,
    type PersonnelProfile,
    type PersonnelProfileInput,
    type SensitiveLog,
} from "@/lib/personnel";

import {
    Field,
    FieldGrid,
    ReadonlyField,
    formatDate,
    formatDateTime,
    InputField,
    MiniButton,
    orNull,
    Section,
    SelectInput,
    seniority,
    SensitiveValue,
    SubHeading,
    TextArea,
    TextInput,
    TriState,
    TriStateText,
    Value,
} from "./person-card-ui";

/* ------------------------------------------------------------------ */
/* Tipler                                                              */
/* ------------------------------------------------------------------ */

export type Notify = (input: {
    kind: "success" | "error";
    title: string;
    description?: string;
}) => void;

export type SectionKey = "general" | "org" | "contact" | "work" | "identity";

/** Düzenleme formu: tüm alanlar metin; boş metin = temizle */
type Draft = {
    birthDate: string;
    gender: Gender | "";
    maidenName: string;
    maritalStatus: MaritalStatus | "";
    bloodType: BloodType | "";

    companyId: string;
    jobTitleId: string;
    employmentStatus: EmploymentStatus;

    extension: string;
    personalEmail: string;
    personalPhone: string;
    outlookPassword: string; // boş = değiştirme
    clearOutlookPassword: boolean;

    actualStartDate: string;
    officialStartDate: string;
    leaveDate: string;
    leaveReason: string;
    hasBes: boolean | null;
    hasIep: boolean | null;
    hasMesem: boolean | null;

    tcNo: string; // boş = değiştirme
    clearTcNo: boolean;
    iban: string; // boş = değiştirme
    clearIban: boolean;
    address: string;
};

type Errors = Partial<Record<keyof Draft, string>>;

/* ------------------------------------------------------------------ */
/* Doğrulama (backend de aynı kontrolü yapar; bu sadece hızlı uyarı)   */
/* ------------------------------------------------------------------ */

function isValidTcNo(value: string): boolean {
    if (!/^[1-9]\d{10}$/.test(value)) return false;
    const d = value.split("").map(Number);
    const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
    const even = d[1]! + d[3]! + d[5]! + d[7]!;
    const d10 = (((odd * 7 - even) % 10) + 10) % 10;
    const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
    return d[9] === d10 && d[10] === d11;
}

function isValidIban(value: string): boolean {
    if (!/^TR\d{24}$/.test(value)) return false;
    const r = (value.slice(4) + value.slice(0, 4)).replace(/[A-Z]/g, (c) =>
        String(c.charCodeAt(0) - 55),
    );
    let rem = 0;
    for (const ch of r) rem = (rem * 10 + Number(ch)) % 97;
    return rem === 1;
}

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const digits = (v: string) => v.replace(/\D/g, "");
const ibanClean = (v: string) => v.replace(/\s+/g, "").toUpperCase();

/** Ad/soyad alanları: harf, boşluk, kesme, tire ve nokta dışındakileri atar */
const lettersOnly = (v: string) => v.replace(/[^\p{L}\s'.-]/gu, "");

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

/* ------------------------------------------------------------------ */
/* Profil ↔ form                                                       */
/* ------------------------------------------------------------------ */

function toDraft(p: PersonnelProfile): Draft {
    const s = p.sensitive;
    return {
        birthDate: p.birthDate ?? "",
        gender: p.gender ?? "",
        maidenName: s?.maidenName ?? "",
        maritalStatus: s?.maritalStatus ?? "",
        bloodType: s?.bloodType ?? "",

        companyId: p.company ? String(p.company.id) : "",
        jobTitleId: p.jobTitle ? String(p.jobTitle.id) : "",
        employmentStatus: p.employmentStatus,

        extension: p.extension ?? "",
        personalEmail: s?.personalEmail ?? "",
        personalPhone: s?.personalPhone ?? "",
        outlookPassword: "",
        clearOutlookPassword: false,

        actualStartDate: s?.actualStartDate ?? "",
        officialStartDate: s?.officialStartDate ?? "",
        leaveDate: s?.leaveDate ?? "",
        leaveReason: s?.leaveReason ?? "",
        hasBes: s?.hasBes ?? null,
        hasIep: s?.hasIep ?? null,
        hasMesem: s?.hasMesem ?? null,

        tcNo: "",
        clearTcNo: false,
        iban: "",
        clearIban: false,
        address: s?.address ?? "",
    };
}

/** Sadece düzenlenen bölümün alanlarını gönderir. */
function buildPayload(section: SectionKey, d: Draft): PersonnelProfileInput {
    switch (section) {
        case "general":
            return {
                birthDate: d.birthDate || null,
                gender: d.gender || null,
                maidenName: orNull(d.maidenName),
                maritalStatus: d.maritalStatus || null,
                bloodType: d.bloodType || null,
            };
        case "org":
            return {
                companyId: d.companyId ? Number(d.companyId) : null,
                jobTitleId: d.jobTitleId ? Number(d.jobTitleId) : null,
                employmentStatus: d.employmentStatus,
            };
        case "contact":
            return {
                extension: orNull(d.extension),
                personalEmail: orNull(d.personalEmail),
                personalPhone: orNull(d.personalPhone),
            };
        case "work":
            return {
                actualStartDate: d.actualStartDate || null,
                officialStartDate: d.officialStartDate || null,
                leaveDate: d.leaveDate || null,
                leaveReason: orNull(d.leaveReason),
                hasBes: d.hasBes,
                hasIep: d.hasIep,
                hasMesem: d.hasMesem,
                // Ayrılış tarihi silinirse tekrar "Çalışıyor"
                ...(d.leaveDate ? {} : { employmentStatus: "WORKING" as const }),
            };
        case "identity": {
            const payload: PersonnelProfileInput = { address: orNull(d.address) };
            if (d.clearTcNo) payload.tcNo = null;
            else if (d.tcNo.trim()) payload.tcNo = digits(d.tcNo);
            if (d.clearIban) payload.iban = null;
            else if (d.iban.trim()) payload.iban = ibanClean(d.iban);
            return payload;
        }
    }
}

/** Tek bir alanın hatası (yazarken/çıkarken ve kaydederken aynı kural) */
function fieldError(key: keyof Draft, d: Draft): string | undefined {
    switch (key) {
        case "personalEmail": {
            const v = d.personalEmail.trim();
            return v && !isEmail(v) ? "Geçerli bir e-posta girin." : undefined;
        }
        case "personalPhone": {
            const v = d.personalPhone.trim();
            return v && !isPhone(v) ? "0 ile başlayan 11 haneli bir numara girin." : undefined;
        }
        case "extension": {
            const v = d.extension.trim();
            return v && !/^\d{2,6}$/.test(v) ? "Dahili 2–6 haneli olmalı." : undefined;
        }
        case "leaveDate":
            return d.leaveDate && d.actualStartDate && d.leaveDate < d.actualStartDate
                ? "Ayrılış tarihi işe başlamadan önce olamaz."
                : undefined;
        case "tcNo":
            return !d.clearTcNo && d.tcNo.trim() && !isValidTcNo(digits(d.tcNo))
                ? "Geçersiz TC kimlik no (11 hane ve kontrol haneleri tutmalı)."
                : undefined;
        case "iban": {
            if (d.clearIban || !d.iban.trim()) return undefined;
            const iban = ibanClean(d.iban);
            if (!/^TR\d{24}$/.test(iban)) return "IBAN, TR ile birlikte 26 karakter (TR + 24 rakam) olmalıdır.";
            return isValidIban(iban) ? undefined : "IBAN kontrol basamakları geçersiz. Lütfen numarayı kontrol edin.";
        }
        default:
            return undefined;
    }
}

const SECTION_FIELDS: Partial<Record<SectionKey, (keyof Draft)[]>> = {
    contact: ["extension", "personalEmail", "personalPhone"],
    work: ["leaveDate"],
    identity: ["tcNo", "iban"],
};

function validate(section: SectionKey, d: Draft): Errors {
    const e: Errors = {};
    for (const key of SECTION_FIELDS[section] ?? []) {
        const msg = fieldError(key, d);
        if (msg) e[key] = msg;
    }
    return e;
}

/** Bir alandan çıkınca hatayı göster (kaydetmeyi beklemeden) */
function useBlurErrors(editing: boolean, draft: Draft | null, errors: Errors) {
    const [blurred, setBlurred] = useState<Partial<Record<keyof Draft, boolean>>>({});
    if (!editing && Object.keys(blurred).length > 0) setBlurred({});
    return {
        blur: (key: keyof Draft) => () => setBlurred((b) => ({ ...b, [key]: true })),
        live: (key: keyof Draft) =>
            errors[key] ?? (blurred[key] && draft ? fieldError(key, draft) : undefined),
    };
}

/** "Kayıtlı: 1********34" — okunaklı */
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

export function initials(person: Person) {
    return fullName(person)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]!.toLocaleUpperCase("tr-TR"))
        .join("");
}

export const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

/* ------------------------------------------------------------------ */
/* Profil verisi + bölüm düzenleme durumu (sayfa bunu kullanır)        */
/* ------------------------------------------------------------------ */

export function usePersonProfile(userId: number, onNotify: Notify) {
    const [profile, setProfile] = useState<PersonnelProfile | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [companies, setCompanies] = useState<GroupCompany[]>([]);
    const [jobTitles, setJobTitles] = useState<JobTitle[]>([]);

    const [editing, setEditing] = useState<SectionKey | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [errors, setErrors] = useState<Errors>({});
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        try {
            const [p, c, t] = await Promise.all([
                fetchProfile(userId),
                fetchGroupCompanies(),
                fetchJobTitles(),
            ]);
            setProfile(p);
            setCompanies(c);
            setJobTitles(t);
            setLoadError(null);
        } catch (err) {
            setLoadError(errMsg(err, "Kişi kartı yüklenemedi."));
        }
    }, [userId]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    function startEdit(section: SectionKey) {
        if (!profile) return;
        setEditing(section);
        setDraft(toDraft(profile));
        setErrors({});
    }

    function cancelEdit() {
        setEditing(null);
        setDraft(null);
        setErrors({});
    }

    function set<K extends keyof Draft>(key: K, value: Draft[K]) {
        setDraft((d) => (d ? { ...d, [key]: value } : d));
        setErrors((e) => ({ ...e, [key]: undefined }));
    }

    async function save() {
        if (!editing || !draft) return;
        const found = validate(editing, draft);
        if (Object.values(found).some(Boolean)) {
            setErrors(found);
            return;
        }

        // Hiçbir şey değişmediyse kaydetme, "güncellendi" de deme: sessizce kapat
        const unchanged =
            profile !== null &&
            JSON.stringify(buildPayload(editing, draft)) ===
            JSON.stringify(buildPayload(editing, toDraft(profile))) &&
            !draft.outlookPassword &&
            !draft.clearOutlookPassword;
        if (unchanged) {
            cancelEdit();
            return;
        }

        setSaving(true);
        try {
            let next = await updateProfile(userId, buildPayload(editing, draft));

            if (editing === "contact") {
                if (draft.clearOutlookPassword) {
                    await setOutlookPassword(userId, null);
                    next = await fetchProfile(userId);
                } else if (draft.outlookPassword) {
                    await setOutlookPassword(userId, draft.outlookPassword);
                    next = await fetchProfile(userId);
                }
            }

            setProfile(next);
            cancelEdit();
            onNotify({ kind: "success", title: "Kişi kartı güncellendi." });
        } catch (err) {
            onNotify({
                kind: "error",
                title: "Kaydedilemedi.",
                description: errMsg(err, "Bilinmeyen hata."),
            });
        } finally {
            setSaving(false);
        }
    }

    /** Bir bölüme verilecek ortak düzenleme özellikleri */
    function editProps(section: SectionKey, canEdit: boolean): EditProps {
        return {
            editing: editing === section,
            draft,
            errors,
            set,
            canEdit: canEdit && !editing,
            saving,
            onEdit: () => startEdit(section),
            onCancel: cancelEdit,
            onSave: save,
        };
    }

    return {
        profile,
        setProfile,
        loadError,
        load,
        companies,
        jobTitles,
        addCompany: (c: GroupCompany) =>
            setCompanies((l) => sortBy([...l, c], (x) => x.name)),
        addJobTitle: (t: JobTitle) =>
            setJobTitles((l) => sortBy([...l, t], (x) => x.nameTr)),
        editing,
        cancelEdit,
        editProps,
    };
}

export function sortBy<T>(list: T[], key: (x: T) => string): T[] {
    return list.sort((a, b) => key(a).localeCompare(key(b), "tr-TR"));
}

export function StatusChip({
    tone,
    children,
}: {
    tone: "ok" | "muted" | "danger";
    children: React.ReactNode;
}) {
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-5",
                tone === "ok" &&
                "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
                tone === "muted" && "bg-secondary text-muted-foreground",
                tone === "danger" &&
                "bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-400",
            )}
        >
            <span
                aria-hidden
                className={cn(
                    "size-1.5 rounded-full",
                    tone === "ok" && "bg-emerald-500",
                    tone === "muted" && "bg-subtle",
                    tone === "danger" && "bg-red-500",
                )}
            />
            {children}
        </span>
    );
}

/* ------------------------------------------------------------------ */
/* Bölümler                                                            */
/* ------------------------------------------------------------------ */

export type EditProps = {
    editing: boolean;
    draft: Draft | null;
    errors?: Errors;
    set: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
    canEdit: boolean;
    saving: boolean;
    onEdit: () => void;
    onCancel: () => void;
    onSave: () => void;
};

const options = <T extends string>(labels: Record<T, string>) =>
    (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

/* ------------------------------ Genel ------------------------------ */

export function GeneralSection({
    person,
    profile,
    editing,
    draft,
    errors = {},
    set,
    ...edit
}: EditProps & { person: Person; profile: PersonnelProfile }) {
    const s = profile.sensitive;
    const showSensitive = s !== null;

    return (
        <Section id="pc-general" title="Genel" editing={editing} {...edit}>
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <ReadonlyField label="Ad Soyad" note="Hesap bilgileri panelinden değişir.">
                        {fullName(person)}
                    </ReadonlyField>
                    {showSensitive && (
                        <InputField label="Kızlık soyadı">
                            {({ id }) => (
                                <TextInput
                                    id={id}
                                    autoComplete="off"
                                    value={draft.maidenName}
                                    onChange={(v) => set("maidenName", lettersOnly(v))}
                                />
                            )}
                        </InputField>
                    )}
                    <InputField label="Doğum tarihi" error={errors.birthDate}>
                        {({ id, invalid }) => (
                            <DateField
                                id={id}
                                invalid={invalid}
                                max={todayIso()}
                                value={draft.birthDate}
                                onChange={(v) => set("birthDate", v)}
                            />
                        )}
                    </InputField>
                    <InputField label="Cinsiyet">
                        {({ id }) => (
                            <SelectInput id={id} value={draft.gender} onChange={(v) => set("gender", v)} options={options(GENDER_LABELS)} />
                        )}
                    </InputField>
                    {showSensitive && (
                        <>
                            <InputField label="Medeni durum">
                                {({ id }) => (
                                    <SelectInput id={id} value={draft.maritalStatus} onChange={(v) => set("maritalStatus", v)} options={options(MARITAL_STATUS_LABELS)} />
                                )}
                            </InputField>
                            <InputField label="Kan grubu">
                                {({ id }) => (
                                    <SelectInput id={id} value={draft.bloodType} onChange={(v) => set("bloodType", v)} options={options(BLOOD_TYPE_LABELS)} />
                                )}
                            </InputField>
                        </>
                    )}
                </div>
            ) : (
                <FieldGrid>
                    <Field label="Ad Soyad">{fullName(person)}</Field>
                    {showSensitive && (
                        <Field label="Kızlık soyadı">
                            <Value>{s.maidenName}</Value>
                        </Field>
                    )}
                    <Field label="Doğum tarihi">
                        <Value>{formatDate(profile.birthDate)}</Value>
                    </Field>
                    <Field label="Cinsiyet">
                        <Value>{profile.gender && GENDER_LABELS[profile.gender]}</Value>
                    </Field>
                    {showSensitive && (
                        <>
                            <Field label="Medeni durum">
                                <Value>{s.maritalStatus && MARITAL_STATUS_LABELS[s.maritalStatus]}</Value>
                            </Field>
                            <Field label="Kan grubu">
                                <Value>{s.bloodType && BLOOD_TYPE_LABELS[s.bloodType]}</Value>
                            </Field>
                        </>
                    )}
                </FieldGrid>
            )}
        </Section>
    );
}

/* ------------------------------ Kurum ------------------------------ */

export function OrgSection({
    person,
    profile,
    companies,
    jobTitles,
    onCompanyCreated,
    onJobTitleCreated,
    editing,
    draft,
    set,
    onNotify,
    ...edit
}: EditProps & {
    person: Person;
    profile: PersonnelProfile;
    companies: GroupCompany[];
    jobTitles: JobTitle[];
    onCompanyCreated: (c: GroupCompany) => void;
    onJobTitleCreated: (t: JobTitle) => void;
    onNotify: Notify;
}) {
    const [newCompany, setNewCompany] = useState<string | null>(null);
    const [newTitle, setNewTitle] = useState<{ tr: string; en: string } | null>(null);
    const [adding, setAdding] = useState(false);

    async function addCompany() {
        const name = newCompany?.trim();
        if (!name) return;
        setAdding(true);
        try {
            const c = await createGroupCompany(name);
            onCompanyCreated(c);
            set("companyId", String(c.id));
            setNewCompany(null);
        } catch (err) {
            onNotify({ kind: "error", title: "Firma eklenemedi.", description: errMsg(err, "") });
        } finally {
            setAdding(false);
        }
    }

    async function addTitle() {
        const tr = newTitle?.tr.trim();
        if (!tr) return;
        setAdding(true);
        try {
            const t = await createJobTitle(tr, orNull(newTitle?.en ?? ""));
            onJobTitleCreated(t);
            set("jobTitleId", String(t.id));
            setNewTitle(null);
        } catch (err) {
            onNotify({ kind: "error", title: "Unvan eklenemedi.", description: errMsg(err, "") });
        } finally {
            setAdding(false);
        }
    }

    return (
        <Section
            id="pc-org"
            title="Kurum"
            editing={editing}
            {...edit}
            onCancel={() => {
                setNewCompany(null);
                setNewTitle(null);
                edit.onCancel();
            }}
        >
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <InputField label="Firma">
                        {({ id }) =>
                            newCompany === null ? (
                                <div className="flex gap-1.5">
                                    <SelectInput
                                        id={id}
                                        value={draft.companyId}
                                        onChange={(v) => set("companyId", v)}
                                        options={companies.map((c) => ({ value: String(c.id), label: c.name }))}
                                    />
                                    <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" onClick={() => setNewCompany("")}>
                                        Yeni
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex gap-1.5">
                                    <TextInput id={id} autoFocus placeholder="Firma adı" value={newCompany} onChange={setNewCompany} />
                                    <Button type="button" size="sm" className="h-8 shrink-0" onClick={addCompany} disabled={adding || !newCompany.trim()}>
                                        Ekle
                                    </Button>
                                    <Button type="button" variant="ghost" size="sm" className="h-8 shrink-0" onClick={() => setNewCompany(null)}>
                                        Vazgeç
                                    </Button>
                                </div>
                            )
                        }
                    </InputField>

                    <InputField label="Çalışma durumu" hint="Sisteme giriş izni (Aktif/Pasif) bundan ayrıdır.">
                        {({ id }) => (
                            <SelectInput
                                id={id}
                                allowEmpty={false}
                                value={draft.employmentStatus}
                                onChange={(v) => set("employmentStatus", (v || "WORKING") as EmploymentStatus)}
                                options={options(EMPLOYMENT_STATUS_LABELS)}
                            />
                        )}
                    </InputField>

                    <InputField label="Unvan" wide>
                        {({ id }) =>
                            newTitle === null ? (
                                <div className="flex gap-1.5">
                                    <SelectInput
                                        id={id}
                                        value={draft.jobTitleId}
                                        onChange={(v) => set("jobTitleId", v)}
                                        options={jobTitles.map((t) => ({ value: String(t.id), label: t.nameTr }))}
                                    />
                                    <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" onClick={() => setNewTitle({ tr: "", en: "" })}>
                                        Yeni
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-1.5 sm:flex-row">
                                    <TextInput id={id} autoFocus placeholder="Unvan (Türkçe)" value={newTitle.tr} onChange={(v) => setNewTitle((t) => t && { ...t, tr: v })} />
                                    <TextInput placeholder="Title (English)" value={newTitle.en} onChange={(v) => setNewTitle((t) => t && { ...t, en: v })} />
                                    <div className="flex gap-1.5">
                                        <Button type="button" size="sm" className="h-8" onClick={addTitle} disabled={adding || !newTitle.tr.trim()}>
                                            Ekle
                                        </Button>
                                        <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => setNewTitle(null)}>
                                            Vazgeç
                                        </Button>
                                    </div>
                                </div>
                            )
                        }
                    </InputField>
                </div>
            ) : (
                <FieldGrid>
                    <Field label="Firma">
                        <Value>{profile.company?.name}</Value>
                    </Field>
                    <Field label="Çalışma durumu">
                        {EMPLOYMENT_STATUS_LABELS[profile.employmentStatus]}
                    </Field>
                    <Field label="Unvan">
                        <Value>{profile.jobTitle?.nameTr}</Value>
                    </Field>
                    <Field label="Title (EN)">
                        <Value>{profile.jobTitle?.nameEn}</Value>
                    </Field>
                    <Field label="Sistem rolü" hint="Hesap bilgileri panelinden değişir.">
                        {ROLE_LABELS[person.role]}
                    </Field>
                </FieldGrid>
            )}
        </Section>
    );
}

/* ----------------------------- İletişim ---------------------------- */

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

/* --------------------------- İş bilgileri -------------------------- */

export function WorkSection({
    profile,
    editing,
    draft,
    errors = {},
    set,
    ...edit
}: EditProps & { profile: PersonnelProfile }) {
    const s = profile.sensitive!;
    const tenure = seniority(s.actualStartDate, s.leaveDate);

    return (
        <Section id="pc-work" title="İş bilgileri" editing={editing} {...edit}>
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <SubHeading>Tarihler</SubHeading>
                    <InputField label="İşe başlama (gerçek)">
                        {({ id }) => (
                            <DateField id={id} value={draft.actualStartDate} onChange={(v) => set("actualStartDate", v)} />
                        )}
                    </InputField>
                    <InputField label="İşe başlama (resmi)">
                        {({ id }) => (
                            <DateField id={id} value={draft.officialStartDate} onChange={(v) => set("officialStartDate", v)} />
                        )}
                    </InputField>
                    <InputField label="İşten ayrılış" error={errors.leaveDate}>
                        {({ id, invalid }) => (
                            <DateField
                                id={id}
                                invalid={invalid}
                                min={draft.actualStartDate || undefined}
                                value={draft.leaveDate}
                                onChange={(v) => set("leaveDate", v)}
                            />
                        )}
                    </InputField>
                    <div className="col-span-full">
                        <InputField
                            label="Ayrılış nedeni"
                            hint={
                                draft.leaveDate
                                    ? "Ayrılış tarihi girildiği için çalışma durumu 'Ayrıldı' olacak. Sisteme giriş izni ayrıca kapatılmalı."
                                    : "Önce ayrılış tarihini girin."
                            }
                        >
                            {({ id }) => (
                                <TextInput
                                    id={id}
                                    disabled={!draft.leaveDate}
                                    placeholder={draft.leaveDate ? "Örn. İstifa, emeklilik" : ""}
                                    value={draft.leaveReason}
                                    onChange={(v) => set("leaveReason", v)}
                                />
                            )}
                        </InputField>
                    </div>

                    <SubHeading>Haklar</SubHeading>
                    {(
                        [
                            { key: "hasBes", label: "BES" },
                            { key: "hasIep", label: "İEP" },
                            { key: "hasMesem", label: "MESEM" },
                        ] as const
                    ).map(({ key, label }) => (
                        <div key={key} className="flex min-w-0 flex-col gap-0.5">
                            <span className="text-[11px] text-muted-foreground">{label}</span>
                            <TriState label={label} value={draft[key]} onChange={(v) => set(key, v)} />
                        </div>
                    ))}
                </div>
            ) : (
                <FieldGrid>
                    <Field label="İşe başlama (gerçek)" hint={tenure ? `Kıdem: ${tenure}` : undefined}>
                        <Value>{formatDate(s.actualStartDate)}</Value>
                    </Field>
                    <Field label="İşe başlama (resmi)">
                        <Value>{formatDate(s.officialStartDate)}</Value>
                    </Field>
                    <Field label="İşten ayrılış tarihi">
                        <Value>{formatDate(s.leaveDate)}</Value>
                    </Field>
                    <Field label="Ayrılış nedeni">
                        <Value>{s.leaveReason}</Value>
                    </Field>
                    <div className="contents">
                        <Field label="BES">
                            <TriStateText value={s.hasBes} />
                        </Field>
                        <Field label="İEP">
                            <TriStateText value={s.hasIep} />
                        </Field>
                        <Field label="MESEM">
                            <TriStateText value={s.hasMesem} />
                        </Field>
                    </div>
                </FieldGrid>
            )}
        </Section>
    );
}

/* ------------------------------ Özlük ------------------------------ */

export function IdentitySection({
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
    const tcError = errors.tcNo ?? (draft && tcFull ? fieldError("tcNo", draft) : undefined);
    const ibanError = errors.iban ?? (draft && ibanFull ? fieldError("iban", draft) : undefined);

    return (
        <div className="flex flex-col gap-3">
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
            <DocumentsSection userId={userId} documents={s.documents ?? NO_DOCUMENTS} />
        </div>
    );
}

/* ----------------------------- Evraklar ---------------------------- */

type DocumentDraft = {
    type: PersonnelDocumentType | "";
    title: string;
    validUntil: string;
    file: File | null;
};

const EMPTY_DOCUMENT_DRAFT: DocumentDraft = {
    type: "",
    title: "",
    validUntil: "",
    file: null,
};

const ACCEPTED_EXTENSIONS = DOCUMENT_ACCEPT.split(",");

/** Sabit boş liste: her çizimde yeni [] oluşup listeyi sıfırlamasın */
const NO_DOCUMENTS: PersonnelDocument[] = [];

function checkDocumentFile(file: File): string | null {
    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
        return "Yalnızca PDF, Word ve görsel dosyaları yüklenebilir.";
    }
    if (file.size > DOCUMENT_MAX_SIZE) return "Dosya 10 MB'tan büyük olamaz.";
    return null;
}

/** Süresi geçmiş: kırmızı, 30 gün içinde dolacak: sarı */
function validityTone(validUntil: string): "ok" | "muted" | "danger" {
    const today = todayIso();
    if (validUntil < today) return "danger";
    const soon = ymdToIso(addDays(todayYmd(), 30));
    return validUntil <= soon ? "muted" : "ok";
}

/**
 * Özlük evrakları. Bu bölüm yalnızca hassas bilgileri görebilen (Admin)
 * kullanıcıya gösterilir; backend de yükleme, açma ve silmeyi Admin'e kısıtlar.
 */
export function DocumentsSection({
    userId,
    documents,
}: {
    userId: number;
    documents: PersonnelDocument[];
}) {
    const [items, setItems] = useState(documents);
    const [draft, setDraft] = useState<DocumentDraft | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [confirmId, setConfirmId] = useState<number | null>(null);
    const [openingId, setOpeningId] = useState<number | null>(null);
    const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);

    // Profil yeniden yüklenince listeyi güncelle
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setItems(documents);
    }, [documents]);

    function openForm() {
        setDraft(EMPTY_DOCUMENT_DRAFT);
        setError(null);
        setConfirmId(null);
    }

    function closeForm() {
        setDraft(null);
        setError(null);
    }

    async function save() {
        if (!draft) return;
        if (!draft.type) return setError("Evrak türünü seçin.");
        if (draft.type === "OTHER" && !draft.title.trim()) {
            return setError("\"Diğer\" seçildiğinde evrak adını yazın.");
        }
        if (!draft.file) return setError("Yüklenecek dosyayı seçin.");
        const fileError = checkDocumentFile(draft.file);
        if (fileError) return setError(fileError);

        setBusy(true);
        setError(null);
        try {
            const row = await uploadDocument(userId, {
                file: draft.file,
                type: draft.type,
                title: draft.title.trim() || null,
                validUntil: draft.validUntil || null,
            });
            setItems((list) => [row, ...list]);
            closeForm();
        } catch (err) {
            setError(errMsg(err, "Evrak yüklenemedi."));
        } finally {
            setBusy(false);
        }
    }

    async function remove(id: number) {
        setBusy(true);
        try {
            await deleteDocument(userId, id);
            setItems((list) => list.filter((d) => d.id !== id));
            setConfirmId(null);
        } catch (err) {
            setRowError({ id, message: errMsg(err, "Evrak silinemedi.") });
        } finally {
            setBusy(false);
        }
    }

    async function openDocument(doc: PersonnelDocument) {
        const preview = canPreviewDocument(doc.mimeType);
        // Sekme tıklama anında açılır; beklemeden sonra açılırsa tarayıcı engeller.
        const tab = preview ? window.open("", "_blank") : null;

        setOpeningId(doc.id);
        setRowError(null);
        try {
            const blob = await fetchDocumentBlob(userId, doc.id);
            const url = URL.createObjectURL(blob);

            if (tab) {
                tab.location.href = url;
            } else {
                const link = document.createElement("a");
                link.href = url;
                link.download = doc.fileName;
                document.body.appendChild(link);
                link.click();
                link.remove();
            }
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (err) {
            tab?.close();
            setRowError({ id: doc.id, message: errMsg(err, "Evrak açılamadı.") });
        } finally {
            setOpeningId(null);
        }
    }

    return (
        <Section
            id="pc-documents"
            title="Evraklar"
            description="PDF, Word veya görsel, en fazla 10 MB. Açma, yükleme ve silme kayda geçer."
            canEdit={draft === null}
            addLabel="Evrak yükle"
            addIcon={FileUp}
            onAdd={openForm}
        >
            <div className="flex flex-col divide-y divide-secondary">
                {draft && (
                    <DocumentForm
                        draft={draft}
                        setDraft={setDraft}
                        error={error}
                        busy={busy}
                        onCancel={closeForm}
                        onSave={() => void save()}
                    />
                )}

                {items.length === 0 && !draft && (
                    <p className="py-2 text-sm text-muted-foreground">Henüz evrak yüklenmedi.</p>
                )}

                {items.map((doc) => {
                    const isImage = doc.mimeType.startsWith("image/");
                    const DocIcon = isImage ? ImageIcon : FileText;
                    const preview = canPreviewDocument(doc.mimeType);

                    return (
                        <div
                            key={doc.id}
                            className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0"
                        >
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                                <DocIcon className="size-4" aria-hidden />
                            </span>

                            <div className="flex min-w-[200px] flex-1 flex-col">
                                <span className="text-sm font-medium">
                                    {doc.type === "OTHER" && doc.title
                                        ? doc.title
                                        : DOCUMENT_TYPE_LABELS[doc.type]}
                                    {doc.type !== "OTHER" && doc.title && (
                                        <span className="font-normal text-muted-foreground"> · {doc.title}</span>
                                    )}
                                </span>
                                <span className="truncate text-xs text-subtle" title={doc.fileName}>
                                    {doc.fileName} · {formatFileSize(doc.size)} · {doc.uploadedBy.fullName},{" "}
                                    {formatDate(doc.createdAt.slice(0, 10))}
                                </span>
                                {rowError?.id === doc.id && (
                                    <span className="text-xs text-red-600 dark:text-red-400">{rowError.message}</span>
                                )}
                            </div>

                            {doc.validUntil && (
                                <StatusChip tone={validityTone(doc.validUntil)}>
                                    {doc.validUntil < todayIso() ? "Süresi doldu" : "Geçerli"}:{" "}
                                    {formatDate(doc.validUntil)}
                                </StatusChip>
                            )}

                            {confirmId === doc.id ? (
                                <div className="flex items-center gap-1.5">
                                    <span className="text-xs text-muted-foreground">Evrak silinsin mi?</span>
                                    <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => setConfirmId(null)} disabled={busy}>
                                        Vazgeç
                                    </Button>
                                    <Button
                                        type="button"
                                        size="sm"
                                        className="h-7 bg-red-600 text-white hover:bg-red-700"
                                        onClick={() => void remove(doc.id)}
                                        disabled={busy}
                                    >
                                        Sil
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex items-center gap-0.5">
                                    <MiniButton
                                        label={preview ? "Görüntüle" : "İndir"}
                                        onClick={() => void openDocument(doc)}
                                    >
                                        {openingId === doc.id ? (
                                            <Loader2 className="size-3.5 animate-spin" aria-hidden />
                                        ) : preview ? (
                                            <Eye className="size-3.5" aria-hidden />
                                        ) : (
                                            <Download className="size-3.5" aria-hidden />
                                        )}
                                    </MiniButton>
                                    <MiniButton
                                        label="Sil"
                                        danger
                                        onClick={() => {
                                            setConfirmId(doc.id);
                                            setRowError(null);
                                        }}
                                    >
                                        <Trash2 className="size-3.5" aria-hidden />
                                    </MiniButton>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </Section>
    );
}

function DocumentForm({
    draft,
    setDraft,
    error,
    busy,
    onCancel,
    onSave,
}: {
    draft: DocumentDraft;
    setDraft: React.Dispatch<React.SetStateAction<DocumentDraft | null>>;
    error: string | null;
    busy: boolean;
    onCancel: () => void;
    onSave: () => void;
}) {
    const fileInput = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const up = <K extends keyof DocumentDraft>(k: K, v: DocumentDraft[K]) =>
        setDraft((d) => (d ? { ...d, [k]: v } : d));

    const fileError = draft.file ? checkDocumentFile(draft.file) : null;
    const isOther = draft.type === "OTHER";

    return (
        <div
            className={cn(
                "my-1 flex flex-col gap-2.5 rounded-lg bg-secondary/40 p-2.5 outline-2 outline-offset-[-2px] outline-transparent",
                dragging && "outline-dashed outline-ring",
            )}
            onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files[0];
                if (file) up("file", file);
            }}
        >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <InputField label="Evrak türü">
                    {({ id }) => (
                        <SelectInput
                            id={id}
                            value={draft.type}
                            onChange={(v) => up("type", v as PersonnelDocumentType | "")}
                            options={options(DOCUMENT_TYPE_LABELS)}
                        />
                    )}
                </InputField>
                <InputField label={isOther ? "Evrak adı" : "Açıklama (isteğe bağlı)"}>
                    {({ id }) => (
                        <TextInput
                            id={id}
                            maxLength={120}
                            placeholder={isOther ? "Örn. Askerlik durum belgesi" : ""}
                            value={draft.title}
                            onChange={(v) => up("title", v)}
                        />
                    )}
                </InputField>
                <InputField label="Geçerlilik tarihi (varsa)">
                    {({ id }) => (
                        <DateField id={id} value={draft.validUntil} onChange={(v) => up("validUntil", v)} />
                    )}
                </InputField>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <input
                    ref={fileInput}
                    type="file"
                    accept={DOCUMENT_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) up("file", file);
                        e.target.value = "";
                    }}
                />
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5"
                    onClick={() => fileInput.current?.click()}
                    disabled={busy}
                >
                    <Paperclip className="size-3.5" aria-hidden />
                    {draft.file ? "Başka dosya seç" : "Dosya seç"}
                </Button>
                {draft.file ? (
                    <span className={cn("min-w-0 truncate text-xs", fileError ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>
                        {draft.file.name} · {formatFileSize(draft.file.size)}
                        {fileError && ` · ${fileError}`}
                    </span>
                ) : (
                    <span className="text-xs text-subtle">ya da dosyayı buraya sürükleyin</span>
                )}
            </div>

            <FormFooter error={error} busy={busy} onCancel={onCancel} onSave={onSave} />
        </div>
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

/* ---------------------------- Erişim kaydı ------------------------- */

/** Evrak kayıtlarında "görüntüledi / güncelledi" yerine */
const DOCUMENT_ACTION_LABELS: Record<SensitiveLog["action"], string> = {
    VIEW: "açtı",
    UPDATE: "yükledi",
    CLEAR: "sildi",
};

export function LogsSection({
    userId,
    defaultOpen = false,
}: {
    userId: number;
    defaultOpen?: boolean;
}) {
    const [open, setOpen] = useState(defaultOpen);
    const [logs, setLogs] = useState<SensitiveLog[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    async function load() {
        setError(null);
        try {
            setLogs(await fetchSensitiveLogs(userId));
        } catch (err) {
            setError(errMsg(err, "Kayıtlar yüklenemedi."));
        }
    }

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (defaultOpen) void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <section id="pc-logs" className="scroll-mt-4 rounded-xl border border-border bg-card">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                    const next = !open;
                    setOpen(next);
                    if (next) void load(); // her açılışta güncel liste
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
            >
                <span className="flex items-center gap-2">
                    <History className="size-4 text-subtle" aria-hidden />
                    <span className="flex flex-col">
                        <span className="text-sm font-semibold">Hassas bilgi erişim kaydı</span>
                        <span className="text-xs text-muted-foreground">
                            TC, IBAN, eş/çocuk TC, Gmail/Outlook şifreleri ve evraklar: kim, ne zaman görüntüledi veya değiştirdi
                        </span>
                    </span>
                </span>
                <span className="text-xs text-muted-foreground">{open ? "Gizle" : "Göster"}</span>
            </button>

            {open && (
                <div className="border-t border-secondary px-4 py-3">
                    {error ? (
                        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
                    ) : logs === null ? (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Loader2 className="size-4 animate-spin" aria-hidden /> Yükleniyor...
                        </p>
                    ) : logs.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Henüz kayıt yok.</p>
                    ) : (
                        <ol className="flex max-h-72 flex-col gap-1.5 overflow-y-auto text-[13px]">
                            {logs.map((l) => (
                                <li key={l.id} className="flex flex-wrap items-baseline gap-x-2">
                                    <span className="w-[120px] shrink-0 tabular-nums text-subtle">
                                        {formatDateTime(l.createdAt)}
                                    </span>
                                    <span>
                                        <span className="font-medium">{l.actor.fullName}</span>{" "}
                                        <span className="text-muted-foreground">
                                            {l.field === "DOCUMENT"
                                                ? "bir evrakı"
                                                : `${SENSITIVE_FIELD_LABELS[l.field]} bilgisini`}
                                        </span>{" "}
                                        <span
                                            className={cn(
                                                l.action === "VIEW" && "text-foreground",
                                                l.action === "UPDATE" && "text-amber-700 dark:text-amber-400",
                                                l.action === "CLEAR" && "text-red-600 dark:text-red-400",
                                            )}
                                        >
                                            {l.field === "DOCUMENT"
                                                ? DOCUMENT_ACTION_LABELS[l.action]
                                                : SENSITIVE_ACTION_LABELS[l.action]}
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </ol>
                    )}
                </div>
            )}
        </section>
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

/* ------------------------------------------------------------------ */
/* Tarih alanı                                                         */
/*  - Değer "yyyy-aa-gg" ya da "" (eski type="date" ile aynı)          */
/*  - Elle yazılabilir: 15061990 -> 15.06.1990                         */
/*  - Takvimde ay/yıl açılır listeden seçilir                          */
/* ------------------------------------------------------------------ */

const MONTHS = [
    "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
    "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

type Ymd = { y: number; m: number; d: number }; // m: 0-11

const pad2 = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
const ymdToIso = (v: Ymd) => `${v.y}-${pad2(v.m + 1)}-${pad2(v.d)}`;
const ymdToText = (v: Ymd) => `${pad2(v.d)}.${pad2(v.m + 1)}.${v.y}`;
const cmpYmd = (a: Ymd, b: Ymd) => a.y - b.y || a.m - b.m || a.d - b.d;

function makeYmd(y: number, m: number, d: number): Ymd | null {
    if (y < 1900 || y > 2100 || m < 0 || m > 11 || d < 1 || d > daysIn(y, m)) return null;
    return { y, m, d };
}

function isoToYmd(s?: string | null): Ymd | null {
    const r = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
    return r ? makeYmd(+r[1]!, +r[2]! - 1, +r[3]!) : null;
}

function textToYmd(s: string): Ymd | null {
    const r = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s.trim());
    return r ? makeYmd(+r[3]!, +r[2]! - 1, +r[1]!) : null;
}

function todayYmd(): Ymd {
    const t = new Date();
    return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() };
}

/** Yerel saate göre bugün (toISOString UTC verdiği için gece yarısı kayar) */
function todayIso() {
    return ymdToIso(todayYmd());
}

function addDays(v: Ymd, days: number): Ymd {
    const t = new Date(v.y, v.m, v.d + days);
    return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() };
}

function addMonths(v: Ymd, months: number): Ymd {
    const t = new Date(v.y, v.m + months, 1);
    const y = t.getFullYear();
    const m = t.getMonth();
    return { y, m, d: Math.min(v.d, daysIn(y, m)) };
}

/** Yazarken rakamları gg.aa.yyyy kalıbına sokar */
function maskDate(raw: string): string {
    const n = raw.replace(/\D/g, "").slice(0, 8);
    if (n.length <= 2) return n;
    if (n.length <= 4) return `${n.slice(0, 2)}.${n.slice(2)}`;
    return `${n.slice(0, 2)}.${n.slice(2, 4)}.${n.slice(4)}`;
}

function DateField({
    id,
    value,
    onChange,
    min,
    max,
    disabled,
    invalid,
}: {
    id?: string;
    value: string;
    onChange: (value: string) => void;
    min?: string;
    max?: string;
    disabled?: boolean;
    invalid?: boolean;
}) {
    const selected = isoToYmd(value);
    const minD = isoToYmd(min);
    const maxD = isoToYmd(max);

    const [text, setText] = useState(selected ? ymdToText(selected) : "");
    const [typoError, setTypoError] = useState(false);
    const [open, setOpen] = useState(false);

    const rootRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const popupId = useId();

    // Dışarıdan değer değişince kutudaki yazıyı güncelle
    useEffect(() => {
        const typed = textToYmd(text);
        if (typed && value && ymdToIso(typed) === value) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setText(selected ? ymdToText(selected) : "");
        setTypoError(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    // Dışarı tıklayınca kapan
    useEffect(() => {
        if (!open) return;
        function onDown(e: MouseEvent) {
            if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
        }
        document.addEventListener("mousedown", onDown);
        return () => document.removeEventListener("mousedown", onDown);
    }, [open]);

    const outOfRange = (v: Ymd) =>
        (minD !== null && cmpYmd(v, minD) < 0) || (maxD !== null && cmpYmd(v, maxD) > 0);

    function commit(v: Ymd | null) {
        onChange(v ? ymdToIso(v) : "");
        setText(v ? ymdToText(v) : "");
        setTypoError(false);
    }

    function onType(raw: string) {
        const next = maskDate(raw);
        setText(next);
        if (next === "") {
            setTypoError(false);
            onChange("");
            return;
        }
        if (next.length === 10) {
            const parsed = textToYmd(next);
            if (parsed && !outOfRange(parsed)) {
                setTypoError(false);
                onChange(ymdToIso(parsed));
            } else {
                setTypoError(true);
            }
        } else {
            setTypoError(false);
        }
    }

    function onBlur() {
        if (text === "") return;
        const parsed = textToYmd(text);
        if (!parsed || outOfRange(parsed)) {
            // Yarım ya da geçersizse son geçerli değere dön
            setText(selected ? ymdToText(selected) : "");
            setTypoError(false);
        }
    }

    const showError = invalid || typoError;

    return (
        <div ref={rootRef} className="relative">
            <div
                className={cn(
                    "flex h-8 w-full items-center rounded-md border bg-background text-sm transition-colors focus-within:ring-2 focus-within:ring-ring",
                    showError ? "border-red-500 dark:border-red-400" : "border-border",
                    disabled && "cursor-not-allowed opacity-60",
                )}
            >
                <input
                    ref={inputRef}
                    id={id}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="gg.aa.yyyy"
                    value={text}
                    disabled={disabled}
                    aria-invalid={showError || undefined}
                    onChange={(e) => onType(e.target.value)}
                    onBlur={onBlur}
                    onKeyDown={(e) => {
                        if (e.key === "ArrowDown" && e.altKey) {
                            e.preventDefault();
                            setOpen(true);
                        }
                    }}
                    className="h-full min-w-0 flex-1 bg-transparent pl-3 tabular-nums tracking-wide outline-none placeholder:text-subtle disabled:cursor-not-allowed"
                />

                {selected && !disabled && (
                    <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => {
                            commit(null);
                            inputRef.current?.focus();
                        }}
                        aria-label="Tarihi temizle"
                        className="rounded p-1 text-subtle transition-colors hover:text-foreground"
                    >
                        <X className="size-3.5" aria-hidden />
                    </button>
                )}

                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => setOpen((o) => !o)}
                    aria-label="Takvimi aç"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    aria-controls={open ? popupId : undefined}
                    className={cn(
                        "mr-1 flex size-7 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        open
                            ? "bg-secondary text-foreground"
                            : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                    )}
                >
                    <CalendarDays className="size-4" aria-hidden />
                </button>
            </div>

            {typoError && (
                <p className="mt-1 text-[12px] text-red-600 dark:text-red-400">
                    {minD || maxD ? "Geçersiz ya da izin verilen aralığın dışında" : "Geçersiz tarih"}
                </p>
            )}

            {open && (
                <CalendarPopup
                    id={popupId}
                    selected={selected}
                    min={minD}
                    max={maxD}
                    onSelect={(v) => {
                        commit(v);
                        setOpen(false);
                        inputRef.current?.focus();
                    }}
                    onClose={() => {
                        setOpen(false);
                        inputRef.current?.focus();
                    }}
                />
            )}
        </div>
    );
}

function CalendarPopup({
    id,
    selected,
    min,
    max,
    onSelect,
    onClose,
}: {
    id: string;
    selected: Ymd | null;
    min: Ymd | null;
    max: Ymd | null;
    onSelect: (v: Ymd | null) => void;
    onClose: () => void;
}) {
    const now = todayYmd();

    const clamp = (v: Ymd) =>
        min && cmpYmd(v, min) < 0 ? min : max && cmpYmd(v, max) > 0 ? max : v;

    const [focus, setFocus] = useState<Ymd>(() => clamp(selected ?? now));
    // Başlığa tıklayınca: gün → yıl → ay
    const [view, setView] = useState<"days" | "months" | "years">("days");
    const [yearPage, setYearPage] = useState(() => Math.floor(focus.y / 12) * 12);
    const gridRef = useRef<HTMLDivElement>(null);

    const isOff = (v: Ymd) =>
        (min !== null && cmpYmd(v, min) < 0) || (max !== null && cmpYmd(v, max) > 0);
    const yearOff = (y: number) => (min !== null && y < min.y) || (max !== null && y > max.y);
    const monthOff = (y: number, m: number) =>
        (min !== null && (y < min.y || (y === min.y && m < min.m))) ||
        (max !== null && (y > max.y || (y === max.y && m > max.m)));

    // Odaktaki günü klavye odağına al
    useEffect(() => {
        if (view !== "days") return;
        gridRef.current
            ?.querySelector<HTMLButtonElement>(`[data-date="${ymdToIso(focus)}"]`)
            ?.focus({ preventScroll: true });
    }, [focus, view]);

    // 6 haftalık ızgara, Pazartesi başlangıçlı
    const offset = (new Date(focus.y, focus.m, 1).getDay() + 6) % 7;
    const start = addDays({ y: focus.y, m: focus.m, d: 1 }, -offset);
    const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));

    const weekday = (v: Ymd) => (new Date(v.y, v.m, v.d).getDay() + 6) % 7;

    function onGridKey(e: ReactKeyboardEvent<HTMLDivElement>) {
        let next: Ymd | null = null;
        switch (e.key) {
            case "ArrowLeft": next = addDays(focus, -1); break;
            case "ArrowRight": next = addDays(focus, 1); break;
            case "ArrowUp": next = addDays(focus, -7); break;
            case "ArrowDown": next = addDays(focus, 7); break;
            case "PageUp": next = addMonths(focus, e.shiftKey ? -12 : -1); break;
            case "PageDown": next = addMonths(focus, e.shiftKey ? 12 : 1); break;
            case "Home": next = addDays(focus, -weekday(focus)); break;
            case "End": next = addDays(focus, 6 - weekday(focus)); break;
            case "Enter":
            case " ":
                e.preventDefault();
                if (!isOff(focus)) onSelect(focus);
                return;
        }
        if (next) {
            e.preventDefault();
            setFocus(clamp(next));
        }
    }

    function goTo(y: number, m: number) {
        setFocus(clamp({ y, m, d: Math.min(focus.d, daysIn(y, m)) }));
    }

    // Oklar: görünüme göre ay / yıl / 12 yıl ilerler
    function step(dir: -1 | 1) {
        if (view === "days") setFocus(clamp(addMonths(focus, dir)));
        else if (view === "months") goTo(focus.y + dir, focus.m);
        else setYearPage((p) => p + dir * 12);
    }

    function canStep(dir: -1 | 1) {
        if (view === "years") return !yearOff(dir < 0 ? yearPage - 1 : yearPage + 12);
        if (view === "months") return !yearOff(focus.y + dir);
        const t = addMonths({ ...focus, d: 1 }, dir);
        return !monthOff(t.y, t.m);
    }

    const captionBtn =
        "rounded px-[6px] py-[2px] text-[13px] font-semibold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

    const navClass =
        "flex h-[24px] w-[24px] items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-30";
    const pickClass = (active: boolean, off: boolean, current: boolean) =>
        cn(
            "flex h-[30px] items-center justify-center rounded text-[12px] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active
                ? "bg-foreground font-medium text-background"
                : current
                    ? "font-semibold ring-1 ring-inset ring-border hover:bg-secondary"
                    : "hover:bg-secondary",
            off && "pointer-events-none opacity-30",
        );

    return (
        <div
            id={id}
            role="dialog"
            aria-label="Tarih seç"
            onKeyDown={(e) => {
                if (e.key === "Escape") {
                    e.stopPropagation();
                    if (view !== "days") setView("days");
                    else onClose();
                }
            }}
            className="absolute left-0 top-full z-50 mt-1 w-[226px] rounded-md border border-border bg-popover p-[8px] text-popover-foreground shadow-md"
        >
            {/* Başlık: Ekim 2026  ‹ › */}
            <div className="mb-[4px] flex items-center justify-between">
                <div className="flex items-center">
                    <button
                        type="button"
                        onClick={() => setView(view === "months" ? "days" : "months")}
                        aria-label="Ay seç"
                        aria-pressed={view === "months"}
                        className={cn(captionBtn, view === "months" && "bg-secondary")}
                    >
                        {MONTHS[focus.m]}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            if (view === "years") {
                                setView("days");
                            } else {
                                setYearPage(Math.floor(focus.y / 12) * 12);
                                setView("years");
                            }
                        }}
                        aria-label="Yıl seç"
                        aria-pressed={view === "years"}
                        className={cn(captionBtn, "tabular-nums", view === "years" && "bg-secondary")}
                    >
                        {view === "years" ? `${yearPage} – ${yearPage + 11}` : focus.y}
                    </button>
                </div>
                <div className="flex items-center">
                    <button type="button" onClick={() => step(-1)} disabled={!canStep(-1)} aria-label="Önceki" className={navClass}>
                        <ChevronLeft className="h-[14px] w-[14px]" aria-hidden />
                    </button>
                    <button type="button" onClick={() => step(1)} disabled={!canStep(1)} aria-label="Sonraki" className={navClass}>
                        <ChevronRight className="h-[14px] w-[14px]" aria-hidden />
                    </button>
                </div>
            </div>

            {view === "years" && (
                <div className="grid grid-cols-3 gap-[2px]">
                    {Array.from({ length: 12 }, (_, i) => yearPage + i).map((y) => (
                        <button
                            key={y}
                            type="button"
                            disabled={yearOff(y)}
                            onClick={() => {
                                const next = clamp({ y, m: focus.m, d: Math.min(focus.d, daysIn(y, focus.m)) });
                                if (selected) {
                                    // Yalnızca yılı değiştirmek isteyen kullanıcıya yeniden ay ve gün seçtirme.
                                    onSelect(next);
                                } else {
                                    // Henüz tarih yoksa gün seçimi için takvimi açık tut.
                                    setFocus(next);
                                    setView("days");
                                }
                            }}
                            className={pickClass(y === focus.y, yearOff(y), y === now.y)}
                        >
                            {y}
                        </button>
                    ))}
                </div>
            )}

            {view === "months" && (
                <div className="grid grid-cols-3 gap-[2px]">
                    {MONTHS.map((name, m) => (
                        <button
                            key={name}
                            type="button"
                            disabled={monthOff(focus.y, m)}
                            onClick={() => {
                                goTo(focus.y, m);
                                setView("days");
                            }}
                            className={pickClass(
                                m === focus.m,
                                monthOff(focus.y, m),
                                m === now.m && focus.y === now.y,
                            )}
                        >
                            {name.slice(0, 3)}
                        </button>
                    ))}
                </div>
            )}

            {view === "days" && (
                <>
                    <div className="grid grid-cols-[repeat(7,30px)]">
                        {WEEKDAYS.map((w) => (
                            <span key={w} className="py-[2px] text-center text-[10px] font-medium text-subtle">
                                {w.slice(0, 2)}
                            </span>
                        ))}
                    </div>
                    <div
                        ref={gridRef}
                        role="grid"
                        aria-label={`${MONTHS[focus.m]} ${focus.y}`}
                        onKeyDown={onGridKey}
                        className="grid grid-cols-[repeat(7,30px)]"
                    >
                        {cells.map((c) => {
                            const iso = ymdToIso(c);
                            if (c.m !== focus.m) return <span key={iso} aria-hidden className="h-[26px]" />;
                            const isSelected = selected !== null && cmpYmd(c, selected) === 0;
                            const isToday = cmpYmd(c, now) === 0;
                            const off = isOff(c);
                            return (
                                <button
                                    key={iso}
                                    type="button"
                                    role="gridcell"
                                    data-date={iso}
                                    tabIndex={cmpYmd(c, focus) === 0 ? 0 : -1}
                                    disabled={off}
                                    aria-selected={isSelected}
                                    aria-current={isToday ? "date" : undefined}
                                    aria-label={`${c.d} ${MONTHS[c.m]} ${c.y}`}
                                    onClick={() => onSelect(c)}
                                    className={cn(
                                        "flex h-[26px] w-[30px] items-center justify-center rounded text-[12px] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        isSelected
                                            ? "bg-foreground font-medium text-background"
                                            : isToday
                                                ? "font-semibold ring-1 ring-inset ring-border hover:bg-secondary"
                                                : "hover:bg-secondary",
                                        off && "pointer-events-none opacity-30",
                                    )}
                                >
                                    {c.d}
                                </button>
                            );
                        })}
                    </div>
                </>
            )}

            {/* Alt */}
            <div className="mt-[4px] flex items-center justify-between border-t border-border pt-[4px]">
                <button
                    type="button"
                    onClick={() => onSelect(null)}
                    className="rounded px-[6px] py-[2px] text-[12px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                    Temizle
                </button>
                <button
                    type="button"
                    disabled={isOff(now)}
                    onClick={() => onSelect(now)}
                    className="rounded px-[6px] py-[2px] text-[12px] font-medium hover:bg-secondary disabled:pointer-events-none disabled:opacity-30"
                >
                    Bugün
                </button>
            </div>
        </div>
    );
}