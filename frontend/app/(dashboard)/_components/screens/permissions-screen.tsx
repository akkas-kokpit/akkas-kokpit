"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, Eye, Loader2 } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Toaster, useToasts } from "@/components/toaster";
import {
  fetchRoles,
  effectiveRoleIds,
  fetchUserAccess,
  type Role,
  type UserAccess,
} from "@/lib/role-permissions";
import { fetchTeams, type Team } from "@/lib/teams";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../_lib/permissions";
import { useTrainingTab } from "../training/training-context";
import { PermissionHistory } from "./permissions/permission-history";
import { PermissionMatrix } from "./permissions/permission-matrix";
import { RoleEditor } from "./permissions/role-editor";
import { TeamEditor } from "./permissions/team-editor";
import { UserRoles } from "./permissions/user-roles";

type Tab = "matrix" | "roles" | "users" | "teams" | "history";

const TABS: { value: Tab; label: string }[] = [
  { value: "matrix", label: "Yetki matrisi" },
  { value: "roles", label: "Roller" },
  { value: "users", label: "Kullanıcı rolleri" },
  { value: "teams", label: "Ekipler" },
  { value: "history", label: "Geçmiş" },
];

export function PermissionsScreen() {
  const user = useSessionUser();
  const { toasts, showToast, dismissToast } = useToasts();
  /** false: "Yetkilendirme sayfasını görüntüle" izniyle gelmiş, hiçbir şeyi değiştiremez */
  const canManage = hasPermission(user, "permissions:manage");

  const [tab, setTab] = useState<Tab>("matrix");
  // "Nasıl kullanılır?" açık sekmenin videosunu açsın
  useTrainingTab(TABS.find((item) => item.value === tab)?.label);
  /** Matristen bir kişiye tıklanınca Kullanıcı rolleri o kişiyle açılır */
  const [focusPersonId, setFocusPersonId] = useState<number | null>(null);
  /** Açık sekmede kaydedilmemiş değişiklik var mı */
  const [isDirty, setIsDirty] = useState(false);

  // Sekme değiştirirken: Roller, Kullanıcı rolleri ve Ekipler'deki uyarının aynısı
  function changeTab(next: Tab, personId: number | null = null) {
    if (next === tab) return;
    if (isDirty) {
      showToast({
        kind: "confirm",
        title: "Kaydetmediğin değişiklikler var",
        description: "Bu sekmede yaptığın değişiklikleri henüz kaydetmedin. Başka sekmeye geçersen kaydedilmeden silinir.",
        actionLabel: "Kaydetmeden geç",
        cancelLabel: "Kal, kaydedeceğim",
        danger: true,
        onAction: () => {
          setIsDirty(false);
          setFocusPersonId(personId);
          setTab(next);
        },
      });
      return;
    }
    setFocusPersonId(personId);
    setTab(next);
  }

  // Kaydedilmemiş değişiklik varken sayfa kapatılır / yenilenirse tarayıcı uyarır
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [people, setPeople] = useState<UserAccess[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextRoles, nextPeople, nextTeams] = await Promise.all([
        fetchRoles(),
        fetchUserAccess(),
        fetchTeams(),
      ]);
      setRoles(nextRoles);
      setPeople(nextPeople);
      setTeams(nextTeams);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Yetkiler yüklenemedi.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [setRoles, setPeople, setTeams]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Başka sekmeden (ör. Kişiler'de birini pasife aldıktan sonra) dönünce
  // ekipler ve kişiler yeniden yüklenir. Kaydedilmemiş değişiklik varsa dokunulmaz.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && !isDirty) void load();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, isDirty]);

  // İşten ayrılmış (pasif) kişiler Kullanıcı rolleri ve Yetki matrisinde hiç
  // görünmez. Ekipler sekmesi tam listeyi alır (pasif yöneticiyi tanıması için).
  const activePeople = useMemo(() => people.filter((p) => p.isActive), [people]);

  // Ekranı kullanan kişinin rolleri: Admin rolünü yalnız Admin düzenler
  const me = people.find((p) => p.id === user.id);
  // Ekibinden gelen roller de "kendi rolü": "Yetki ver" iznini kaldıramaz
  const myRoleIds = me ? effectiveRoleIds(me) : [];
  const iAmAdmin = roles.some((r) => r.isSystem && myRoleIds.includes(r.id));

  return (
    <div
      className={cn(
        // Bilgisayarda bütün sekmeler tek ekran: listeler ve formlar kendi içinde kayar
        "person-card-scale page-fit flex min-w-0 flex-col gap-2 sm:gap-3 lg:gap-2",
        // Yetki matrisi tablette de tek ekrana sığar (bilgisayarda yüksekliği page-fit verir).
        // 145px = üst çubuk (80px + 1px çizgi) + sayfanın üst ve alt boşluğu (2 × 32px)
        tab === "matrix" && "md:max-lg:h-[calc(100dvh-145px)]",
      )}
    >
      {/* Başlık: dar ekranda sekmeler alta iner, tam genişlik olur */}
      {/* Başlık tek satır: açıklama yalnız Yetki matrisi dışındaki sekmelerde (matriste tabloya yer kalsın) */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5 lg:flex-row lg:items-baseline lg:gap-2">
          <h1 className="text-lg font-semibold tracking-tight sm:text-xl md:text-[18px]">
            Yetkilendirme
          </h1>
          <p
            className={cn(
              "hidden min-w-0 text-sm text-muted-foreground lg:truncate",
              tab !== "matrix" && "sm:block",
            )}
          >
            {tab === "matrix"
              ? "Kimin hangi yetkisi var, tek tabloda: satırlar izinler, sütunlar roller ya da kişiler."
              : tab === "roles"
              ? "Rolleri ve her rolün hangi sayfaları göreceğini belirle."
              : tab === "users"
                ? "Kişiye bir veya birden fazla rol ver; gerekirse rolünde olmayan bir izni sadece ona aç."
                : tab === "history"
                ? "Kim, ne zaman, kimin yetkisini değiştirdi."
                : "Ekip kur, yöneticisini seç. Üyelerin günlük raporu yöneticiye hazır gider."}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Yetkilendirme görünümü"
          className="flex w-full overflow-x-auto rounded-lg border border-border bg-popover p-1 sm:w-auto"
        >
          {/* Geçmişi yalnız yetki verebilenler görür (sunucuda da böyle) */}
          {TABS.filter((item) => item.value !== "history" || canManage).map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => changeTab(item.value)}
              className={cn(
                "h-8 flex-1 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors sm:flex-none",
                tab === item.value
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {!canManage && (
        <p className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-secondary/60 px-3 py-1.5 text-xs text-muted-foreground">
          <Eye className="size-3.5 shrink-0" aria-hidden />
          <span>
            <b className="font-semibold text-foreground">Yalnız görüntüleme.</b> Rolleri, izinleri ve
            ekipleri görebilirsin; değiştirmek için &quot;Yetki ver&quot; izni gerekir.
          </span>
        </p>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{loadError}</span>
        </div>
      )}

      {isLoading ? (
        <div className="flex min-h-[280px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin" aria-hidden />
          Yetkiler yükleniyor...
        </div>
      ) : loadError ? null : tab === "matrix" ? (
        <PermissionMatrix
          roles={roles}
          people={activePeople}
          myRoleIds={myRoleIds}
          canManage={canManage}
          onRolesChange={setRoles}
          onEditPerson={(personId) => changeTab("users", personId)}
          showToast={showToast}
          onDirtyChange={setIsDirty}
          currentUserId={user.id}
          onPeopleChange={(updated) =>
            setPeople((list) => list.map((p) => updated.find((u) => u.id === p.id) ?? p))
          }
        />
      ) : tab === "roles" ? (
        <RoleEditor
          roles={roles}
          onRolesChange={setRoles}
          myRoleIds={myRoleIds}
          canManage={canManage}
          showToast={showToast}
          onDirtyChange={setIsDirty}
        />
      ) : tab === "teams" ? (
        <TeamEditor
          teams={teams}
          canManage={canManage}
          people={people}
          roles={roles}
          onTeamsChange={setTeams}
          onAccessChanged={() => {
            // Ekip rolleri ve yöneticinin rapor okuma izni kişilerin yetkisini değiştirir
            void fetchUserAccess().then(setPeople).catch(() => {});
            void fetchRoles().then(setRoles).catch(() => {});
          }}
          showToast={showToast}
          onDirtyChange={setIsDirty}
        />
      ) : tab === "history" ? (
        <PermissionHistory people={people} />
      ) : (
        <UserRoles
          people={activePeople}
          roles={roles}
          currentUserId={user.id}
          iAmAdmin={iAmAdmin}
          canManage={canManage}
          onPersonUpdated={(updated) => {
            setPeople((list) =>
              list.map((p) => (p.id === updated.id ? updated : p)),
            );
            // Rollerdeki kişi sayıları değişmiş olabilir
            void fetchRoles().then(setRoles).catch(() => { });
          }}
          onEditRoles={() => changeTab("roles")}
          showToast={showToast}
          onDirtyChange={setIsDirty}
          initialPersonId={focusPersonId}
        />
      )}
    </div>
  );
}
