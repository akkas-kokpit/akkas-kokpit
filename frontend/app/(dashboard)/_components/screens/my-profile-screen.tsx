"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Briefcase,
    Building2,
    Cake,
    Camera,
    Check,
    CircleAlert,
    CircleCheck,
    Droplet,
    Eye,
    EyeOff,
    Heart,
    HeartHandshake,
    KeyRound,
    Loader2,
    Lock,
    Mail,
    Pencil,
    Phone,
    ShieldCheck,
    PhoneCall,
    Plus,
    Smartphone,
    Tag,
    Trash2,
    User,
    UserRound,
    Users,
    X,
    type LucideIcon,
} from "lucide-react";

import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { PersonAvatar } from "@/components/person-avatar";
import { useProfilePhotoEditor } from "@/components/profile-photo-editor";
import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import { changePassword } from "@/lib/auth";
import {
    addEmergencyContact,
    ageOf,
    BLOOD_TYPE_LABELS,
    fetchMyProfile,
    formatDate,
    formatPhone,
    GENDER_LABELS,
    MARITAL_LABELS,
    removeEmergencyContact,
    tenureOf,
    updateEmergencyContact,
    updateMyProfile,
    WORK_TYPE_TEXT,
    type BloodType,
    type EmergencyContact,
    type MyProfile,
    type MyProfileInput,
} from "@/lib/my-profile";
import { cn } from "@/lib/utils";

import { DateField, todayIso } from "./people/person-card/date-field";

/* ------------------------------------------------------------------ */
/* Yardımcılar                                                          */
/* ------------------------------------------------------------------ */

type Toast = { id: number; kind: "success" | "error"; text: string };

const RELATIONSHIP_SUGGESTIONS = ["Anne", "Baba", "Eş", "Kardeş", "Çocuk", "Akraba", "Arkadaş"];

/** Yazarken "05xx xxx xx xx" biçimine sokar */
function maskPhone(value: string): string {
    const d = value.replace(/\D/g, "").slice(0, 11);
    return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean).join(" ");
}

function errorMessage(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
}

const inputClass =
    "h-10 w-full rounded-lg border border-input bg-popover px-3 text-sm outline-none transition-colors placeholder:text-subtle focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60 aria-[invalid=true]:border-red-500";

/* ------------------------------------------------------------------ */
/* Sayfa                                                                */
/* ------------------------------------------------------------------ */

