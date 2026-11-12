"use client";

import { useCallback, useEffect, useState } from "react";
import { CircleAlert, Loader2 } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Toaster, useToasts } from "@/components/toaster";
import {
  fetchRoles,
  fetchUserAccess,
  type Role,
  type UserAccess,
} from "@/lib/role-permissions";
import { fetchTeams, type Team } from "@/lib/teams";
import { cn } from "@/lib/utils";

import { RoleEditor } from "./permissions/role-editor";
import { TeamEditor } from "./permissions/team-editor";
import { UserRoles } from "./permissions/user-roles";

type Tab = "roles" | "users" | "teams";

const TABS: { value: Tab; label: string }[] = [
  { value: "roles", label: "Roller" },
  { value: "users", label: "Kullanıcı rolleri" },
  { value: "teams", label: "Ekipler" },
];

export function PermissionsScreen() {
  const user = useSessionUser();
  const { toasts, showToast, dismissToast } = useToasts();

  const [tab, setTab] = useState<Tab>("roles");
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
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Ekranı kullanan kişinin rolleri: kendi rolünü / Admin'i düzenleyemez
  const me = people.find((p) => p.id === user.id);
  const myRoleIds = me?.roleIds ?? [];
  const iAmAdmin = roles.some((r) => r.isSystem && myRoleIds.includes(r.id));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight">
            Yetkilendirme
          </h1>
          <p className="text-sm text-muted-foreground">
            {tab === "roles"
              ? "Rolleri ve her rolün hangi sayfaları göreceğini belirle."
              : tab === "users"
                ? "Kişiye bir veya birden fazla rol ver; gerekirse rolünde olmayan bir izni sadece ona aç."
                : "Ekip kur, yöneticisini seç. Üyelerin günlük raporu yöneticiye hazır gider."}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Yetkilendirme görünümü"
          className="flex rounded-lg border border-border bg-popover p-1"
        >
          {TABS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => setTab(item.value)}
              className={cn(
                "h-8 rounded-md px-3 text-[13px] transition-colors",
                tab === item.value
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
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

      {isLoading ? (
        <div className="flex min-h-[280px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin" aria-hidden />
          Yetkiler yükleniyor...
        </div>
      ) : loadError ? null : tab === "roles" ? (
        <RoleEditor
          roles={roles}
          onRolesChange={setRoles}
          myRoleIds={myRoleIds}
          showToast={showToast}
        />
      ) : tab === "teams" ? (
        <TeamEditor
          teams={teams}
          people={people}
          onTeamsChange={setTeams}
          onAccessChanged={() => {
            // Yöneticiye rapor okuma izni verilmiş olabilir
            void fetchUserAccess().then(setPeople).catch(() => {});
          }}
          showToast={showToast}
        />
      ) : (
        <UserRoles
          people={people}
          roles={roles}
          currentUserId={user.id}
          iAmAdmin={iAmAdmin}
          onPersonUpdated={(updated) => {
            setPeople((list) =>
              list.map((p) => (p.id === updated.id ? updated : p)),
            );
            // Rollerdeki kişi sayıları değişmiş olabilir
            void fetchRoles().then(setRoles).catch(() => { });
          }}
          onEditRoles={() => setTab("roles")}
          showToast={showToast}
        />
      )}
    </div>
  );
}