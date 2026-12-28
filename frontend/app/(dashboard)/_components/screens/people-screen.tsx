"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Check,
  CircleAlert,
  CircleCheck,
  Filter,
  IdCard,
  KeyRound,
  Loader2,
  Pencil,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { useSessionUser } from "@/components/auth/route-guard";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  fetchUsers,
  fullName,
  resetUserPassword,
  ROLE_LABELS,
  updateUser,
  type Person,
  type PersonTeam,
} from "@/lib/users";
import { WORK_TYPE_LABELS, type WorkType } from "@/lib/personnel";
import { hasPermission } from "../../_lib/permissions";
import { PersonFormPanel } from "./people/person-form-panel";
import { formatPhone } from "@/lib/phone";
type StatusFilter = "active" | "inactive";
/** "all": hepsi; diğerleri kişi kartındaki çalışma şekli */
type WorkTypeFilter = "all" | WorkType;
/** "all": tüm ekipler, "none": ekibi olmayanlar, sayı: ekip id */
type TeamFilter = "all" | "none" | number;
type Panel = { mode: "create" } | { mode: "edit"; personId: number } | null;
type Toast = {
  id: number;
  kind: "success" | "error" | "confirm";
  title: string;
  description?: string;
  actionLabel?: string;
  danger?: boolean;
  onAction?: () => void;
};
type ToastInput = Omit<Toast, "id">;
const TOAST_DURATION = 4000;
const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Aktif" },
  { value: "inactive", label: "Pasif" },
];
const WORK_TYPE_FILTERS: { value: WorkTypeFilter; label: string }[] = [
  { value: "all", label: "Tümü" },
  ...(Object.keys(WORK_TYPE_LABELS) as WorkType[]).map((value) => ({
    value,
    label: WORK_TYPE_LABELS[value],
  })),
];
/** Çalışma şekli etiket renkleri: soluk tonlar, türler bir bakışta ayırt edilsin */
const WORK_TYPE_TAG_CLASS: Record<WorkType, string> = {
  FULL_TIME:
    "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200",
  PART_TIME:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200",
  CONSULTANT:
    "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800/60 dark:bg-violet-950/40 dark:text-violet-200",
};

/** Adın yanındaki küçük etiket (dar ekran): sadece tam zamanlı dışındakiler (çoğunluk tam zamanlı) */
function WorkTypeTag({ workType }: { workType: WorkType | null | undefined }) {
  if (!workType || workType === "FULL_TIME") return null;
  return (
    <span
      className={cn(
        "w-fit shrink-0 rounded border px-1 text-[10px] leading-4",
        WORK_TYPE_TAG_CLASS[workType],
      )}
    >
      {WORK_TYPE_LABELS[workType]}
    </span>
  );
}
function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