/** Profilim: kişinin kendi bilgileri, fotoğrafı ve acil durum kişileri */
export function MyProfileScreen() {
    const liveUser = useLiveSessionUser();
    const photo = useProfilePhotoEditor();
    const [profile, setProfile] = useState<MyProfile | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [toasts, setToasts] = useState<Toast[]>([]);
    /** Hangi bölüm düzenleniyor */
    const [editing, setEditing] = useState<"personal" | "contact" | null>(null);
    /** Acil durum: yeni kişi formu açık mı */
    const [addingContact, setAddingContact] = useState(false);
    /** Güvenlik: şifre değiştirme formu açık mı */
    const [changingPassword, setChangingPassword] = useState(false);

    function openPasswordForm() {
        setChangingPassword(true);
        document.getElementById("guvenlik")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    const load = useCallback(async () => {
        try {
            setProfile(await fetchMyProfile());
            setLoadError(null);
        } catch (error) {
            setLoadError(errorMessage(error, "Profil bilgileri yüklenemedi."));
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    const notify = useCallback((kind: Toast["kind"], text: string) => {
        const id = Date.now() + Math.random();
        setToasts((list) => [...list, { id, kind, text }]);
        window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4000);
    }, []);

    // Fotoğraf değişince (üst menüden ya da buradan) sayfa yenilenmeden güncel görünsün
    const photoUrl =
        liveUser.photoUrl !== undefined ? liveUser.photoUrl : (profile?.photoUrl ?? null);

    /** Profil doluluğu: kişinin kendisinin tamamlayabileceği bilgiler */
    const checklist = useMemo(() => {
        if (!profile) return [];
        return [
            { key: "photo", label: "Profil fotoğrafı", done: !!photoUrl, action: photo.pickFile },
            { key: "birthDate", label: "Doğum tarihi", done: !!profile.birthDate, action: () => setEditing("personal") },
            { key: "maritalStatus", label: "Medeni durum", done: !!profile.maritalStatus, action: () => setEditing("personal") },
            { key: "bloodType", label: "Kan grubu", done: !!profile.bloodType, action: () => setEditing("personal") },
            { key: "personalEmail", label: "Şahsi e-posta", done: !!profile.personalEmail, action: () => setEditing("contact") },
            { key: "personalPhone", label: "Şahsi cep", done: !!profile.personalPhone, action: () => setEditing("contact") },
            {
                key: "emergency",
                label: "Acil durum kişisi",
                done: profile.emergencyContacts.length > 0,
                action: () => {
                    setAddingContact(true);
                    document.getElementById("acil-durum")?.scrollIntoView({ behavior: "smooth", block: "start" });
                },
            },
        ];
    }, [profile, photoUrl, photo.pickFile]);

    if (!profile) {
        if (loadError) {
            return (
                <div className="flex flex-col items-start gap-3 rounded-2xl border border-warning-border bg-warning-muted p-5 text-warning">
                    <p className="flex items-start gap-2.5">
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        {loadError}
                    </p>
                    <Button variant="outline" onClick={() => void load()}>
                        Tekrar dene
                    </Button>
                </div>
            );
        }
        return <ProfileSkeleton />;
    }

    const fullName = `${profile.firstName} ${profile.lastName}`;
    const tenure = tenureOf(profile.startDate);
    const doneCount = checklist.filter((item) => item.done).length;
    const percent = Math.round((doneCount / checklist.length) * 100);

    return (
        <div className="flex w-full flex-col gap-5">
            {/* ============================ Kapak ============================ */}
            <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                <div className="relative h-36 overflow-hidden border-b border-[#2BA3B8]/15 sm:h-44">
                    {/* Açık turkuaz zemin: logonun renkleriyle uyumlu */}
                    <div className="absolute inset-0 bg-[linear-gradient(115deg,#F7FCFD_0%,#EAF7FA_45%,#D6F0F5_100%)]" />
                    <div className="absolute inset-0 opacity-[0.35] [background-image:radial-gradient(#2BA3B8_0.8px,transparent_0.8px)] [background-size:16px_16px] [mask-image:linear-gradient(90deg,transparent_0%,black_60%)]" />
                    <div className="absolute -top-24 -right-10 size-72 rounded-full bg-[#5DD3E8]/25 blur-3xl" />
                    <div className="absolute -bottom-24 left-1/4 size-56 rounded-full bg-[#2BA3B8]/10 blur-3xl" />
                    {/* Sol tarafta büyük, silik A işareti */}
                    <img
                        src="/brand/akkas-a-mark.png"
                        alt=""
                        aria-hidden
                        className="pointer-events-none absolute -top-6 -left-6 h-[150%] w-auto opacity-[0.07] select-none"
                    />
                    {/* Akkaş Group logosu */}
                    <img
                        src="/brand/akkas-group-logo.png"
                        alt="Akkaş Group"
                        className="absolute top-1/2 right-5 h-14 w-auto -translate-y-1/2 select-none drop-shadow-[0_2px_6px_rgba(11,60,73,0.08)] sm:right-10 sm:h-24"
                        draggable={false}
                    />
                    <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#2BA3B8]/40 to-transparent" />
                </div>

                <div className="flex flex-col gap-4 px-5 pb-5 sm:flex-row sm:items-end sm:gap-6 sm:px-7">
                    {/* Büyük fotoğraf: tıklayınca büyür; kamera ile değiştirilir */}
                    <div className="relative -mt-14 w-fit shrink-0 sm:-mt-16">
                        {/* Sadece fotoğraf: çerçeve/renk yok, hafif gölge */}
                        <div className="flex overflow-hidden rounded-full shadow-[0_8px_24px_-8px_rgba(11,60,73,0.45)] [&_img]:bg-transparent">
                            <PersonAvatar
                                person={{ ...profile, photoUrl }}
                                className="size-28 text-3xl sm:size-32 sm:text-4xl"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={photo.openViewer}
                            aria-label="Profil fotoğrafını düzenle"
                            title="Profil fotoğrafını düzenle"
                            className="absolute right-1 bottom-1 flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-[3px] ring-card transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-ring"
                        >
                            <Camera className="size-4" aria-hidden />
                        </button>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col gap-2 sm:pb-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-[28px]">
                                {fullName}
                            </h1>
                            {profile.role !== "USER" && (
                                <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                    {profile.role === "ADMIN" ? "Admin" : "Araç yöneticisi"}
                                </span>
                            )}
                        </div>
                        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                            {profile.jobTitle && (
                                <span className="inline-flex items-center gap-1.5">
                                    <Briefcase className="size-4 text-subtle" aria-hidden />
                                    {profile.jobTitle}
                                </span>
                            )}
                            {profile.company && (
                                <span className="inline-flex items-center gap-1.5">
                                    <Building2 className="size-4 text-subtle" aria-hidden />
                                    {profile.company}
                                </span>
                            )}
                            {!profile.jobTitle && !profile.company && (
                                <span className="text-subtle">Unvan ve firma bilgisi İK tarafından girilecek</span>
                            )}
                        </p>
                        {(profile.teams.length > 0 || profile.workType) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                {profile.teams.map((team) => (
                                    <span
                                        key={team}
                                        className="inline-flex items-center gap-1 rounded-full bg-accent/60 px-2.5 py-0.5 text-xs font-medium text-primary"
                                    >
                                        <Users className="size-3" aria-hidden />
                                        {team}
                                    </span>
                                ))}
                                {profile.workType && (
                                    <span className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground">
                                        {WORK_TYPE_TEXT[profile.workType]}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2 sm:pb-1">
                        <Button type="button" variant="outline" className="h-9 gap-2" onClick={photo.openViewer}>
                            <Camera className="size-4" aria-hidden />
                            Fotoğraf
                        </Button>
                        <Button type="button" variant="outline" className="h-9 gap-2" onClick={openPasswordForm}>
                            <KeyRound className="size-4" aria-hidden />
                            Şifre değiştir
                        </Button>
                    </div>
                </div>

                {/* Kısa bilgiler */}
                <dl className="grid grid-cols-1 divide-y divide-border border-t border-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
                    <QuickFact icon={Mail} label="Kurumsal e-posta" value={profile.email} href={`mailto:${profile.email}`} />
                    <QuickFact
                        icon={Smartphone}
                        label="Şirket cep"
                        value={profile.phone ? formatPhone(profile.phone) : null}
                        href={profile.phone ? `tel:${profile.phone}` : undefined}
                    />
                    <QuickFact icon={Phone} label="Dahili" value={profile.extension} />
                    <QuickFact
                        icon={Briefcase}
                        label="Şirkette"
                        value={tenure}
                        hint={profile.startDate ? `${formatDate(profile.startDate)} tarihinden beri` : undefined}
                    />
                </dl>
            </section>

            {/* ============================ İçerik ============================ */}
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
                <div className="flex min-w-0 flex-col gap-5">
                    <PersonalSection
                        profile={profile}
                        editing={editing === "personal"}
                        onEdit={() => setEditing("personal")}
                        onCancel={() => setEditing(null)}
                        onSaved={(next) => {
                            setProfile(next);
                            setEditing(null);
                            notify("success", "Kişisel bilgilerin kaydedildi.");
                        }}
                    />
                    <ContactSection
                        profile={profile}
                        editing={editing === "contact"}
                        onEdit={() => setEditing("contact")}
                        onCancel={() => setEditing(null)}
                        onSaved={(next) => {
                            setProfile(next);
                            setEditing(null);
                            notify("success", "İletişim bilgilerin kaydedildi.");
                        }}
                    />
                    <EmergencySection
                        contacts={profile.emergencyContacts}
                        adding={addingContact}
                        onAddingChange={setAddingContact}
                        onChanged={(next, message) => {
                            setProfile(next);
                            notify("success", message);
                        }}
                        onError={(text) => notify("error", text)}
                    />
                    <SecuritySection
                        passwordChangedAt={profile.passwordChangedAt}
                        open={changingPassword}
                        onOpenChange={setChangingPassword}
                        onChanged={() => {
                            setChangingPassword(false);
                            setProfile((current) =>
                                current ? { ...current, passwordChangedAt: new Date().toISOString() } : current,
                            );
                            notify("success", "Kokpit şifren değiştirildi. Diğer cihazlardaki oturumların kapatıldı.");
                        }}
                    />
                </div>

                {/* Sağ sütun */}
                <aside className="flex flex-col gap-5 lg:sticky lg:top-4">
                    <CompletenessCard percent={percent} items={checklist} />
                    <div className="rounded-2xl border border-border bg-card p-4 text-[13px] leading-relaxed text-muted-foreground">
                        <p className="mb-1.5 flex items-center gap-2 font-semibold text-foreground">
                            <Lock className="size-4 text-subtle" aria-hidden />
                            Bazı bilgileri neden değiştiremiyorum?
                        </p>
                        Ad soyad, cinsiyet ve şirket iletişim bilgileri (kurumsal e-posta, şirket cep, dahili,
                        şirket Gmail) İK tarafından yönetilir. Bir yanlışlık varsa İK ile iletişime geç.
                    </div>
                </aside>
            </div>

            {photo.element}
            <Toaster toasts={toasts} onDismiss={(id) => setToasts((l) => l.filter((t) => t.id !== id))} />
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Kişisel bilgiler                                                     */
/* ------------------------------------------------------------------ */

function PersonalSection({
    profile,
    editing,
    onEdit,
    onCancel,
    onSaved,
}: {
    profile: MyProfile;
    editing: boolean;
    onEdit: () => void;
    onCancel: () => void;
    onSaved: (profile: MyProfile) => void;
}) {
    const age = ageOf(profile.birthDate);

    return (
        <SectionCard
            icon={UserRound}
            title="Kişisel bilgiler"
            description="Temel bilgilerin"
            action={!editing && <EditButton onClick={onEdit} />}
        >
            {editing ? (
                <PersonalForm profile={profile} onCancel={onCancel} onSaved={onSaved} />
            ) : (
                <FieldGrid>
                    <Field icon={User} label="Ad soyad" value={`${profile.firstName} ${profile.lastName}`} locked />
                    <Field icon={Users} label="Cinsiyet" value={profile.gender ? GENDER_LABELS[profile.gender] : null} locked />
                    <Field
                        icon={Cake}
                        label="Doğum tarihi"
                        value={profile.birthDate ? formatDate(profile.birthDate) : null}
                        hint={age !== null ? `${age} yaşında` : undefined}
                        onAdd={onEdit}
                    />
                    <Field icon={Tag} label="Kızlık soyadı" value={profile.maidenName} onAdd={onEdit} optional />
                    <Field
                        icon={Heart}
                        label="Medeni durum"
                        value={profile.maritalStatus ? MARITAL_LABELS[profile.maritalStatus] : null}
                        onAdd={onEdit}
                    />
                    <Field
                        icon={Droplet}
                        label="Kan grubu"
                        value={profile.bloodType ? BLOOD_TYPE_LABELS[profile.bloodType] : null}
                        onAdd={onEdit}
                        accent={profile.bloodType ? "blood" : undefined}
                    />
                </FieldGrid>
            )}
        </SectionCard>
    );
}

function PersonalForm({
    profile,
    onCancel,
    onSaved,
}: {
    profile: MyProfile;
    onCancel: () => void;
    onSaved: (profile: MyProfile) => void;
}) {
    const [maidenName, setMaidenName] = useState(profile.maidenName ?? "");
    const [birthDate, setBirthDate] = useState(profile.birthDate ?? "");
    const [maritalStatus, setMaritalStatus] = useState(profile.maritalStatus);
    const [bloodType, setBloodType] = useState<BloodType | null>(profile.bloodType);
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    async function save() {
        setSaving(true);
        setErrors({});
        setFormError(null);
        const input: MyProfileInput = {
            maidenName: maidenName.trim() || null,
            birthDate: birthDate || null,
            maritalStatus,
            bloodType,
        };
        try {
            onSaved(await updateMyProfile(input));
        } catch (error) {
            const fields = getFieldErrors(error);
            setErrors(fields);
            if (Object.keys(fields).length === 0) setFormError(errorMessage(error, "Kaydedilemedi."));
        } finally {
            setSaving(false);
        }
    }

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
            className="flex flex-col gap-5"
        >
            <div className="grid gap-4 sm:grid-cols-2">
                <LockedInput label="Ad soyad" value={`${profile.firstName} ${profile.lastName}`} />
                <LockedInput label="Cinsiyet" value={profile.gender ? GENDER_LABELS[profile.gender] : "—"} />

                <FormField label="Doğum tarihi" error={errors.birthDate} group>
                    {/* Kişi kartındaki takvimin aynısı */}
                    <DateField
                        invalid={!!errors.birthDate}
                        max={todayIso()}
                        value={birthDate}
                        onChange={setBirthDate}
                    />
                </FormField>
                <FormField label="Kızlık soyadı" hint="Evli kadın çalışanlar için" error={errors.maidenName}>
                    <input
                        value={maidenName}
                        maxLength={80}
                        disabled={saving}
                        aria-invalid={!!errors.maidenName}
                        onChange={(event) => setMaidenName(event.target.value)}
                        placeholder="İsteğe bağlı"
                        className={inputClass}
                    />
                </FormField>

                <FormField label="Medeni durum" error={errors.maritalStatus}>
                    <select
                        value={maritalStatus ?? ""}
                        disabled={saving}
                        onChange={(event) => setMaritalStatus((event.target.value || null) as typeof maritalStatus)}
                        className={inputClass}
                    >
                        <option value="">Belirtilmedi</option>
                        <option value="SINGLE">{MARITAL_LABELS.SINGLE}</option>
                        <option value="MARRIED">{MARITAL_LABELS.MARRIED}</option>
                    </select>
                </FormField>
                <FormField label="Kan grubu" error={errors.bloodType}>
                    <select
                        value={bloodType ?? ""}
                        disabled={saving}
                        onChange={(event) => setBloodType((event.target.value || null) as BloodType | null)}
                        className={inputClass}
                    >
                        <option value="">Belirtilmedi</option>
                        {(Object.keys(BLOOD_TYPE_LABELS) as BloodType[]).map((value) => (
                            <option key={value} value={value}>
                                {BLOOD_TYPE_LABELS[value]}
                            </option>
                        ))}
                    </select>
                </FormField>
            </div>

            {formError && <ErrorLine>{formError}</ErrorLine>}
            <FormActions saving={saving} onCancel={onCancel} />
        </form>
    );
}

/* ------------------------------------------------------------------ */
/* İletişim                                                             */
/* ------------------------------------------------------------------ */

function ContactSection({
    profile,
    editing,
    onEdit,
    onCancel,
    onSaved,
}: {
    profile: MyProfile;
    editing: boolean;
    onEdit: () => void;
    onCancel: () => void;
    onSaved: (profile: MyProfile) => void;
}) {
    return (
        <SectionCard
            icon={PhoneCall}
            title="İletişim"
            description="Şirket ve şahsi iletişim bilgilerin"
            action={!editing && <EditButton onClick={onEdit} label="Şahsi bilgileri düzenle" />}
        >
            <SubHeading locked>Şirket</SubHeading>
            <FieldGrid>
                <Field icon={Mail} label="Kurumsal e-posta (giriş)" value={profile.email} href={`mailto:${profile.email}`} locked />
                <Field
                    icon={Smartphone}
                    label="Şirket cep"
                    value={profile.phone ? formatPhone(profile.phone) : null}
                    href={profile.phone ? `tel:${profile.phone}` : undefined}
                    locked
                />
                <Field icon={Phone} label="Dahili" value={profile.extension} locked />
                <Field
                    icon={Mail}
                    label={profile.companyGmails.length > 1 ? "Şirket Gmail hesapları" : "Şirket Gmail"}
                    value={profile.companyGmails.length ? profile.companyGmails.join(", ") : null}
                    locked
                />
            </FieldGrid>

            <SubHeading>Şahsi</SubHeading>
            {editing ? (
                <ContactForm profile={profile} onCancel={onCancel} onSaved={onSaved} />
            ) : (
                <FieldGrid>
                    <Field
                        icon={Mail}
                        label="Şahsi e-posta"
                        value={profile.personalEmail}
                        href={profile.personalEmail ? `mailto:${profile.personalEmail}` : undefined}
                        onAdd={onEdit}
                    />
                    <Field
                        icon={Smartphone}
                        label="Şahsi cep"
                        value={profile.personalPhone ? formatPhone(profile.personalPhone) : null}
                        href={profile.personalPhone ? `tel:${profile.personalPhone}` : undefined}
                        onAdd={onEdit}
                    />
                </FieldGrid>
            )}
        </SectionCard>
    );
}

function ContactForm({
    profile,
    onCancel,
    onSaved,
}: {
    profile: MyProfile;
    onCancel: () => void;
    onSaved: (profile: MyProfile) => void;
}) {
    const [personalEmail, setPersonalEmail] = useState(profile.personalEmail ?? "");
    const [personalPhone, setPersonalPhone] = useState(maskPhone(profile.personalPhone ?? ""));
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    async function save() {
        setSaving(true);
        setErrors({});
        setFormError(null);
        try {
            onSaved(
                await updateMyProfile({
                    personalEmail: personalEmail.trim() || null,
                    personalPhone: personalPhone.replace(/\s/g, "") || null,
                }),
            );
        } catch (error) {
            const fields = getFieldErrors(error);
            setErrors(fields);
            if (Object.keys(fields).length === 0) setFormError(errorMessage(error, "Kaydedilemedi."));
        } finally {
            setSaving(false);
        }
    }

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
            className="flex flex-col gap-4 rounded-xl bg-secondary/40 p-4"
        >
            <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Şahsi e-posta" error={errors.personalEmail}>
                    <input
                        type="email"
                        autoFocus
                        value={personalEmail}
                        disabled={saving}
                        aria-invalid={!!errors.personalEmail}
                        onChange={(event) => setPersonalEmail(event.target.value)}
                        placeholder="ornek@gmail.com"
                        className={inputClass}
                    />
                </FormField>
                <FormField label="Şahsi cep" error={errors.personalPhone}>
                    <input
                        type="tel"
                        inputMode="numeric"
                        value={personalPhone}
                        disabled={saving}
                        aria-invalid={!!errors.personalPhone}
                        onChange={(event) => setPersonalPhone(maskPhone(event.target.value))}
                        placeholder="05xx xxx xx xx"
                        className={cn(inputClass, "tabular-nums")}
                    />
                </FormField>
            </div>
            {formError && <ErrorLine>{formError}</ErrorLine>}
            <FormActions saving={saving} onCancel={onCancel} />
        </form>
    );
}

/* ------------------------------------------------------------------ */
/* Acil durum                                                           */
/* ------------------------------------------------------------------ */

function EmergencySection({
    contacts,
    adding,
    onAddingChange,
    onChanged,
    onError,
}: {
    contacts: EmergencyContact[];
    adding: boolean;
    onAddingChange: (adding: boolean) => void;
    onChanged: (profile: MyProfile, message: string) => void;
    onError: (text: string) => void;
}) {
    const [editingId, setEditingId] = useState<number | null>(null);
    const [confirmId, setConfirmId] = useState<number | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    async function remove(contact: EmergencyContact) {
        setBusyId(contact.id);
        try {
            onChanged(await removeEmergencyContact(contact.id), `${contact.fullName} acil durum kişilerinden çıkarıldı.`);
        } catch (error) {
            onError(errorMessage(error, "Kişi silinemedi."));
        } finally {
            setBusyId(null);
            setConfirmId(null);
        }
    }

    return (
        <section id="acil-durum" className="scroll-mt-4">
            <SectionCard
                icon={HeartHandshake}
                title="Acil durum"
                description="Acil bir durumda ulaşılacak yakınların"
                action={
                    !adding &&
                    contacts.length > 0 && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5"
                            onClick={() => {
                                setEditingId(null);
                                onAddingChange(true);
                            }}
                        >
                            <Plus className="size-3.5" aria-hidden />
                            Kişi ekle
                        </Button>
                    )
                }
            >
                {contacts.length === 0 && !adding ? (
                    <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border px-4 py-3 sm:flex-row sm:items-center">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
                            <HeartHandshake className="size-[18px]" aria-hidden />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col">
                            <p className="text-sm font-medium">Henüz acil durum kişisi eklemedin</p>
                            <p className="text-[13px] text-muted-foreground">
                                Sana ulaşamadığımızda kime haber verelim? En az bir yakınını ekle.
                            </p>
                        </div>
                        <Button type="button" className="h-8 shrink-0 gap-1.5 self-start sm:self-auto" onClick={() => onAddingChange(true)}>
                            <Plus className="size-4" aria-hidden />
                            Kişi ekle
                        </Button>
                    </div>
                ) : (
                    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                        {contacts.map((contact) =>
                            editingId === contact.id ? (
                                <li key={contact.id} className="col-span-full">
                                    <ContactPersonForm
                                        initial={contact}
                                        onCancel={() => setEditingId(null)}
                                        onSave={async (input) => {
                                            const next = await updateEmergencyContact(contact.id, input);
                                            setEditingId(null);
                                            onChanged(next, "Acil durum kişisi güncellendi.");
                                        }}
                                    />
                                </li>
                            ) : (
                                <li
                                    key={contact.id}
                                    className="group relative flex items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-2 transition-shadow hover:shadow-sm"
                                >
                                    <PersonAvatar person={{ fullName: contact.fullName }} className="size-8 bg-rose-500/10 text-[11px] text-rose-700 dark:text-rose-300" />
                                    <div className="flex min-w-0 flex-1 flex-col">
                                        <div className="flex min-w-0 items-center gap-1.5">
                                            <span className="truncate text-[13px] font-semibold leading-5">{contact.fullName}</span>
                                            <span className="shrink-0 rounded-full bg-secondary px-1.5 text-[10px] font-medium leading-4 text-muted-foreground">
                                                {contact.relationship}
                                            </span>
                                        </div>
                                        <a
                                            href={`tel:${contact.phone}`}
                                            className="inline-flex w-fit items-center gap-1 text-xs leading-4 text-primary tabular-nums hover:underline"
                                        >
                                            <Phone className="size-3" aria-hidden />
                                            {formatPhone(contact.phone)}
                                        </a>
                                        {confirmId === contact.id && (
                                            <div className="mt-1 flex flex-wrap items-center gap-2 rounded-lg bg-red-500/5 px-2.5 py-2 text-xs">
                                                <span className="font-medium text-red-700 dark:text-red-400">Silinsin mi?</span>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    className="h-7 bg-red-600 px-2.5 text-xs text-white hover:bg-red-700"
                                                    disabled={busyId === contact.id}
                                                    onClick={() => void remove(contact)}
                                                >
                                                    {busyId === contact.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : "Sil"}
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-7 px-2.5 text-xs"
                                                    onClick={() => setConfirmId(null)}
                                                >
                                                    Vazgeç
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex shrink-0 gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                                        <IconButton
                                            label={`${contact.fullName} düzenle`}
                                            onClick={() => {
                                                onAddingChange(false);
                                                setConfirmId(null);
                                                setEditingId(contact.id);
                                            }}
                                        >
                                            <Pencil className="size-3.5" aria-hidden />
                                        </IconButton>
                                        <IconButton
                                            label={`${contact.fullName} sil`}
                                            danger
                                            onClick={() => setConfirmId(contact.id)}
                                        >
                                            <Trash2 className="size-3.5" aria-hidden />
                                        </IconButton>
                                    </div>
                                </li>
                            ),
                        )}
                        {adding && (
                            <li className="sm:col-span-2">
                                <ContactPersonForm
                                    onCancel={() => onAddingChange(false)}
                                    onSave={async (input) => {
                                        const next = await addEmergencyContact(input);
                                        onAddingChange(false);
                                        onChanged(next, `${input.fullName} acil durum kişisi olarak eklendi.`);
                                    }}
                                />
                            </li>
                        )}
                    </ul>
                )}
            </SectionCard>
        </section>
    );
}

function ContactPersonForm({
    initial,
    onCancel,
    onSave,
}: {
    initial?: EmergencyContact;
    onCancel: () => void;
    onSave: (input: { fullName: string; relationship: string; phone: string }) => Promise<void>;
}) {
    const [fullName, setFullName] = useState(initial?.fullName ?? "");
    const [relationship, setRelationship] = useState(initial?.relationship ?? "");
    const [phone, setPhone] = useState(maskPhone(initial?.phone ?? ""));
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    async function submit() {
        setSaving(true);
        setErrors({});
        setFormError(null);
        try {
            await onSave({
                fullName: fullName.trim(),
                relationship: relationship.trim(),
                phone: phone.replace(/\s/g, ""),
            });
        } catch (error) {
            const fields = getFieldErrors(error);
            setErrors(fields);
            if (Object.keys(fields).length === 0) setFormError(errorMessage(error, "Kaydedilemedi."));
            setSaving(false);
        }
    }

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
            className="flex flex-col gap-4 rounded-xl border border-primary/20 bg-accent/20 p-4"
        >
            <div className="grid gap-4 sm:grid-cols-3">
                <FormField label="Ad soyad" icon={User} error={errors.fullName}>
                    <input
                        autoFocus
                        value={fullName}
                        maxLength={120}
                        disabled={saving}
                        aria-invalid={!!errors.fullName}
                        onChange={(event) => setFullName(event.target.value)}
                        className={inputClass}
                    />
                </FormField>
                <FormField label="Yakınlık" icon={HeartHandshake} error={errors.relationship}>
                    <input
                        value={relationship}
                        maxLength={60}
                        disabled={saving}
                        aria-invalid={!!errors.relationship}
                        onChange={(event) => setRelationship(event.target.value)}
                        placeholder="Anne, eş, kardeş…"
                        className={inputClass}
                    />
                </FormField>
                <FormField label="Cep telefonu" icon={Smartphone} error={errors.phone}>
                    <input
                        type="tel"
                        inputMode="numeric"
                        value={phone}
                        disabled={saving}
                        aria-invalid={!!errors.phone}
                        onChange={(event) => setPhone(maskPhone(event.target.value))}
                        placeholder="05xx xxx xx xx"
                        className={cn(inputClass, "tabular-nums")}
                    />
                </FormField>
            </div>
            {/* Hızlı seçim: yakınlık */}
            <div className="-mt-1 flex flex-wrap gap-1.5">
                {RELATIONSHIP_SUGGESTIONS.map((item) => (
                    <button
                        key={item}
                        type="button"
                        disabled={saving}
                        onClick={() => setRelationship(item)}
                        className={cn(
                            "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                            relationship === item
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {item}
                    </button>
                ))}
            </div>
            {formError && <ErrorLine>{formError}</ErrorLine>}
            <FormActions saving={saving} onCancel={onCancel} />
        </form>
    );
}

/* ------------------------------------------------------------------ */
/* Güvenlik                                                             */
/* ------------------------------------------------------------------ */

const PASSWORD_MIN = 8;

/** 0–4: uzunluk, büyük/küçük harf, rakam ve sembol çeşitliliği */
function passwordStrength(value: string): number {
    if (!value) return 0;
    let score = 0;
    if (value.length >= PASSWORD_MIN) score += 1;
    if (value.length >= 12) score += 1;
    if (/[a-zçğıöşü]/.test(value) && /[A-ZÇĞİÖŞÜ]/.test(value)) score += 1;
    if (/\d/.test(value) && /[^A-Za-z0-9çğıöşüÇĞİÖŞÜ]/.test(value)) score += 1;
    else if (/\d/.test(value)) score += 0.5;
    return Math.min(4, Math.floor(score));
}

const STRENGTH_LABELS = ["Çok zayıf", "Zayıf", "Orta", "İyi", "Güçlü"];
const STRENGTH_COLORS = ["bg-red-500", "bg-red-500", "bg-amber-500", "bg-emerald-500", "bg-emerald-600"];

function SecuritySection({
    passwordChangedAt,
    open,
    onOpenChange,
    onChanged,
}: {
    passwordChangedAt: string | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onChanged: () => void;
}) {
    const changedLabel = passwordChangedAt
        ? new Date(passwordChangedAt).toLocaleDateString("tr-TR", {
            day: "numeric",
            month: "long",
            year: "numeric",
        })
        : null;

    return (
        <section id="guvenlik" className="scroll-mt-4">
            <SectionCard
                icon={ShieldCheck}
                title="Güvenlik"
                description="Kokpit'e giriş şifren"
                action={
                    !open && (
                        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => onOpenChange(true)}>
                            <KeyRound className="size-3.5" aria-hidden />
                            Şifreyi değiştir
                        </Button>
                    )
                }
            >
                <div className="flex flex-wrap items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/50 text-primary">
                        <KeyRound className="size-4" aria-hidden />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-xs text-muted-foreground">Kokpit şifresi</span>
                        <span className="text-sm font-medium tracking-[0.3em]" aria-label="Şifre gizli">
                            ••••••••••
                        </span>
                    </div>
                    <span className="text-xs text-subtle">
                        {changedLabel ? `Son değişiklik: ${changedLabel}` : "Henüz değiştirilmedi"}
                    </span>
                </div>
                <p className="flex items-start gap-2 rounded-lg bg-secondary/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                    <Lock className="mt-0.5 size-3.5 shrink-0 text-subtle" aria-hidden />
                    Güvenliğin için Kokpit şifren tek yönlü şifrelenerek saklanır; senin dahil kimse
                    (yöneticiler de) göremez. Unutursan yöneticin sıfırlayabilir.
                </p>
                {open && <PasswordForm onCancel={() => onOpenChange(false)} onChanged={onChanged} />}
            </SectionCard>
        </section>
    );
}

function PasswordForm({ onCancel, onChanged }: { onCancel: () => void; onChanged: () => void }) {
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [repeat, setRepeat] = useState("");
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    const strength = passwordStrength(next);
    const mismatch = repeat.length > 0 && repeat !== next;

    async function submit() {
        const local: Record<string, string> = {};
        if (!current) local.currentPassword = "Mevcut şifreni yaz.";
        if (next.length < PASSWORD_MIN) local.newPassword = `Yeni şifre en az ${PASSWORD_MIN} karakter olmalı.`;
        else if (next === current) local.newPassword = "Yeni şifre mevcut şifreyle aynı olamaz.";
        if (repeat !== next) local.repeat = "Şifreler eşleşmiyor.";
        setErrors(local);
        setFormError(null);
        if (Object.keys(local).length > 0) return;

        setSaving(true);
        try {
            await changePassword(current, next);
            onChanged();
        } catch (error) {
            const fields = getFieldErrors(error);
            setErrors(fields);
            if (Object.keys(fields).length === 0) setFormError(errorMessage(error, "Şifre değiştirilemedi."));
            setSaving(false);
        }
    }

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
            className="flex flex-col gap-4 rounded-xl border border-primary/20 bg-accent/20 p-4"
        >
            <div className="grid gap-4 sm:grid-cols-3">
                <PasswordInput
                    label="Mevcut şifre"
                    value={current}
                    onChange={setCurrent}
                    error={errors.currentPassword}
                    disabled={saving}
                    autoComplete="current-password"
                    autoFocus
                />
                <div className="flex flex-col gap-1.5">
                    <PasswordInput
                        label="Yeni şifre"
                        value={next}
                        onChange={setNext}
                        error={errors.newPassword}
                        disabled={saving}
                        autoComplete="new-password"
                    />
                    {next && (
                        <div className="flex items-center gap-2" aria-live="polite">
                            <div className="flex flex-1 gap-1">
                                {[0, 1, 2, 3].map((i) => (
                                    <span
                                        key={i}
                                        className={cn(
                                            "h-1 flex-1 rounded-full transition-colors",
                                            i < Math.max(1, strength) ? STRENGTH_COLORS[strength] : "bg-border",
                                        )}
                                    />
                                ))}
                            </div>
                            <span className="text-[11px] text-muted-foreground">{STRENGTH_LABELS[strength]}</span>
                        </div>
                    )}
                </div>
                <PasswordInput
                    label="Yeni şifre (tekrar)"
                    value={repeat}
                    onChange={setRepeat}
                    error={errors.repeat ?? (mismatch ? "Şifreler eşleşmiyor." : undefined)}
                    disabled={saving}
                    autoComplete="new-password"
                />
            </div>
            <p className="text-xs text-muted-foreground">
                En az {PASSWORD_MIN} karakter. Büyük-küçük harf, rakam ve sembol kullanmak şifreni güçlendirir.
                Şifreni değiştirince diğer cihazlardaki oturumların kapanır.
            </p>
            {formError && <ErrorLine>{formError}</ErrorLine>}
            <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" className="h-9" disabled={saving} onClick={onCancel}>
                    Vazgeç
                </Button>
                <Button type="submit" className="h-9 gap-2 font-semibold" disabled={saving}>
                    {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                    Şifreyi değiştir
                </Button>
            </div>
        </form>
    );
}

function PasswordInput({
    label,
    value,
    onChange,
    error,
    disabled,
    autoComplete,
    autoFocus,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    error?: string;
    disabled?: boolean;
    autoComplete: string;
    autoFocus?: boolean;
}) {
    const [visible, setVisible] = useState(false);
    return (
        <FormField label={label} error={error}>
            <div className="relative">
                <input
                    type={visible ? "text" : "password"}
                    value={value}
                    disabled={disabled}
                    autoComplete={autoComplete}
                    autoFocus={autoFocus}
                    aria-invalid={!!error}
                    onChange={(event) => onChange(event.target.value)}
                    className={cn(inputClass, "pr-10")}
                />
                <button
                    type="button"
                    onClick={() => setVisible((v) => !v)}
                    aria-label={visible ? "Şifreyi gizle" : "Şifreyi göster"}
                    className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                    {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                </button>
            </div>
        </FormField>
    );
}

/* ------------------------------------------------------------------ */
/* Profil doluluğu                                                      */
/* ------------------------------------------------------------------ */

function CompletenessCard({
    percent,
    items,
}: {
    percent: number;
    items: { key: string; label: string; done: boolean; action: () => void }[];
}) {
    const complete = percent === 100;
    const radius = 26;
    const circumference = 2 * Math.PI * radius;

    return (
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-4">
                <div className="relative size-16 shrink-0">
                    <svg viewBox="0 0 64 64" className="size-16 -rotate-90">
                        <circle cx="32" cy="32" r={radius} className="fill-none stroke-secondary" strokeWidth="6" />
                        <circle
                            cx="32"
                            cy="32"
                            r={radius}
                            className={cn(
                                "fill-none transition-[stroke-dashoffset] duration-700",
                                complete ? "stroke-emerald-500" : "stroke-[#1C7183]",
                            )}
                            strokeWidth="6"
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={circumference * (1 - percent / 100)}
                        />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">
                        %{percent}
                    </span>
                </div>
                <div className="flex min-w-0 flex-col">
                    <h2 className="text-sm font-semibold">
                        {complete ? "Profilin eksiksiz" : "Profilini tamamla"}
                    </h2>
                    <p className="text-[13px] text-muted-foreground">
                        {complete
                            ? "Tüm bilgilerin güncel, teşekkürler."
                            : `${items.filter((i) => !i.done).length} bilgi eksik`}
                    </p>
                </div>
            </div>
            <ul className="flex flex-col gap-0.5">
                {items.map((item) => (
                    <li key={item.key}>
                        <button
                            type="button"
                            disabled={item.done}
                            onClick={item.action}
                            className={cn(
                                "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors",
                                item.done ? "text-muted-foreground" : "hover:bg-secondary",
                            )}
                        >
                            <span
                                className={cn(
                                    "flex size-5 shrink-0 items-center justify-center rounded-full",
                                    item.done ? "bg-emerald-500 text-white" : "border-2 border-dashed border-border",
                                )}
                            >
                                {item.done && <Check className="size-3" aria-hidden />}
                            </span>
                            <span className={cn("flex-1", item.done && "line-through decoration-border")}>{item.label}</span>
                            {!item.done && <span className="text-xs font-medium text-primary">Ekle</span>}
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/* ------------------------------------------------------------------ */
/* Ortak parçalar                                                       */
/* ------------------------------------------------------------------ */

function SectionCard({
    icon: Icon,
    title,
    description,
    action,
    children,
}: {
    icon: LucideIcon;
    title: string;
    description: string;
    action?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <header className="flex items-center gap-3 border-b border-border bg-secondary/30 px-5 py-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                    <Icon className="size-4" aria-hidden />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                    <h2 className="text-[15px] font-semibold leading-tight">{title}</h2>
                    <p className="truncate text-xs text-muted-foreground">{description}</p>
                </div>
                {action}
            </header>
            <div className="flex flex-col gap-4 p-5">{children}</div>
        </section>
    );
}

function EditButton({ onClick, label = "Düzenle" }: { onClick: () => void; label?: string }) {
    return (
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={onClick}>
            <Pencil className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">{label}</span>
            <span className="sm:hidden">Düzenle</span>
        </Button>
    );
}

function SubHeading({ children, locked }: { children: React.ReactNode; locked?: boolean }) {
    return (
        <div className="flex items-center gap-2 pt-1 text-[11px] font-semibold tracking-wider text-primary uppercase first:pt-0">
            {children}
            <span className="h-px flex-1 bg-border" />
            {locked && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium tracking-normal text-subtle normal-case">
                    <Lock className="size-3" aria-hidden />
                    İK yönetir
                </span>
            )}
        </div>
    );
}

function FieldGrid({ children }: { children: React.ReactNode }) {
    return <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">{children}</div>;
}

function Field({
    icon: Icon,
    label,
    value,
    hint,
    href,
    locked,
    optional,
    onAdd,
    accent,
}: {
    icon: LucideIcon;
    label: string;
    value: string | null | undefined;
    hint?: string;
    href?: string;
    /** İK tarafından yönetilir, kişi değiştiremez */
    locked?: boolean;
    /** Boş olması eksik sayılmaz (kızlık soyadı gibi) */
    optional?: boolean;
    /** Boşken "Ekle" ile düzenleme açılır */
    onAdd?: () => void;
    accent?: "blood";
}) {
    return (
        <div className="flex min-w-0 items-start gap-3">
            <span
                className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-xl",
                    accent === "blood" ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-accent/50 text-primary",
                )}
            >
                <Icon className="size-4" aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    {label}
                    {locked && <Lock className="size-3 text-subtle" aria-label="İK tarafından yönetilir" />}
                </span>
                {value ? (
                    href ? (
                        <a href={href} className="truncate text-sm font-medium hover:text-primary hover:underline" title={value}>
                            {value}
                        </a>
                    ) : (
                        <span className="truncate text-sm font-medium" title={value}>
                            {value}
                        </span>
                    )
                ) : onAdd && !optional ? (
                    <button
                        type="button"
                        onClick={onAdd}
                        className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline"
                    >
                        <Plus className="size-3.5" aria-hidden />
                        Ekle
                    </button>
                ) : (
                    <span className="text-sm text-subtle">—</span>
                )}
                {hint && value && <span className="text-xs text-subtle">{hint}</span>}
            </div>
        </div>
    );
}

function QuickFact({
    icon: Icon,
    label,
    value,
    hint,
    href,
}: {
    icon: LucideIcon;
    label: string;
    value: string | null | undefined;
    hint?: string;
    href?: string;
}) {
    const content = value ?? "—";
    return (
        <div className="flex min-w-0 items-center gap-3 px-5 py-3.5">
            <Icon className="size-4 shrink-0 text-subtle" aria-hidden />
            <div className="flex min-w-0 flex-col">
                <dt className="text-[11px] text-muted-foreground">{label}</dt>
                <dd className="truncate text-sm font-medium" title={hint ?? content}>
                    {href && value ? (
                        <a href={href} className="hover:text-primary hover:underline">
                            {content}
                        </a>
                    ) : (
                        <span className={cn(!value && "text-subtle")}>{content}</span>
                    )}
                </dd>
            </div>
        </div>
    );
}

function FormField({
    label,
    hint,
    error,
    icon: Icon,
    group,
    children,
}: {
    label: string;
    hint?: string;
    error?: string;
    icon?: LucideIcon;
    /** Seçenek grubu (butonlar): <label> yerine <div>, başlık gruba bağlanır */
    group?: boolean;
    children: React.ReactNode;
}) {
    const Wrapper = group ? "div" : "label";
    return (
        <Wrapper className="flex min-w-0 flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                {Icon && <Icon className="size-3.5 text-primary" aria-hidden />}
                {label}
                {hint && <span className="font-normal text-subtle">· {hint}</span>}
            </span>
            {children}
            {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
        </Wrapper>
    );
}

function LockedInput({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                {label}
                <Lock className="size-3 text-subtle" aria-label="İK tarafından yönetilir" />
            </span>
            <div className="flex h-10 items-center rounded-lg border border-dashed border-border bg-secondary/40 px-3 text-sm text-muted-foreground">
                {value}
            </div>
        </div>
    );
}

function FormActions({ saving, onCancel }: { saving: boolean; onCancel: () => void }) {
    return (
        <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" className="h-9" disabled={saving} onClick={onCancel}>
                Vazgeç
            </Button>
            <Button type="submit" className="h-9 gap-2 font-semibold" disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Kaydet
            </Button>
        </div>
    );
}

function IconButton({
    label,
    danger,
    onClick,
    children,
}: {
    label: string;
    danger?: boolean;
    onClick: () => void;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            className={cn(
                "flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                danger ? "hover:bg-red-500/10 hover:text-red-600" : "hover:bg-secondary hover:text-foreground",
            )}
        >
            {children}
        </button>
    );
}

function ErrorLine({ children }: { children: React.ReactNode }) {
    return (
        <p role="alert" className="flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {children}
        </p>
    );
}

function Toaster({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
    return (
        <div
            aria-live="polite"
            className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(380px,calc(100vw-32px))] flex-col gap-2.5"
        >
            {toasts.map((toast) => (
                <div
                    key={toast.id}
                    role={toast.kind === "error" ? "alert" : "status"}
                    className="pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-popover p-4 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2"
                >
                    {toast.kind === "success" ? (
                        <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                    ) : (
                        <CircleAlert className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
                    )}
                    <p className="min-w-0 flex-1 font-medium">{toast.text}</p>
                    <button
                        type="button"
                        onClick={() => onDismiss(toast.id)}
                        aria-label="Bildirimi kapat"
                        className="-mt-1 -mr-1 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                        <X className="size-4" aria-hidden />
                    </button>
                </div>
            ))}
        </div>
    );
}

function ProfileSkeleton() {
    return (
        <div className="flex w-full flex-col gap-5" aria-busy="true" aria-label="Profil yükleniyor">
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="h-32 bg-secondary motion-safe:animate-pulse sm:h-40" />
                <div className="flex items-end gap-5 px-7 pb-6">
                    <div className="-mt-14 size-28 rounded-full border-4 border-card bg-secondary motion-safe:animate-pulse" />
                    <div className="flex flex-1 flex-col gap-2 pb-2">
                        <div className="h-6 w-56 rounded bg-secondary motion-safe:animate-pulse" />
                        <div className="h-4 w-40 rounded bg-secondary motion-safe:animate-pulse" />
                    </div>
                </div>
            </div>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
                <div className="h-64 rounded-2xl bg-card motion-safe:animate-pulse" />
                <div className="h-64 rounded-2xl bg-card motion-safe:animate-pulse" />
            </div>
        </div>
    );
}