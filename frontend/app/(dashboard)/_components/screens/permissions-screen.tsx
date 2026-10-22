"use client";

import { useCallback, useEffect, useState } from "react";
import { CircleAlert, Loader2 } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Toaster, useToasts } from "@/components/toaster";
import {
  fetchRolePermissions,
  type RolePermissions,
} from "@/lib/role-permissions";
import { cn } from "@/lib/utils";
import { fetchUsers, type Person } from "@/lib/users";

import { RoleMatrix } from "./permissions/role-matrix";
import { UserRoles } from "./permissions/user-roles";

type Tab = "roles" | "users";

const TABS: { value: Tab; label: string }[] = [
  { value: "roles", label: "Rol izinleri" },
  { value: "users", label: "Kullanıcı rolleri" },
];

export function PermissionsScreen() {
  const user = useSessionUser();
  const { toasts, showToast, dismissToast } = useToasts();

  const [tab, setTab] = useState<Tab>("roles");
  const [permissions, setPermissions] = useState<RolePermissions | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextPermissions, nextPeople] = await Promise.all([
        fetchRolePermissions(),
        fetchUsers(),
      ]);
      setPermissions(nextPermissions);
      setPeople(nextPeople);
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

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Yetkilendirme
          </h1>
          <p className="text-sm text-muted-foreground">
            {tab === "roles"
              ? "Hangi rolün hangi sayfayı göreceğini seç. İzni olmayan rol o sayfayı menüde görmez."
              : "Kişiye rol ata; kişi o rolün bütün izinlerini alır."}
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
      ) : permissions ? (
        tab === "roles" ? (
          <RoleMatrix
            saved={permissions}
            onSaved={setPermissions}
            showToast={showToast}
          />
        ) : (
          <UserRoles
            people={people}
            onPersonUpdated={(updated) =>
              setPeople((list) =>
                list.map((p) => (p.id === updated.id ? updated : p)),
              )
            }
            permissions={permissions}
            currentUserId={user.id}
            showToast={showToast}
            onEditRoles={() => setTab("roles")}
          />
        )
      ) : null}
    </div>
  );
}