export function PeopleScreen() {
  const user = useSessionUser();
  const router = useRouter();
  const pathname = usePathname();
  const profileHref = (id: number) => `${pathname.replace(/\/$/, "")}/${id}`;
  const canManage = hasPermission(user, "people:manage");
  const canViewProfile = hasPermission(user, "people:profile:view");
  const canResetPassword = hasPermission(user, "people:password:reset");
  const [people, setPeople] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("active");
  const [teamFilter, setTeamFilter] = useState<TeamFilter>("all");
  const [workTypeFilter, setWorkTypeFilter] = useState<WorkTypeFilter>("all");
  const [panel, setPanel] = useState<Panel>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const [busy, setBusy] = useState<{
    id: number;
    action: "toggle" | "reset";
  } | null>(null);
  const load = useCallback(async () => {
    try {
      setPeople(await fetchUsers());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Kişiler yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const activeCount = people.filter((p) => p.isActive).length;
  /** Filtre seçenekleri: kişilerde geçen ekipler, ada göre sıralı */
  const teamOptions = useMemo(() => {
    const byId = new Map<number, string>();
    for (const person of people) {
      for (const team of person.teams ?? []) byId.set(team.id, team.name);
    }
    return [...byId]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr-TR"));
  }, [people]);
  const filtered = useMemo(() => {
    const query = toSearchText(search);
    return people.filter((person) => {
      if (person.isActive !== (filter === "active")) return false;
      if (workTypeFilter !== "all" && person.workType !== workTypeFilter) return false;
      const teams = person.teams ?? [];
      if (teamFilter === "none" && teams.length > 0) return false;
      if (typeof teamFilter === "number" && !teams.some((t) => t.id === teamFilter)) {
        return false;
      }
      if (!query) return true;
      return [
        fullName(person),
        person.email,
        person.phone ?? "",
        ...(person.teams ?? []).map((t) => t.name),
      ].some((text) => toSearchText(text).includes(query));
    });
  }, [people, search, filter, teamFilter, workTypeFilter]);
  const emptyMessage =
    people.length === 0
      ? "Henüz kişi eklenmedi."
      : search.trim()
        ? "Aramaya uygun kişi bulunamadı."
        : workTypeFilter !== "all"
          ? `Çalışma şekli "${WORK_TYPE_LABELS[workTypeFilter]}" olan ${filter === "active" ? "aktif" : "pasif"} kişi yok.`
          : teamFilter !== "all"
            ? "Seçilen ekipte kişi yok."
            : filter === "active"
              ? "Aktif kişi yok."
              : "Pasif kişi yok.";
  const selected =
    panel?.mode === "edit"
      ? people.find((p) => p.id === panel.personId)
      : undefined;
  const columnCount = 7;
  /** Güncelleme yanıtında ekipler gelmez; listedeki ekipler korunur. */
  function mergePerson(updated: Person) {
    setPeople((list) =>
      list.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
    );
  }
  function dismissToast(id: number) {
    setToasts((list) => list.filter((t) => t.id !== id));
  }
  function showToast(input: ToastInput) {
    const id = ++toastId.current;
    setToasts((list) => [
      // Aynı anda tek onay toast'ı olsun
      ...list.filter(
        (t) => !(input.kind === "confirm" && t.kind === "confirm"),
      ),
      { ...input, id },
    ]);
    if (input.kind !== "confirm") {
      setTimeout(() => dismissToast(id), TOAST_DURATION);
    }
  }
  async function handleDone(message: string) {
    showToast({ kind: "success", title: message });
    setPanel(null);
    await load();
  }
  function openPanel(next: Panel) {
    setPanel(next);
  }
  function handleToggleActive(person: Person) {
    if (person.isActive) {
      showToast({
        kind: "confirm",
        title: `${fullName(person)} pasife alınsın mı?`,
        description: "Sisteme giriş yapamayacak ve açık oturumları kapanacak.",
        actionLabel: "Pasife al",
        danger: true,
        onAction: () => void applyActive(person, false),
      });
      return;
    }
    void applyActive(person, true);
  }
  async function applyActive(person: Person, next: boolean) {
    setBusy({ id: person.id, action: "toggle" });
    // İyimser güncelleme
    setPeople((list) =>
      list.map((p) => (p.id === person.id ? { ...p, isActive: next } : p)),
    );
    try {
      const updated = await updateUser(person.id, { isActive: next });
      mergePerson(updated);
      showToast({
        kind: "success",
        title: `${fullName(person)} ${next ? "aktif" : "pasif"} hale getirildi.`,
      });
    } catch (err) {
      setPeople((list) =>
        list.map((p) => (p.id === person.id ? { ...p, isActive: !next } : p)),
      );
      showToast({
        kind: "error",
        title: "Durum güncellenemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  }
  function handleResetPassword(person: Person) {
    showToast({
      kind: "confirm",
      title: `${fullName(person)} için şifre sıfırlansın mı?`,
      description:
        "Şifre başlangıç şifresine dönecek, açık oturumları kapanacak. İlk girişte yeni şifre belirleyecek.",
      actionLabel: "Şifreyi sıfırla",
      onAction: () => void applyResetPassword(person),
    });
  }
  async function applyResetPassword(person: Person) {
    setBusy({ id: person.id, action: "reset" });
    try {
      const updated = await resetUserPassword(person.id);
      mergePerson(updated);
      showToast({
        kind: "success",
        title: `${fullName(person)} şifresi sıfırlandı.`,
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Şifre sıfırlanamadı.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="text-base font-semibold tracking-tight sm:text-lg">Kişiler</h1>
          <p className="truncate text-xs text-muted-foreground tabular-nums">
            {activeCount} aktif · {people.length - activeCount} pasif
          </p>
        </div>
        {canManage && (
          <Button
            onClick={() => openPanel({ mode: "create" })}
            className="h-8 gap-1.5 px-3 text-xs"
          >
            <UserPlus className="size-3.5" aria-hidden />
            Kişi ekle
          </Button>
        )}
      </div>
      <Toaster toasts={toasts} onDismiss={dismissToast} />
      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{loadError}</span>
        </div>
      )}
      <div className="flex flex-wrap items-start gap-3">
        {/* @container: kart/tablo seçimi pencereye değil, listenin gerçek genişliğine göre */}
        <section className="@container flex min-w-0 flex-[999_1_600px] flex-col gap-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <div className="flex h-9 min-w-0 shrink-0 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 focus-within:border-ring sm:h-8 sm:flex-1 sm:min-w-[240px]">
              <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
              <label htmlFor="people-search" className="sr-only">
                Ad, e-posta, telefon veya ekip ara
              </label>
              <input
                id="people-search"
                type="search"
                placeholder="Ad, e-posta, telefon veya ekip ara"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
                className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle sm:text-xs"
              />
            </div>
            <div
              role="group"
              aria-label="Duruma göre filtrele"
              className="flex rounded-lg border border-border bg-popover p-0.5"
            >
              {/* Telefonda iki buton satırı eşit paylaşır */}
              {FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={filter === item.value}
                  onClick={() => {
                    setFilter(item.value);
                  }}
                  className={cn(
                    "h-8 flex-1 rounded-md px-2.5 text-xs transition-colors sm:h-[26px] sm:flex-none",
                    filter === item.value
                      ? "bg-primary font-medium text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div
              role="group"
              aria-label="Çalışma şekline göre filtrele"
              className="flex rounded-lg border border-border bg-popover p-0.5"
            >
              {WORK_TYPE_FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={workTypeFilter === item.value}
                  onClick={() => {
                    setWorkTypeFilter(item.value);
                  }}
                  className={cn(
                    "h-8 flex-1 whitespace-nowrap rounded-md px-2.5 text-xs transition-colors sm:h-[26px] sm:flex-none",
                    workTypeFilter === item.value
                      ? "bg-primary font-medium text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            {/* ============ Dar alan (telefon, tablet, panel açıkken): kart listesi ============ */}
            <ul className="divide-y divide-secondary @4xl:hidden">
              {isLoading ? (
                <li className="flex flex-col items-center px-4 py-10 text-center text-[13px] text-muted-foreground">
                  <Loader2 className="mb-2 size-5 animate-spin" aria-hidden />
                  Kişiler yükleniyor...
                </li>
              ) : filtered.length === 0 ? (
                <li className="px-4 py-10 text-center text-[13px] text-muted-foreground">
                  {emptyMessage}
                </li>
              ) : (
                filtered.map((person) => {
                  const isSelf = person.id === user.id;
                  const rowBusy = busy?.id === person.id ? busy.action : null;
                  return (
                    <li
                      key={person.id}
                      className={cn(
                        "flex flex-col gap-2 px-3 py-2.5",
                        selected?.id === person.id && "bg-secondary",
                      )}
                    >
                      {/* Ad, rol ve işlem butonları */}
                      <div className="flex items-center gap-2.5">
                        <PersonAvatar
                          person={{ ...person, fullName: fullName(person) }}
                          className="size-8 text-[11px]"
                        />
                        <div className="flex min-w-0 flex-1 flex-col">
                          {canViewProfile ? (
                            <Link
                              href={profileHref(person.id)}
                              className={cn(
                                "truncate text-[14px] font-medium leading-5",
                                !person.isActive && "text-muted-foreground",
                              )}
                            >
                              {fullName(person)}
                              {isSelf && (
                                <span className="ml-1.5 text-xs font-normal text-subtle">
                                  (siz)
                                </span>
                              )}
                            </Link>
                          ) : (
                            <span className={cn("truncate text-[14px] font-medium leading-5", !person.isActive && "text-muted-foreground")}>
                              {fullName(person)}
                              {isSelf && <span className="ml-1.5 text-xs font-normal text-subtle">(siz)</span>}
                            </span>
                          )}
                          {(person.role !== "USER" ||
                            (person.workType && person.workType !== "FULL_TIME") ||
                            (person.teams?.length ?? 0) > 0) && (
                              <div className="flex min-w-0 items-center gap-1">
                                <WorkTypeTag workType={person.workType} />
                                {person.role !== "USER" && (
                                  <span className="w-fit shrink-0 rounded border border-border px-1 text-[10px] leading-4 text-subtle">
                                    {ROLE_LABELS[person.role]}
                                  </span>
                                )}
                                {person.teams && person.teams.length > 0 && (
                                  <TeamTags teams={person.teams} max={2} />
                                )}
                              </div>
                            )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {canViewProfile && (<IconAction
                            label="Kişi kartı"
                            onClick={() => router.push(profileHref(person.id))}
                          >
                            <IdCard className="size-3.5" aria-hidden />
                          </IconAction>)}
                          {canResetPassword && (
                            <IconAction
                              label="Şifre sıfırla"
                              onClick={() => handleResetPassword(person)}
                              disabled={isSelf || !person.isActive || busy !== null}
                            >
                              {rowBusy === "reset" ? (
                                <Loader2 className="size-3.5 animate-spin" aria-hidden />
                              ) : (
                                <KeyRound className="size-3.5" aria-hidden />
                              )}
                            </IconAction>

                          )}

                          {canManage && (
                            <IconAction
                              label="Bilgileri düzenle"
                              onClick={() =>
                                openPanel({ mode: "edit", personId: person.id })
                              }
                              active={selected?.id === person.id}
                            >
                              <Pencil className="size-3.5" aria-hidden />
                            </IconAction>

                          )}
                        </div>
                      </div>
                      {/* E-posta ve telefon: dokununca e-posta / arama açılır */}
                      <div className="flex flex-col gap-0.5 pl-[42px] text-[13px] text-muted-foreground @md:flex-row @md:gap-4">
                        <a href={`mailto:${person.email}`} className="truncate">
                          {person.email}
                        </a>
                        {person.phone && (
                          <a
                            href={`tel:${person.phone.replace(/\s+/g, "")}`}
                            className="w-fit tabular-nums"
                          >
                            {formatPhone(person.phone)}
                          </a>
                        )}
                      </div>
                      {/* Durum */}
                      <div className="pl-[42px]">
                        {canManage ? (
                          <div className="flex flex-wrap items-center gap-x-2">
                            <ActiveSwitch
                              checked={person.isActive}
                              pending={rowBusy === "toggle"}
                              disabled={isSelf || busy !== null}
                              title={
                                isSelf ? "Kendi hesabınızı pasife alamazsınız" : undefined
                              }
                              label={`${fullName(person)} aktif`}
                              onChange={() => handleToggleActive(person)}
                            />
                            {person.isActive && person.mustChangePassword && (
                              <span className="text-[11px] leading-4 text-warning">
                                İlk giriş bekleniyor
                              </span>
                            )}
                          </div>
                        ) : (
                          <StatusLabel person={person} />
                        )}
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
            {/* ============ Geniş ekran: tablo ============ */}
            {/* Kaydırma bu kutunun içinde: başlık satırı üstte sabit kalır */}
            <div className="hidden max-h-[calc(100dvh-253px)] min-h-[280px] overflow-auto @4xl:block">
              <table className="w-full table-fixed border-collapse text-xs">
                <thead>
                  <tr className="text-left text-[11px] text-subtle">
                    {/* Başlıklar ve hücreler sola hizalı: başlık, altındaki bilginin
                        başladığı yerden başlar. Durum sabit genişlikte, anahtar +
                        "İlk giriş bekleniyor" tek satıra sığar. */}
                    {/* Ad Soyad kalan genişliği alır; diğer sütunlar sabit pay: aralıklar dengeli kalır */}
                    <Th>Ad Soyad</Th>
                    <Th className="w-[18%]">E-posta</Th>
                    <Th className="w-[120px]">Şirket Cep No</Th>
                    <Th className="w-[14%]">
                      <TeamFilterHeader
                        value={teamFilter}
                        options={teamOptions}
                        onChange={setTeamFilter}
                      />
                    </Th>
                    {/* Dar ekranda gizli: orada adın yanındaki etiket gösterir */}
                    <Th className="hidden w-[100px] @6xl:table-cell">Çalışma şekli</Th>
                    <Th className="w-[184px]">Durum</Th>
                    <Th className={cn("text-right", canManage || canResetPassword ? "w-[104px]" : canViewProfile ? "w-[56px]" : "w-[24px]")}>
                      <span className="sr-only">İşlemler</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <EmptyRow colSpan={columnCount}>
                      <Loader2
                        className="mx-auto mb-2 size-5 animate-spin"
                        aria-hidden
                      />
                      Kişiler yükleniyor...
                    </EmptyRow>
                  ) : filtered.length === 0 ? (
                    <EmptyRow colSpan={columnCount}>
                      {emptyMessage}
                    </EmptyRow>
                  ) : (
                    filtered.map((person) => {
                      const isSelf = person.id === user.id;
                      const rowBusy =
                        busy?.id === person.id ? busy.action : null;
                      return (
                        <tr
                          key={person.id}
                          className={cn(
                            "border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/40",
                            selected?.id === person.id && "bg-secondary",
                          )}
                        >
                          <td className="px-2.5 py-0.5">
                            <div className="flex items-center gap-2">
                              <PersonAvatar
                                person={{ ...person, fullName: fullName(person) }}
                                className="size-5 text-[9px]"
                              />
                              <div className="flex min-w-0 items-center gap-1.5">
                                {canViewProfile ? (
                                  <Link
                                    href={profileHref(person.id)}
                                    className={cn(
                                      "min-w-0 truncate font-medium leading-5 hover:underline",
                                      !person.isActive && "text-muted-foreground",
                                    )}
                                    title={`${fullName(person)}: kişi kartını aç`}
                                  >
                                    {fullName(person)}
                                    {isSelf && (
                                      <span className="ml-1.5 text-xs font-normal text-subtle">
                                        (siz)
                                      </span>
                                    )}
                                  </Link>
                                ) : (
                                  <span className={cn("min-w-0 truncate font-medium leading-5", !person.isActive && "text-muted-foreground")}>
                                    {fullName(person)}
                                    {isSelf && <span className="ml-1.5 text-xs font-normal text-subtle">(siz)</span>}
                                  </span>
                                )}
                                <span className="contents @6xl:hidden">
                                  <WorkTypeTag workType={person.workType} />
                                </span>
                                {person.role !== "USER" && (
                                  <span className="shrink-0 rounded border border-border px-1 text-[10px] leading-4 text-subtle">
                                    {ROLE_LABELS[person.role]}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-2.5 py-0.5 text-muted-foreground">
                            <a
                              href={`mailto:${person.email}`}
                              title={person.email}
                              className="block truncate hover:text-foreground"
                            >
                              {person.email}
                            </a>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-0.5 tabular-nums">
                            {person.phone ? (
                              <a
                                href={`tel:${person.phone.replace(/\s+/g, "")}`}
                                className="hover:text-foreground"
                              >
                                {formatPhone(person.phone)}
                              </a>
                            ) : (
                              <span className="text-subtle">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-0.5">
                            {person.teams && person.teams.length > 0 ? (
                              <TeamTags teams={person.teams} max={2} />
                            ) : (
                              <span className="text-subtle">—</span>
                            )}
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-0.5 @6xl:table-cell">
                            {person.workType ? (
                              <span
                                className={cn(
                                  "rounded border px-1 text-[10px] font-medium leading-4",
                                  WORK_TYPE_TAG_CLASS[person.workType],
                                )}
                              >
                                {WORK_TYPE_LABELS[person.workType]}
                              </span>
                            ) : (
                              <span className="text-subtle" title="Kişi kartında çalışma şekli girilmemiş">
                                —
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-0.5">
                            {canManage ? (
                              <div className="flex flex-nowrap items-center gap-x-2">
                                <ActiveSwitch
                                  checked={person.isActive}
                                  pending={rowBusy === "toggle"}
                                  disabled={isSelf || busy !== null}
                                  title={
                                    isSelf
                                      ? "Kendi hesabınızı pasife alamazsınız"
                                      : undefined
                                  }
                                  label={`${fullName(person)} aktif`}
                                  onChange={() => handleToggleActive(person)}
                                />
                                {person.isActive &&
                                  person.mustChangePassword && (
                                    <span className="whitespace-nowrap text-[11px] leading-4 text-warning">
                                      İlk giriş bekleniyor
                                    </span>
                                  )}
                              </div>
                            ) : (
                              <StatusLabel person={person} />
                            )}
                          </td>
                          <td className="px-2.5 py-0.5">
                            <div className="flex items-center justify-end gap-1.5">
                              {canViewProfile && (<IconAction
                                label="Kişi kartı"
                                onClick={() => router.push(profileHref(person.id))}
                              >
                                <IdCard className="size-3.5" aria-hidden />
                              </IconAction>)}
                              {canResetPassword && (
                                <IconAction
                                  label="Şifre sıfırla"
                                  onClick={() => handleResetPassword(person)}
                                  disabled={
                                    isSelf || !person.isActive || busy !== null
                                  }
                                >
                                  {rowBusy === "reset" ? (
                                    <Loader2
                                      className="size-3.5 animate-spin"
                                      aria-hidden
                                    />
                                  ) : (
                                    <KeyRound className="size-3.5" aria-hidden />
                                  )}
                                </IconAction>

                              )}

                              {canManage && (
                                <IconAction
                                  label="Bilgileri düzenle"
                                  onClick={() =>
                                    openPanel({
                                      mode: "edit",
                                      personId: person.id,
                                    })
                                  }
                                  active={selected?.id === person.id}
                                >
                                  <Pencil className="size-3.5" aria-hidden />
                                </IconAction>

                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {/* Sayfalama yok: tüm kişiler listede, aşağı kaydırdıkça görünür */}
            {!isLoading && filtered.length > 0 && (
              <p className="border-t border-border px-2.5 py-1 text-[11px] text-muted-foreground tabular-nums">
                {filtered.length === people.length
                  ? `${people.length} kişi`
                  : `${filtered.length} / ${people.length} kişi`}
              </p>
            )}
          </div>
        </section>
        {canManage && panel && (
          // Telefonda ve tablette tam ekran açılır; geniş ekranda listenin yanında durur
          <aside className="person-card-scale fixed inset-0 z-40 overflow-y-auto bg-background p-3 sm:p-6 lg:sticky lg:inset-auto lg:top-6 lg:z-auto lg:min-w-0 lg:flex-[1_1_320px] lg:overflow-visible lg:bg-transparent lg:p-0">
            <PersonFormPanel
              key={panel.mode === "edit" ? panel.personId : "create"}
              person={selected ?? null}
              currentUserId={user.id}
              teams={teamOptions}
              onCancel={() => setPanel(null)}
              onDone={handleDone}
              canEditWorkType={hasPermission(user, "people:profile:edit")}
            />
          </aside>
        )}
      </div>
    </div>
  );
}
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
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-popover p-4 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2"
        >
          {toast.kind === "success" && (
            <CircleCheck
              className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden
            />
          )}
          {toast.kind === "error" && (
            <CircleAlert
              className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400"
              aria-hidden
            />
          )}
          {toast.kind === "confirm" && (
            <CircleAlert
              className={cn(
                "mt-0.5 size-4 shrink-0",
                toast.danger
                  ? "text-red-600 dark:text-red-400"
                  : "text-warning",
              )}
              aria-hidden
            />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="font-medium">{toast.title}</p>
            {toast.description && (
              <p className="text-[13px] leading-normal text-muted-foreground">
                {toast.description}
              </p>
            )}
            {toast.kind === "confirm" && (
              <div className="mt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onDismiss(toast.id)}
                  className="h-8"
                >
                  Vazgeç
                </Button>
                <Button
                  type="button"
                  size="sm"
                  autoFocus
                  onClick={() => {
                    onDismiss(toast.id);
                    toast.onAction?.();
                  }}
                  className={cn(
                    "h-8 font-semibold",
                    toast.danger &&
                    "bg-red-600 text-white hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-600",
                  )}
                >
                  {toast.actionLabel ?? "Onayla"}
                </Button>
              </div>
            )}
          </div>
          {toast.kind !== "confirm" && (
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Bildirimi kapat"
              className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
function Th({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        // Sabit başlık: kaydırırken satırların üstünde kalır.
        // Alt çizgi gölgeyle verildi, çünkü sticky hücrede border kayıp gidiyor.
        "sticky top-0 z-10 bg-card px-2.5 py-1 font-medium shadow-[inset_0_-1px_0_var(--border)]",
        className,
      )}
    >
      {children}
    </th>
  );
}
function EmptyRow({
  colSpan,
  children,
}: {
  colSpan: number;
  children: React.ReactNode;
}) {
  return (
    <tr>
      <td
        colSpan={colSpan}
        className="px-3.5 py-10 text-center text-muted-foreground"
      >
        {children}
      </td>
    </tr>
  );
}
function ActiveSwitch({
  checked,
  pending,
  disabled,
  label,
  title,
  onChange,
}: {
  checked: boolean;
  pending: boolean;
  disabled: boolean;
  label: string;
  title?: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onChange}
      className="group inline-flex w-fit items-center gap-2 disabled:cursor-not-allowed"
    >
      <span
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 @4xl:h-4 @4xl:w-7 items-center rounded-full border transition-colors",
          checked
            ? "border-emerald-600 bg-emerald-500"
            : "border-red-600 bg-red-500",
          "group-disabled:opacity-50",
          "group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2",
        )}
      >
        <span
          className={cn(
            "inline-block size-3.5 rounded-full @4xl:size-3 bg-white dark:bg-card shadow-sm transition-transform",
            checked ? "translate-x-[18px] @4xl:translate-x-[13px]" : "translate-x-[2px] @4xl:translate-x-px",
          )}
        />
      </span>
      <span
        className={cn(
          "text-xs font-medium @4xl:text-[11px]",
          pending
            ? "text-muted-foreground"
            : checked
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-red-600 dark:text-red-400",
        )}
      >
        {pending ? "Kaydediliyor…" : checked ? "Aktif" : "Pasif"}
      </span>
    </button>
  );
}
function IconAction({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="group/tip relative">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        className={cn(
          // Açık turkuaz kare, koyu petrol ikon; üzerine gelince sidebar rengine döner
          "flex size-7 items-center justify-center rounded-md border border-accent @4xl:size-6 bg-accent/50 text-primary transition-colors",
          "hover:border-primary hover:bg-primary hover:text-primary-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "disabled:pointer-events-none disabled:border-transparent disabled:bg-secondary disabled:text-subtle disabled:opacity-60",
          active && "border-primary bg-primary text-primary-foreground",
        )}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute right-0 top-full z-20 mt-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[11px] font-medium text-background opacity-0 shadow-md transition-opacity",
          "group-hover/tip:opacity-100 group-focus-within/tip:opacity-100",
        )}
      >
        {label}
      </span>
    </div>
  );
}
/**
 * "Ekip" sütun başlığı + filtre ikonu. Liste, tablonun kaydırma kutusuna
 * takılmasın diye sayfanın üstünde (portal) açılır.
 */
function TeamFilterHeader({
  value,
  options,
  onChange,
}: {
  value: TeamFilter;
  options: { id: number; name: string }[];
  onChange: (value: TeamFilter) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = value !== "all";
  const selectedLabel =
    value === "all"
      ? null
      : value === "none"
        ? "Ekibi olmayanlar"
        : options.find((o) => o.id === value)?.name ?? null;
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const width = 220;
    setPos({
      top: rect.bottom + 6,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    });
  }, [open]);
  // Dışarı tıklayınca, Esc'e basınca ya da sayfa kayınca kapanır
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    function onScroll(event: Event) {
      if (menuRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);
  function choose(next: TeamFilter) {
    onChange(next);
    setOpen(false);
  }
  const items: { value: TeamFilter; label: string }[] = [
    { value: "all", label: "Tüm ekipler" },
    ...options.map((o) => ({ value: o.id as TeamFilter, label: o.name })),
    { value: "none", label: "Ekibi olmayanlar" },
  ];
  return (
    <div className="flex min-w-0 items-center gap-1">
      <span className="shrink-0">Ekip</span>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={selectedLabel ? `Ekip filtresi: ${selectedLabel}` : "Ekibe göre filtrele"}
        title={selectedLabel ? `Filtre: ${selectedLabel}` : "Ekibe göre filtrele"}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-5 shrink-0 items-center gap-1 rounded px-1 transition-colors",
          active
            ? "bg-primary text-primary-foreground"
            : "text-subtle hover:bg-secondary hover:text-foreground",
        )}
      >
        <Filter className={cn("size-3", active && "fill-current")} aria-hidden />
      </button>
      {selectedLabel && (
        <span className="min-w-0 truncate text-[11px] font-medium text-foreground">
          {selectedLabel}
        </span>
      )}
      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Ekip seç"
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 max-h-[min(360px,calc(100dvh-120px))] w-[220px] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-[13px] shadow-lg"
          >
            {items.map((item, index) => {
              const selected = item.value === value;
              const divider = index === 1 || item.value === "none";
              return (
                <button
                  key={String(item.value)}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => choose(item.value)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-secondary",
                    selected && "font-medium",
                    divider && "mt-1 border-t border-border pt-2",
                  )}
                >
                  <Check
                    className={cn("size-3.5 shrink-0", selected ? "text-ring" : "invisible")}
                    aria-hidden
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
/**
 * Ekip etiketleri. Kişinin yönettiği ekip koyu renkte gösterilir.
 * max verilirse fazlası "+2" gibi tek etikette toplanır, üzerine gelince
 * hepsi görünür (tablo satırları tek sırada kalsın diye).
 */
function TeamTags({
  teams,
  max,
}: {
  teams: PersonTeam[];
  max?: number;
}) {
  const shown = max ? teams.slice(0, max) : teams;
  const hidden = teams.length - shown.length;
  const all = teams
    .map((t) => (t.isManager ? `${t.name} (yönetici)` : t.name))
    .join(", ");
  // Tek satır: etiketler alt satıra kaymaz, sığmayan ad "..." ile kısalır.
  // Yükseklik rol etiketiyle aynı (16px), satır yüksekliğini artırmaz.
  return (
    <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden" title={all}>
      {shown.map((t) => (
        <span
          key={t.id}
          className={cn(
            "min-w-0 truncate rounded border px-1 text-[10px] font-medium leading-4",
            t.isManager
              ? "border-primary bg-primary text-primary-foreground"
              : "border-accent bg-accent/50 text-primary",
          )}
        >
          {t.name}
        </span>
      ))}
      {hidden > 0 && (
        <span className="shrink-0 rounded border border-border px-1 text-[10px] leading-4 text-subtle">
          +{hidden}
        </span>
      )}
    </div>
  );
}
function StatusLabel({ person }: { person: Person }) {
  if (!person.isActive) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
        <span className="size-2 rounded-full bg-red-500" aria-hidden />
        Pasif
      </span>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
        Aktif
      </span>
      {person.mustChangePassword && (
        <span className="whitespace-nowrap text-[11px] leading-4 text-warning">
          İlk giriş bekleniyor
        </span>
      )}
    </div>
  );
}
