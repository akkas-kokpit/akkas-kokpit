"use client";

import { Children, useCallback, useEffect, useMemo, useState } from "react";
import {
    Briefcase,
    Building2,
    Cake,
    Check,
    ChevronDown,
    CircleAlert,
    CircleCheck,
    Copy,
    Eye,
    EyeOff,
    HeartHandshake,
    Info,
    KeyRound,
    Loader2,
    Lock,
    Mail,
    Pencil,
    Phone,
    PhoneCall,
    Plus,
    Smartphone,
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
import {
    addEmergencyContact,
    ageOf,
    deleteEmergencyContact,
    fetchMyProfile,
    formatDate,
    formatPhone,
    revealMyPassword,
    tenureOf,
    updateEmergencyContact,
    updateMyProfile,
    WORK_TYPE_TEXT,
    type EmergencyContact,
    type MyProfile,
} from "@/lib/my-profile";
import { editDaysLeft } from "@/lib/personnel";
import { EditWindowBadge } from "./people/person-card/record-actions";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "../confirm-dialog";
import { DisclosureCard } from "../disclosure";
import { formatPhoneInput } from "@/lib/phone";

/* ------------------------------------------------------------------ */
/* Yardımcılar                                                          */
/* ------------------------------------------------------------------ */

type Toast = { id: number; kind: "success" | "error"; text: string };

const RELATIONSHIP_SUGGESTIONS = ["Anne", "Baba", "Eş", "Kardeş", "Çocuk", "Akraba", "Arkadaş"];

/** Yazarken "0 5xx xxx xx xx" biçimine sokar */
function maskPhone(value: string): string {
    return formatPhoneInput(value);
}

function errorMessage(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
}

/** Backend ile aynı sınır */
const PERSONAL_EMAIL_MAX = 5;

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
    const [editing, setEditing] = useState<"contact" | null>(null);
    /** Acil durum: yeni kişi formu açık mı */
    const [addingContact, setAddingContact] = useState(false);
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
            { key: "personalEmail", label: "Şahsi e-posta", done: profile.personalEmails.length > 0, action: () => setEditing("contact") },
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
                    {/* Büyük fotoğraf: tıklayınca büyür; kalemle görüntüle / değiştir / kaldır */}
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
                            <Pencil className="size-4" aria-hidden />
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
                            {/* Firma aşağıdaki kısa bilgilerde yazıyor, burada tekrar edilmez */}
                            {!profile.jobTitle && (
                                <span className="text-subtle">Unvan bilgisi İK tarafından girilecek</span>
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
                    {/* Kişi kartındaki Kurum bölümünde seçilen firma */}
                    <QuickFact
                        icon={Building2}
                        label="Firma"
                        value={profile.company}
                        hint={
                            tenure && profile.startDate
                                ? `${tenure} · ${formatDate(profile.startDate)} tarihinden beri`
                                : undefined
                        }
                    />
                </dl>
            </section>

            {/* ============================ İçerik ============================ */}
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
                <div className="flex min-w-0 flex-col gap-5">
                    <PersonalSection
                        profile={profile}
                        onSaved={(next) => {
                            setProfile(next);
                            notify(
                                "success",
                                next.birthdayHidden
                                    ? "Doğum günün artık çalışanlara görünmeyecek."
                                    : "Doğum günün çalışanlara görünecek.",
                            );
                        }}
                        onError={(message) => notify("error", message)}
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
                        onError={(message) => notify("error", message)}
                    />
                </div>

                {/* Sağ sütun */}
                <aside className="flex flex-col gap-5 lg:sticky lg:top-4">
                    <CompletenessCard percent={percent} items={checklist} />
                    <DisclosureCard />
                    <div className="rounded-2xl border border-border bg-card p-4 text-[13px] leading-relaxed text-muted-foreground">
                        <p className="mb-1.5 flex items-center gap-2 font-semibold text-foreground">
                            <Lock className="size-4 text-subtle" aria-hidden />
                            Bazı bilgileri neden değiştiremiyorum?
                        </p>
                        Ad soyad, doğum tarihi ve şirket iletişim bilgileri (kurumsal e-posta, şirket cep, dahili,
                        Outlook ve Gmail hesapları) İK tarafından yönetilir. Eklediğin acil durum kişilerini de
                        değiştirmek ya da silmek için İK ile iletişime geç.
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

/**
 * Ad soyad ve doğum tarihi İK tarafından girilir; kişi değiştiremez. Doğum
 * gününün çalışanlara görünüp görünmeyeceğini ise kişi kendisi seçer.
 */
function PersonalSection({
    profile,
    onSaved,
    onError,
}: {
    profile: MyProfile;
    onSaved: (profile: MyProfile) => void;
    onError: (message: string) => void;
}) {
    const age = ageOf(profile.birthDate);
    const [saving, setSaving] = useState(false);

    async function toggleBirthday(hidden: boolean) {
        setSaving(true);
        try {
            onSaved(await updateMyProfile({ birthdayHidden: hidden }));
        } catch (error) {
            onError(errorMessage(error, "Tercihin kaydedilemedi."));
        } finally {
            setSaving(false);
        }
    }

    return (
        <SectionCard icon={UserRound} title="Kişisel bilgiler" description="Temel bilgilerin">
            <FieldGrid>
                <Field icon={User} label="Ad soyad" value={`${profile.firstName} ${profile.lastName}`} locked />
                <Field
                    icon={Cake}
                    label="Doğum tarihi"
                    value={profile.birthDate ? formatDate(profile.birthDate) : null}
                    hint={age !== null ? `${age} yaşında` : undefined}
                    locked
                />
            </FieldGrid>
            {profile.birthdayHidden !== null && (
                <label className="mt-4 flex cursor-pointer items-start gap-3 border-t border-border pt-4 text-sm">
                    <input
                        type="checkbox"
                        checked={profile.birthdayHidden}
                        disabled={saving}
                        onChange={(event) => void toggleBirthday(event.target.checked)}
                        className="mt-0.5 size-4 shrink-0 accent-primary"
                    />
                    <span>
                        <span className="font-medium">Doğum günüm görünmesin</span>
                        <span className="mt-0.5 block text-[13px] text-muted-foreground">
                            İşaretlemezsen doğum gününde adın çalışanların ana sayfasında çıkar. Yaşın ve doğum
                            yılın hiçbir zaman gösterilmez.
                        </span>
                    </span>
                </label>
            )}
        </SectionCard>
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
            <div className="grid gap-3 md:grid-cols-2">
                <MiniCard icon={Mail} title="Outlook hesapları" locked>
                    <AccountLine
                        label="Ana"
                        email={profile.email}
                        hasPassword={profile.hasOutlookPassword}
                        onReveal={() => revealMyPassword()}
                    />
                    {profile.outlookAccounts.map((account, i) => (
                        <AccountLine
                            key={account.id}
                            label={profile.outlookAccounts.length > 1 ? `Ek ${i + 1}` : "Ek"}
                            email={account.email}
                            hasPassword={account.hasPassword}
                            onReveal={() => revealMyPassword(account.id)}
                        />
                    ))}
                </MiniCard>

                <MiniCard icon={Mail} title="Diğer (Gmail)" locked>
                    {profile.gmailAccounts.length === 0 ? (
                        <span className="text-sm text-subtle">—</span>
                    ) : (
                        profile.gmailAccounts.map((account, i) => (
                            <AccountLine
                                key={`${account.id}-${account.email}`}
                                label={profile.gmailAccounts.length > 1 ? `${i + 1}` : "1"}
                                email={account.email}
                                hasPassword={account.hasPassword}
                                // id 0: listeye aktarılmamış eski kayıt, şifresi yok
                                onReveal={account.id > 0 ? () => revealMyPassword(account.id) : undefined}
                            />
                        ))
                    )}
                </MiniCard>

                <MiniCard icon={PhoneCall} title="Şirket iletişim" locked>
                    <InfoLine label="Şirket cep">
                        {profile.phone ? (
                            <a href={`tel:${profile.phone}`} className="hover:text-primary hover:underline">
                                {formatPhone(profile.phone)}
                            </a>
                        ) : (
                            <span className="text-subtle">—</span>
                        )}
                    </InfoLine>
                    <InfoLine label="Dahili">
                        {profile.extension ?? <span className="text-subtle">—</span>}
                    </InfoLine>
                </MiniCard>

                <MiniCard icon={UserRound} title="Şahsi iletişim">
                    {editing ? (
                        <ContactForm profile={profile} onCancel={onCancel} onSaved={onSaved} />
                    ) : (
                        <>
                            <InfoLine label={profile.personalEmails.length > 1 ? "E-postalar" : "E-posta"}>
                                {profile.personalEmails.length ? (
                                    profile.personalEmails.map((email) => (
                                        <a key={email} href={`mailto:${email}`} title={email} className="hover:text-primary hover:underline">
                                            {email}
                                        </a>
                                    ))
                                ) : (
                                    <AddLink onClick={onEdit} />
                                )}
                            </InfoLine>
                            <InfoLine label="Cep telefonu">
                                {profile.personalPhone ? (
                                    <a href={`tel:${profile.personalPhone}`} className="hover:text-primary hover:underline">
                                        {formatPhone(profile.personalPhone)}
                                    </a>
                                ) : (
                                    <AddLink onClick={onEdit} />
                                )}
                            </InfoLine>
                            <InfoLine label="Şahsi araç">
                                {profile.personalVehiclePlate ? (
                                    <span>
                                        <span className="font-mono">{profile.personalVehiclePlate}</span>
                                        {profile.personalVehicleModel && (
                                            <span className="text-subtle"> · {profile.personalVehicleModel}</span>
                                        )}
                                    </span>
                                ) : (
                                    <AddLink onClick={onEdit} />
                                )}
                            </InfoLine>
                        </>
                    )}
                </MiniCard>
            </div>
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
    const [personalEmails, setPersonalEmails] = useState<string[]>(
        profile.personalEmails.length ? profile.personalEmails : [""],
    );
    const [personalPhone, setPersonalPhone] = useState(maskPhone(profile.personalPhone ?? ""));
    const [vehiclePlate, setVehiclePlate] = useState(profile.personalVehiclePlate ?? "");
    const [vehicleModel, setVehicleModel] = useState(profile.personalVehicleModel ?? "");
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
                    personalEmails: [
                        ...new Set(personalEmails.map((v) => v.trim().toLocaleLowerCase("tr-TR")).filter(Boolean)),
                    ],
                    personalPhone: personalPhone.replace(/\s/g, "") || null,
                    personalVehiclePlate: vehiclePlate.trim() || null,
                    personalVehicleModel: vehicleModel.trim() || null,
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
            className="flex flex-col gap-3"
        >
            <div className="grid gap-3">
                <FormField label="Şahsi e-posta" error={errors.personalEmails}>
                    <div className="flex flex-col gap-2">
                        {personalEmails.map((email, index) => (
                            <div key={index} className="flex items-center gap-1.5">
                                <input
                                    type="text"
                                    inputMode="email"
                                    autoCapitalize="off"
                                    spellCheck={false}
                                    autoFocus={index === 0}
                                    value={email}
                                    disabled={saving}
                                    aria-label={`Şahsi e-posta ${index + 1}`}
                                    aria-invalid={!!errors.personalEmails}
                                    onChange={(event) =>
                                        setPersonalEmails((list) =>
                                            list.map((e, i) => (i === index ? event.target.value.replace(/\s/g, "") : e)),
                                        )
                                    }
                                    placeholder="ornek@gmail.com"
                                    className={inputClass}
                                />
                                <button
                                    type="button"
                                    aria-label="E-postayı kaldır"
                                    title="E-postayı kaldır"
                                    disabled={saving || (personalEmails.length === 1 && !email)}
                                    onClick={() =>
                                        setPersonalEmails((list) => {
                                            const next = list.filter((_, i) => i !== index);
                                            return next.length ? next : [""];
                                        })
                                    }
                                    className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:text-red-400 disabled:pointer-events-none disabled:opacity-40 dark:hover:bg-red-950"
                                >
                                    <X className="size-4" aria-hidden />
                                </button>
                            </div>
                        ))}
                        {personalEmails.length < PERSONAL_EMAIL_MAX && (
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => setPersonalEmails((list) => [...list, ""])}
                                className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline disabled:opacity-50"
                            >
                                <Plus className="size-3.5" aria-hidden />
                                E-posta ekle
                            </button>
                        )}
                    </div>
                </FormField>
                <FormField label="Şahsi cep" error={errors.personalPhone}>
                    <input
                        type="tel"
                        inputMode="numeric"
                        value={personalPhone}
                        disabled={saving}
                        aria-invalid={!!errors.personalPhone}
                        onChange={(event) => setPersonalPhone(maskPhone(event.target.value))}
                        placeholder="0 5xx xxx xx xx"
                        className={cn(inputClass, "tabular-nums")}
                    />
                </FormField>
                <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label="Şahsi araç plakası" error={errors.personalVehiclePlate}>
                        <input
                            type="text"
                            autoCapitalize="characters"
                            spellCheck={false}
                            value={vehiclePlate}
                            disabled={saving}
                            aria-invalid={!!errors.personalVehiclePlate}
                            onChange={(event) => setVehiclePlate(event.target.value.toLocaleUpperCase("en-US"))}
                            placeholder="34 ABC 123"
                            className={cn(inputClass, "font-mono uppercase")}
                        />
                    </FormField>
                    <FormField label="Araç modeli" error={errors.personalVehicleModel}>
                        <input
                            type="text"
                            value={vehicleModel}
                            disabled={saving}
                            aria-invalid={!!errors.personalVehicleModel}
                            onChange={(event) => setVehicleModel(event.target.value)}
                            placeholder="Örn. Fiat Egea"
                            className={inputClass}
                        />
                    </FormField>
                </div>
            </div>
            {formError && <ErrorLine>{formError}</ErrorLine>}
            <FormActions saving={saving} onCancel={onCancel} />
        </form>
    );
}

/* ------------------------------------------------------------------ */
/* Acil durum                                                           */
/* ------------------------------------------------------------------ */

/**
 * Kişi kendi eklediği acil durum kişisini eklendikten sonra 7 gün düzenleyip
 * silebilir, sonra kayıt kilitlenir. İK'nın eklediğine buradan dokunulamaz.
 */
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
    onError: (message: string) => void;
}) {
    /** Düzenlenen kaydın numarası */
    const [editingId, setEditingId] = useState<number | null>(null);
    /** Silme onayı bekleyen kayıt */
    const [pendingDelete, setPendingDelete] = useState<EmergencyContact | null>(null);
    const [deleting, setDeleting] = useState(false);
    const formOpen = adding || editingId !== null;

    async function confirmDelete() {
        if (!pendingDelete) return;
        setDeleting(true);
        try {
            const next = await deleteEmergencyContact(pendingDelete.id);
            onChanged(next, `${pendingDelete.fullName} acil durum kişilerinden silindi.`);
        } catch (error) {
            onError(errorMessage(error, "Silinemedi."));
        } finally {
            setDeleting(false);
            setPendingDelete(null);
        }
    }

    return (
        <section id="acil-durum" className="scroll-mt-4">
            <SectionCard
                icon={HeartHandshake}
                title="Acil durum"
                description="Acil bir durumda ulaşılacak yakınların"
                action={
                    !formOpen &&
                    contacts.length > 0 && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5"
                            onClick={() => onAddingChange(true)}
                        >
                            <Plus className="size-3.5" aria-hidden />
                            Kişi ekle
                        </Button>
                    )
                }
            >
                {contacts.length > 0 && (
                    <details className="group mb-3 rounded-md bg-secondary/40 px-3 py-2 text-[12px] leading-5 text-muted-foreground">
                        <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                            <Info className="size-3.5" aria-hidden />
                            Düzenleme ve silme kuralı
                            <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
                        </summary>
                        <ul className="mt-2 flex list-disc flex-col gap-1 pl-4">
                            <li>
                                Eklediğin kişiyi <strong className="text-foreground">7 gün boyunca</strong> düzenleyip
                                silebilirsin. Süre kişiyi eklediğin andan sayılır.
                            </li>
                            <li>
                                Kalan süre her kişinin adının yanında yazar (ör. &quot;5 gün düzenlenebilir&quot;).
                                7 gün dolunca kayıt <strong className="text-foreground">kilitlenir</strong>.
                            </li>
                            <li>İK&apos;nın eklediği kişileri buradan değiştiremezsin; değişiklik için İK ile iletişime geç.</li>
                        </ul>
                    </details>
                )}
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
                        {contacts.map((contact) => editingId === contact.id ? (
                            <li key={contact.id} className="sm:col-span-2">
                                <ContactPersonForm
                                    initial={contact}
                                    onCancel={() => setEditingId(null)}
                                    onSave={async (input) => {
                                        const next = await updateEmergencyContact(contact.id, input);
                                        setEditingId(null);
                                        onChanged(next, `${input.fullName} güncellendi.`);
                                    }}
                                />
                            </li>
                        ) : (
                            <li
                                key={contact.id}
                                className="flex items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-2"
                            >
                                <PersonAvatar person={{ fullName: contact.fullName }} className="size-8 bg-rose-500/10 text-[11px] text-rose-700 dark:text-rose-300" />
                                <div className="flex min-w-0 flex-1 flex-col">
                                    <div className="flex min-w-0 items-center gap-1.5">
                                        <span className="truncate text-[13px] font-semibold leading-5">{contact.fullName}</span>
                                        <span className="shrink-0 rounded-full bg-secondary px-1.5 text-[10px] font-medium leading-4 text-muted-foreground">
                                            {contact.relationship}
                                        </span>
                                        <EditWindowBadge
                                            editableUntil={contact.editableUntil}
                                            otherSource={contact.addedByMe ? undefined : "İK ekledi"}
                                        />
                                    </div>
                                    <a
                                        href={`tel:${contact.phone}`}
                                        className="inline-flex w-fit items-center gap-1 text-xs leading-4 text-primary tabular-nums hover:underline"
                                    >
                                        <Phone className="size-3" aria-hidden />
                                        {formatPhone(contact.phone)}
                                    </a>
                                </div>
                                <ContactActions
                                    contact={contact}
                                    disabled={formOpen}
                                    onEdit={() => setEditingId(contact.id)}
                                    onDelete={() => setPendingDelete(contact)}
                                />
                            </li>
                        ))}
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

            <ConfirmDialog
                open={pendingDelete !== null}
                title="Acil durum kişisi silinsin mi?"
                confirmLabel="Sil"
                busyLabel="Siliniyor…"
                isBusy={deleting}
                onConfirm={confirmDelete}
                onCancel={() => setPendingDelete(null)}
            >
                {pendingDelete?.fullName ?? "Bu kişi"} acil durum kişilerinden silinecek. Bu işlem geri alınamaz.
            </ConfirmDialog>
        </section>
    );
}

