"use client";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ComponentType,
    type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import {
    ArrowLeft,
    Briefcase,
    Building2,
    CalendarDays,
    CircleAlert,
    CircleCheck,
    History,
    IdCard,
    LayoutGrid,
    Loader2,
    Lock,
    Mail,
    Phone,
    PhoneCall,
    UserCog,
    Users,
    X,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fetchUsers, fullName, ROLE_LABELS, type Person } from "@/lib/users";
import { EMPLOYMENT_STATUS_LABELS, WORK_TYPE_LABELS } from "@/lib/personnel";

import { hasPermission } from "../../_lib/permissions";
import { PersonFormPanel } from "./people/person-form-panel";
import {
    ContactSection,
    EmergencySection,
    FamilySection,
    GeneralSection,
    IdentitySection,
    LogsSection,
    OrgSection,
    StatusChip,
    usePersonProfile,
    WorkSection,
    type Notify,
} from "./people/person-sections";
import { EmailSignatureSection } from "./people/email-signature-section";
import { LeaveSection } from "./people/person-card/leave-section";
/* ------------------------------------------------------------------ */
/* Sekmeler (adres çubuğunda #ozluk gibi görünür, yenileyince kalır)   */
/* ------------------------------------------------------------------ */

type TabId = "genel" | "is" | "ozluk" | "aile" | "acil" | "izin" | "kayit";

type IconType = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

const TABS: {
    id: TabId;
    label: string;
    description: string;
    sensitive: boolean;
    /** Sadece "Erişim kaydını görüntüle" izni olanlar görür */
    logs?: boolean;
    icon: IconType;
}[] = [
        {
            id: "genel",
            label: "Genel",
            description: "Temel bilgiler, organizasyon ve iletişim",
            sensitive: false,
            icon: LayoutGrid,
        },
        {
            id: "is",
            label: "İş bilgileri",
            description: "İşe giriş, çalışma şekli ve görev bilgileri",
            sensitive: true,
            icon: Briefcase,
        },
        {
            id: "ozluk",
            label: "Özlük",
            description: "Kimlik ve özlük bilgileri",
            sensitive: true,
            icon: IdCard,
        },

        {
            id: "aile",
            label: "Aile",
            description: "Eş, çocuk ve bakmakla yükümlü olunan kişiler",
            sensitive: true,
            icon: Users,
        },
        {
            id: "acil",
            label: "Acil durum",
            description: "Acil bir durumda ulaşılacak kişiler",
            sensitive: true,
            icon: PhoneCall,
        },
        {
            id: "izin",
            label: "İzinler",
            description: "Yıllık izin bakiyesi ve kullandığı izinler",
            sensitive: true,
            icon: CalendarDays,
        },
        {
            id: "kayit",
            label: "Erişim kaydı",
            description: "Bu karta kimin, ne zaman eriştiği",
            sensitive: false,
            logs: true,
            icon: History,
        },
    ];

function readHash(): TabId {
    if (typeof window === "undefined") return "genel";
    const h = window.location.hash.replace("#", "");
    return TABS.some((t) => t.id === h) ? (h as TabId) : "genel";
}

/* ------------------------------------------------------------------ */
/* Bildirimler                                                         */
/* ------------------------------------------------------------------ */

type Toast = {
    id: number;
    kind: "success" | "error";
    title: string;
    description?: string;
};

function useToasts() {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const seq = useRef(0);

    const dismiss = useCallback((id: number) => {
        setToasts((l) => l.filter((t) => t.id !== id));
    }, []);

    const notify: Notify = useCallback(
        (input) => {
            const id = ++seq.current;
            setToasts((l) => [...l, { ...input, id }]);
            setTimeout(() => dismiss(id), 4000);
        },
        [dismiss],
    );

    return { toasts, notify, dismiss };
}

/* ------------------------------------------------------------------ */
/* Sayfa                                                               */
/* ------------------------------------------------------------------ */