/** Kartın sağı: kalan gün + düzenle / sil ya da kilit */
function ContactActions({
    contact,
    disabled,
    onEdit,
    onDelete,
}: {
    contact: EmergencyContact;
    disabled: boolean;
    onEdit: () => void;
    onDelete: () => void;
}) {
    if (!contact.canEdit) {
        const hint = contact.addedByMe
            ? "Eklendikten 7 gün sonra kilitlendi; artık düzenlenemez ve silinemez."
            : "Bu kişiyi İK ekledi; buradan düzenlenemez ve silinemez.";
        return (
            <span title={hint} className="shrink-0 text-muted-foreground">
                <Lock className="size-3.5" aria-hidden />
                <span className="sr-only">{hint}</span>
            </span>
        );
    }

    const daysLeft = editDaysLeft(contact.editableUntil);
    const until =
        daysLeft > 0
            ? ` (${new Date(contact.editableUntil).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} tarihine kadar)`
            : "";
    return (
        <div className="flex shrink-0 items-center gap-0.5">
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label="Düzenle"
                title={`Düzenle${until}`}
                disabled={disabled}
                onClick={onEdit}
            >
                <Pencil className="size-3.5" aria-hidden />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 text-red-600 hover:text-red-700 dark:text-red-400"
                aria-label="Sil"
                title={`Sil${until}`}
                disabled={disabled}
                onClick={onDelete}
            >
                <Trash2 className="size-3.5" aria-hidden />
            </Button>
        </div>
    );
}

function ContactPersonForm({
    initial,
    onCancel,
    onSave,
}: {
    /** Düzenlemede mevcut kayıt; yoksa boş form */
    initial?: { fullName: string; relationship: string; phone: string };
    onCancel: () => void;
    onSave: (input: { fullName: string; relationship: string; phone: string }) => Promise<void>;
}) {
    const [fullName, setFullName] = useState(initial?.fullName ?? "");
    const [relationship, setRelationship] = useState(initial?.relationship ?? "");
    const [phone, setPhone] = useState(initial ? maskPhone(initial.phone) : "");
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
                        placeholder="0 5xx xxx xx xx"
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

const REVEAL_SECONDS = 30;

/** İletişim bölümündeki küçük kartlar (Outlook, Gmail, şirket, şahsi) */
function MiniCard({
    icon: Icon,
    title,
    locked,
    children,
}: {
    icon: LucideIcon;
    title: string;
    /** İK tarafından yönetilir, kişi değiştiremez */
    locked?: boolean;
    children: React.ReactNode;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card px-4 py-3">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                <Icon className="size-4 text-primary" aria-hidden />
                {title}
                {locked && (
                    <Lock className="ml-auto size-3.5 text-subtle" aria-label="İK tarafından yönetilir" />
                )}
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
function InfoLine({ label, children }: { label: string; children: React.ReactNode }) {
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

function AddLink({ onClick }: { onClick: () => void }) {
    return (
        <button type="button" onClick={onClick} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            <Plus className="size-3.5" aria-hidden />
            Ekle
        </button>
    );
}

/**
 * Hesap satırı: üstte küçük etiket, altta adres; sağdaki göz ile şifre
 * açılır. 30 sn sonra kendiliğinden gizlenir, her açılış kayda geçer.
 */
function AccountLine({
    label,
    email,
    hasPassword,
    onReveal,
}: {
    label: string;
    email: string;
    hasPassword: boolean;
    onReveal?: () => Promise<string>;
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
        if (!onReveal) return;
        setLoading(true);
        setError(null);
        try {
            setPlain(await onReveal());
            setLeft(REVEAL_SECONDS);
        } catch (err) {
            setError(errorMessage(err, "Şifre gösterilemedi."));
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

    const allowed = !!onReveal;
    const revealable = hasPassword && !!onReveal;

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
    onAdd,
}: {
    icon: LucideIcon;
    label: string;
    value: string | null | undefined;
    hint?: string;
    href?: string;
    /** İK tarafından yönetilir, kişi değiştiremez */
    locked?: boolean;
    /** Boşken "Ekle" ile düzenleme açılır */
    onAdd?: () => void;
}) {
    return (
        <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/50 text-primary">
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
                ) : onAdd ? (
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