export function PersonProfileScreen() {
    const params = useParams<{ id: string }>();
    const userId = Number(params.id);
    const pathname = usePathname();
    const backHref = pathname.replace(/\/[^/]+\/?$/, "") || "/";

    const user = useSessionUser();
    const canViewProfile = hasPermission(user, "people:profile:view");
    const canEdit = hasPermission(user, "people:profile:edit");
    const canManageAccount = hasPermission(user, "people:manage");
    const canViewLogs = hasPermission(user, "people:profile:logs");
    const canEditSignature = hasPermission(user, "signatures:edit");

    const { toasts, notify, dismiss } = useToasts();

    const [person, setPerson] = useState<Person | null>(null);
    /** Bütün kişiler: modül (ekip) seçenekleri bunlardan çıkarılır */
    const [allPeople, setAllPeople] = useState<Person[]>([]);
    const [personError, setPersonError] = useState<string | null>(null);
    const [accountOpen, setAccountOpen] = useState(false);
    const [tab, setTab] = useState<TabId>("genel");

    const pp = usePersonProfile(userId, notify);
    const { profile } = pp;
    const sensitive = profile?.sensitive ?? null;

    const loadPerson = useCallback(async () => {
        try {
            const users = await fetchUsers();
            setAllPeople(users);
            const found = users.find((u) => u.id === userId) ?? null;
            setPerson(found);
            setPersonError(found ? null : "Kişi bulunamadı.");
        } catch (err) {
            setPersonError(err instanceof Error ? err.message : "Kişi yüklenemedi.");
        }
    }, [userId]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void loadPerson();
    }, [loadPerson]);

    /** Modül seçenekleri: kişilerde geçen ekipler, ada göre sıralı (Kişiler ekranıyla aynı) */
    const teamOptions = useMemo(() => {
        const byId = new Map<number, string>();
        for (const p of allPeople) {
            for (const team of p.teams ?? []) byId.set(team.id, team.name);
        }
        return [...byId]
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name, "tr-TR"));
    }, [allPeople]);

    // Sekme adres çubuğundaki #... ile eşleşir (geri/ileri tuşları da çalışır)
    useEffect(() => {
        function sync() {
            setTab(readHash());
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect
        sync();
        window.addEventListener("hashchange", sync);
        return () => window.removeEventListener("hashchange", sync);
    }, []);

    // Hesap penceresi: Esc ile kapanır
    useEffect(() => {
        if (!accountOpen) return;
        function onKey(e: globalThis.KeyboardEvent) {
            if (e.key === "Escape") setAccountOpen(false);
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [accountOpen]);

    function openTab(id: TabId) {
        pp.cancelEdit();
        if (window.location.hash !== `#${id}`) {
            history.replaceState(null, "", id === "genel" ? pathname : `#${id}`);
        }
        setTab(id);
    }

    // Kişinin görebildiği sekmeler: hassas sekmeler hassas bilgi iznine,
    // erişim kaydı ayrı izne bağlı
    const visibleTabs = TABS.filter((t) =>
        t.logs ? canViewLogs : !t.sensitive || !!sensitive,
    );
    const hasTabs = visibleTabs.length > 1;

    // Yetkisi olmayan sekme adresiyle gelirse Genel'e düş
    const activeTab: TabId =
        profile && !visibleTabs.some((t) => t.id === tab) ? "genel" : tab;
    const activeMeta = TABS.find((t) => t.id === activeTab) ?? TABS[0];

    const loadError = personError ?? pp.loadError;

    if (!canViewProfile) {
        return (
            <div className="rounded-lg border border-border bg-card p-6 text-center">
                <h2 className="text-lg font-semibold">Erişim yetkiniz bulunmuyor</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                    Kişi kartını görüntülemek için yetkiniz bulunmuyor.
                </p>
                <Link href={backHref} className="mt-4 inline-block text-sm underline">
                    Kişiler listesine dön
                </Link>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-4">
            <Link
                href={backHref}
                className="inline-flex w-fit items-center gap-1.5 rounded-md py-1 pr-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <ArrowLeft className="size-4" aria-hidden />
                Kişiler
            </Link>

            <Toaster toasts={toasts} onDismiss={dismiss} />

            {loadError ? (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-warning-border border-l-4 bg-warning-muted px-4 py-3 text-sm text-warning"
                >
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span className="flex-1">{loadError}</span>
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-7"
                        onClick={() => {
                            void loadPerson();
                            void pp.load();
                        }}
                    >
                        Tekrar dene
                    </Button>
                </div>
            ) : !person || !profile ? (
                <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-card py-24 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    Kişi kartı yükleniyor...
                </div>
            ) : (
                <>
                    {/* ============ Başlık + sekmeler (tek kart, sabit) ============ */}
                    <div className="z-20 -mx-1 bg-background px-1 pt-1 sm:sticky sm:top-0">
                        <div className="rounded-lg border border-border bg-card shadow-sm">
                            <header className="flex flex-wrap items-center gap-x-3.5 gap-y-3 px-4 py-3">
                                <PersonAvatar
                                    person={person}
                                    className="size-10 text-sm ring-1 ring-inset ring-border"
                                />

                                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                        <h1 className="truncate text-lg font-semibold leading-tight tracking-tight">
                                            {fullName(person)}
                                        </h1>
                                        <StatusChip
                                            tone={
                                                profile.employmentStatus === "WORKING" ? "ok" : "muted"
                                            }
                                        >
                                            {EMPLOYMENT_STATUS_LABELS[profile.employmentStatus]}
                                        </StatusChip>
                                        {!person.isActive && (
                                            <StatusChip tone="danger">Hesap pasif</StatusChip>
                                        )}
                                        {profile.workType && (
                                            <span className="rounded border border-border px-1.5 text-[11px] leading-5 text-subtle">
                                                {WORK_TYPE_LABELS[profile.workType]}
                                            </span>
                                        )}
                                        {person.role !== "USER" && (
                                            <span className="rounded border border-border px-1.5 text-[11px] leading-5 text-subtle">
                                                {ROLE_LABELS[person.role]}
                                            </span>
                                        )}
                                    </div>
                                    <p className="flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground">
                                        {profile.jobTitle?.nameTr && (
                                            <span className="inline-flex items-center gap-1">
                                                <Briefcase className="size-3.5 text-subtle" aria-hidden />
                                                {profile.jobTitle.nameTr}
                                            </span>
                                        )}
                                        {profile.company?.name && (
                                            <span className="inline-flex items-center gap-1">
                                                <Building2 className="size-3.5 text-subtle" aria-hidden />
                                                {profile.company.name}
                                            </span>
                                        )}
                                        {!profile.jobTitle?.nameTr && !profile.company?.name && (
                                            <span className="text-subtle">
                                                Unvan ve firma girilmemiş
                                            </span>
                                        )}
                                    </p>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                    {person.phone && (
                                        <a
                                            href={`tel:${person.phone.replace(/\s+/g, "")}`}
                                            aria-label={`Ara: ${person.phone}`}
                                            title={person.phone}
                                            className={actionClass}
                                        >
                                            <Phone className="size-3.5" aria-hidden />
                                            <span className="hidden xl:inline tabular-nums">
                                                {person.phone}
                                            </span>
                                        </a>
                                    )}
                                    <a
                                        href={`mailto:${person.email}`}
                                        aria-label={`E-posta gönder: ${person.email}`}
                                        title={person.email}
                                        className={actionClass}
                                    >
                                        <Mail className="size-3.5" aria-hidden />
                                        <span className="hidden xl:inline">{person.email}</span>
                                    </a>
                                    {canManageAccount && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-8 gap-1.5 px-2.5"
                                            onClick={() => setAccountOpen(true)}
                                            aria-label="Hesap bilgileri"
                                            title="Ad, Outlook e-postası, şirket cebi ve rol"
                                        >
                                            <UserCog className="size-3.5" aria-hidden />
                                            <span className="hidden sm:inline">Hesap bilgileri</span>
                                        </Button>
                                    )}
                                </div>
                            </header>

                            {hasTabs && (
                                <div className="border-t border-border px-2">
                                    <TabBar
                                        tabs={visibleTabs}
                                        active={activeTab}
                                        onSelect={openTab}
                                        counts={
                                            sensitive
                                                ? {
                                                    acil: sensitive.emergencyContacts.length,
                                                }
                                                : {}
                                        }
                                    />
                                </div>
                            )}
                        </div>
                    </div>

                    {!sensitive && (
                        <p className="flex items-center gap-2.5 rounded-lg border border-border border-l-4 border-l-foreground/60 bg-secondary/50 px-4 py-2.5 text-[13px] text-muted-foreground">
                            <Lock className="size-4 shrink-0" aria-hidden />
                            Özlük, aile ve şahsi iletişim bilgileri yalnızca yetkili kişilere
                            görünür.
                        </p>
                    )}

                    {/* ======================= İçerik ======================= */}
                    <div
                        id={`panel-${activeTab}`}
                        role={hasTabs ? "tabpanel" : undefined}
                        aria-labelledby={hasTabs ? `tab-${activeTab}` : undefined}
                        className="flex min-w-0 flex-col gap-4"
                    >
                        {hasTabs && (
                            <SectionHeading
                                icon={activeMeta.icon}
                                title={activeMeta.label}
                                description={activeMeta.description}
                            />
                        )}

                        {activeTab === "genel" && (
                            <>
                                <GeneralSection
                                    person={person}
                                    profile={profile}
                                    {...pp.editProps("general", canEdit)}
                                />
                                <OrgSection
                                    person={person}
                                    profile={profile}
                                    companies={pp.companies}
                                    jobTitles={pp.jobTitles}
                                    onCompanyCreated={pp.addCompany}
                                    onJobTitleCreated={pp.addJobTitle}
                                    onJobTitleRenamed={() => {
                                        // Unvan listede düzeltildi: kart, unvan listesi ve imza tazelenir
                                        void pp.load();
                                    }}
                                    onNotify={notify}
                                    {...pp.editProps("org", canEdit)}
                                />
                                <ContactSection
                                    person={person}
                                    profile={profile}
                                    {...pp.editProps("contact", canEdit)}
                                />
                                <EmailSignatureSection
                                    person={person}
                                    profile={profile}
                                    onNotify={notify}
                                    canEditSignature={canEditSignature}
                                    onUpdated={() => {
                                        void loadPerson();
                                        void pp.load();
                                    }}
                                />
                            </>
                        )}

                        {sensitive && activeTab === "is" && (
                            <WorkSection profile={profile} {...pp.editProps("work", canEdit)} />
                        )}

                        {sensitive && activeTab === "ozluk" && (
                            <IdentitySection
                                userId={userId}
                                profile={profile}
                                {...pp.editProps("identity", canEdit)}
                            />
                        )}

                        {sensitive && activeTab === "aile" && (
                            <FamilySection
                                userId={userId}
                                items={sensitive.dependents}
                                canEdit={canEdit}
                                onChange={(dependents) =>
                                    pp.setProfile((p) =>
                                        p && p.sensitive
                                            ? { ...p, sensitive: { ...p.sensitive, dependents } }
                                            : p,
                                    )
                                }
                                onNotify={notify}
                            />
                        )}

                        {sensitive && activeTab === "acil" && (
                            <EmergencySection
                                userId={userId}
                                items={sensitive.emergencyContacts}
                                canEdit={canEdit}
                                onChange={(emergencyContacts) =>
                                    pp.setProfile((p) =>
                                        p && p.sensitive
                                            ? {
                                                ...p,
                                                sensitive: { ...p.sensitive, emergencyContacts },
                                            }
                                            : p,
                                    )
                                }
                                onNotify={notify}
                            />
                        )}

                        {sensitive && activeTab === "izin" && (
                            <LeaveSection userId={userId} canEdit={canEdit} onNotify={notify} />
                        )}

                        {canViewLogs && activeTab === "kayit" && (
                            <LogsSection userId={userId} defaultOpen />
                        )}
                    </div>
                </>
            )}

            {/* Hesap bilgileri: mevcut düzenleme paneli, pencere içinde */}
            {canManageAccount && accountOpen && person && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Hesap bilgileri"
                    className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto p-4 sm:p-10"
                >
                    <button
                        type="button"
                        aria-label="Kapat"
                        onClick={() => setAccountOpen(false)}
                        className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
                    />
                    <div className="relative w-full max-w-md shadow-xl">
                        <PersonFormPanel
                            person={person}
                            currentUserId={user.id}
                            teams={teamOptions}
                            onCancel={() => setAccountOpen(false)}
                            onDone={async (message) => {
                                setAccountOpen(false);
                                notify({ kind: "success", title: message });
                                await loadPerson();
                            }}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Parçalar                                                            */
/* ------------------------------------------------------------------ */

const actionClass =
    "inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function TabBar({
    tabs,
    active,
    onSelect,
    counts,
}: {
    tabs: typeof TABS;
    active: TabId;
    onSelect: (id: TabId) => void;
    counts: Partial<Record<TabId, number>>;
}) {
    const refs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

    function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
        const i = tabs.findIndex((t) => t.id === active);
        let next = -1;
        if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
        else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = tabs.length - 1;
        if (next < 0) return;
        e.preventDefault();
        const id = tabs[next].id;
        onSelect(id);
        refs.current[id]?.focus();
    }

    return (
        <div
            role="tablist"
            aria-label="Kişi kartı bölümleri"
            onKeyDown={onKeyDown}
            className="-mb-px flex gap-0.5 overflow-x-auto [scrollbar-width:none]"
        >
            {tabs.map((t) => {
                const isActive = active === t.id;
                const count = counts[t.id];
                const Icon = t.icon;
                return (
                    <button
                        key={t.id}
                        ref={(el) => {
                            refs.current[t.id] = el;
                        }}
                        id={`tab-${t.id}`}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-controls={`panel-${t.id}`}
                        tabIndex={isActive ? 0 : -1}
                        onClick={() => onSelect(t.id)}
                        className={cn(
                            "group my-1 inline-flex shrink-0 items-center gap-2 rounded-lg border-b-[3px] px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            isActive
                                ? "border-teal-600 bg-teal-500/10 font-semibold text-teal-900 shadow-sm dark:text-teal-100"
                                : "border-transparent font-medium text-muted-foreground hover:bg-secondary hover:text-foreground",
                        )}
                    >
                        <span
                            className={cn(
                                "flex size-6 shrink-0 items-center justify-center rounded-md transition-colors",
                                isActive
                                    ? "bg-teal-600 text-white"
                                    : "text-subtle group-hover:text-foreground",
                            )}
                        >
                            <Icon className="size-3.5" aria-hidden />
                        </span>
                        <span className="whitespace-nowrap">{t.label}</span>
                        {count !== undefined && count > 0 && (
                            <span
                                className={cn(
                                    "rounded-full px-1.5 text-[11px] font-medium leading-[18px] tabular-nums",
                                    isActive
                                        ? "bg-teal-600 text-white"
                                        : "bg-secondary text-muted-foreground",
                                )}
                            >
                                {count}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

function SectionHeading({
    icon: Icon,
    title,
    description,
}: {
    icon: IconType;
    title: string;
    description: string;
}) {
    // Sade başlık: hangi sekmede olunduğunu sekme çubuğu gösteriyor
    return (
        <div className="flex items-center gap-2.5 px-0.5">
            <Icon className="size-4 shrink-0 text-subtle" aria-hidden />
            <h2 className="text-sm font-semibold">{title}</h2>
            <span aria-hidden className="text-subtle">
                ·
            </span>
            <p className="truncate text-[13px] text-muted-foreground">{description}</p>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Bildirim kutuları (Kişiler ekranındakiyle aynı görünüm)             */
/* ------------------------------------------------------------------ */

function Toaster({
    toasts,
    onDismiss,
}: {
    toasts: Toast[];
    onDismiss: (id: number) => void;
}) {
    return (
        <div
            aria-live="polite"
            className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(380px,calc(100vw-32px))] flex-col gap-2.5"
        >
            {toasts.map((toast) => (
                <div
                    key={toast.id}
                    role={toast.kind === "error" ? "alert" : "status"}
                    className={cn(
                        "pointer-events-auto flex items-start gap-3 rounded-lg border border-l-4 border-border bg-popover p-4 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2",
                        toast.kind === "success"
                            ? "border-l-emerald-600 dark:border-l-emerald-400"
                            : "border-l-red-600 dark:border-l-red-400",
                    )}
                >
                    {toast.kind === "success" ? (
                        <CircleCheck
                            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-hidden
                        />
                    ) : (
                        <CircleAlert
                            className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400"
                            aria-hidden
                        />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="font-semibold">{toast.title}</p>
                        {toast.description && (
                            <p className="text-[13px] leading-normal text-muted-foreground">
                                {toast.description}
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={() => onDismiss(toast.id)}
                        aria-label="Bildirimi kapat"
                        className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    >
                        <X className="size-4" aria-hidden />
                    </button>
                </div>
            ))}
        </div>
    );
}