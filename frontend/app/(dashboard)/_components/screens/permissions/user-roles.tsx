"use client";

import { useMemo, useState } from "react";
import { Check, Loader2, Minus, Search } from "lucide-react";

import type { ToastInput } from "@/components/toaster";
import type { UserRole } from "@/lib/auth-storage";
import { ROLES, type RolePermissions } from "@/lib/role-permissions";
import { cn } from "@/lib/utils";
import {
  fullName,
  ROLE_LABELS,
  updateUser,
  type Person,
} from "@/lib/users";

import { groupNavigation, navigationItems } from "../../../_lib/navigation";
import {
  ALL_PERMISSIONS,
  PERMISSION_CATALOG,
} from "../../../_lib/permission-catalog";

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

function initials(person: Person) {
  return `${person.firstName.charAt(0)}${person.lastName.charAt(0)}`.toLocaleUpperCase(
    "tr-TR",
  );
}

export function UserRoles({
  people,
  onPersonUpdated,
  permissions,
  currentUserId,
  showToast,
  onEditRoles,
}: {
  people: Person[];
  onPersonUpdated: (person: Person) => void;
  /** Kayıtlı rol izinleri */
  permissions: RolePermissions;
  currentUserId: number;
  showToast: (toast: ToastInput) => void;
  onEditRoles: () => void;
}) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(
    () => people.find((p) => p.isActive)?.id ?? people[0]?.id ?? null,
  );
  const [savingRole, setSavingRole] = useState<UserRole | null>(null);

  const filtered = useMemo(() => {
    const query = toSearchText(search);
    return people
      .filter(
        (person) =>
          !query ||
          [fullName(person), person.email].some((text) =>
            toSearchText(text).includes(query),
          ),
      )
      .sort((a, b) => Number(b.isActive) - Number(a.isActive));
  }, [people, search]);

  const selected = people.find((p) => p.id === selectedId) ?? null;
  const isSelf = selected?.id === currentUserId;

  const granted = useMemo(
    () => new Set(selected ? permissions[selected.role] : []),
    [permissions, selected],
  );

  const menu = useMemo(
    () =>
      groupNavigation(
        navigationItems.filter((item) => granted.has(item.permission)),
      ),
    [granted],
  );
  const pageCount = menu.reduce((sum, s) => sum + s.items.length, 0);

  async function changeRole(role: UserRole) {
    if (!selected || role === selected.role || isSelf) return;

    setSavingRole(role);

    try {
      const updated = await updateUser(selected.id, { role });
      onPersonUpdated(updated);
      showToast({
        kind: "success",
        title: `${fullName(updated)} artık ${ROLE_LABELS[role]}.`,
        description: "Yeni menüsü bir sonraki girişinde görünür.",
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Rol değiştirilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingRole(null);
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-5">
      {/* Kişi listesi */}
      <section
        aria-label="Kullanıcılar"
        className="flex min-w-0 flex-[1_1_260px] flex-col gap-3 rounded-xl border border-border bg-card p-3 lg:max-w-[320px]"
      >
        <div className="flex h-10 items-center gap-2.5 rounded-lg border border-input bg-popover px-3 focus-within:border-ring">
          <Search className="size-4 text-subtle" aria-hidden />
          <label htmlFor="role-user-search" className="sr-only">
            Ad veya e-posta ara
          </label>
          <input
            id="role-user-search"
            type="search"
            placeholder="Ad veya e-posta ara"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
          />
        </div>

        <ul className="flex max-h-[calc(100dvh-300px)] min-h-[200px] flex-col gap-0.5 overflow-y-auto">
          {filtered.length === 0 && (
            <li className="px-2 py-6 text-center text-sm text-muted-foreground">
              Aramaya uygun kişi bulunamadı.
            </li>
          )}
          {filtered.map((person) => {
            const active = person.id === selectedId;
            return (
              <li key={person.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedId(person.id)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                    active ? "bg-accent" : "hover:bg-secondary/60",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                      person.isActive
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-subtle",
                    )}
                  >
                    {initials(person)}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span
                      className={cn(
                        "truncate text-sm font-medium",
                        !person.isActive && "text-muted-foreground",
                      )}
                    >
                      {fullName(person)}
                    </span>
                    <span className="text-xs text-subtle">
                      {ROLE_LABELS[person.role]}
                      {!person.isActive && " · Pasif"}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Seçili kişi */}
      <section
        aria-label="Seçili kullanıcının rolü"
        className="min-w-0 flex-[3_1_420px] overflow-hidden rounded-xl border border-border bg-card"
      >
        {!selected ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Soldan bir kişi seç.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div className="flex min-w-0 flex-col">
                <h2 className="truncate text-base font-semibold">
                  {fullName(selected)}
                  {isSelf && (
                    <span className="ml-1.5 text-xs font-normal text-subtle">
                      (siz)
                    </span>
                  )}
                </h2>
                <span className="truncate text-sm text-muted-foreground">
                  {selected.email}
                </span>
              </div>

              <div className="flex flex-col items-end gap-1">
                <div
                  role="group"
                  aria-label="Rol"
                  className="flex rounded-lg border border-border bg-popover p-1"
                >
                  {ROLES.map((role) => (
                    <button
                      key={role}
                      type="button"
                      aria-pressed={selected.role === role}
                      disabled={isSelf || savingRole !== null}
                      onClick={() => void changeRole(role)}
                      className={cn(
                        "flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors disabled:cursor-not-allowed",
                        selected.role === role
                          ? "bg-accent font-medium text-accent-foreground"
                          : "text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground",
                      )}
                    >
                      {savingRole === role && (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden />
                      )}
                      {ROLE_LABELS[role]}
                    </button>
                  ))}
                </div>
                {isSelf && (
                  <span className="text-[11px] text-subtle">
                    Kendi rolünüzü değiştiremezsiniz
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-3 px-5 pt-4 pb-1">
              <h3 className="text-xs font-semibold text-muted-foreground">
                Rolden gelen izinler · {granted.size} / {ALL_PERMISSIONS.length}
              </h3>
              <button
                type="button"
                onClick={onEditRoles}
                className="text-xs font-medium text-chart-4 hover:underline"
              >
                Rol izinlerini düzenle
              </button>
            </div>

            <ul className="flex flex-col px-5 pb-4">
              {ALL_PERMISSIONS.map((permission) => {
                const on = granted.has(permission);
                return (
                  <li
                    key={permission}
                    className={cn(
                      "flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-secondary py-2 last:border-b-0",
                      !on && "text-muted-foreground",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-full",
                        on
                          ? "bg-chart-4 text-white"
                          : "bg-secondary text-subtle",
                      )}
                    >
                      {on ? (
                        <Check className="size-3" />
                      ) : (
                        <Minus className="size-3" />
                      )}
                    </span>
                    <span className="flex-1 text-sm">
                      {PERMISSION_CATALOG[permission].label}
                      <span className="sr-only">
                        {on ? " (var)" : " (yok)"}
                      </span>
                    </span>
                    <code className="text-xs text-subtle">{permission}</code>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {/* Menü önizlemesi */}
      {selected && (
        <aside
          aria-label="Menü önizlemesi"
          className="flex min-w-0 flex-[1_1_220px] flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:max-w-[280px]"
        >
          <div className="flex flex-col gap-0.5">
            <h2 className="text-sm font-semibold">Menü önizlemesi</h2>
            <p className="text-xs text-muted-foreground">
              Giriş yapınca {pageCount} sayfa görür.
            </p>
          </div>

          <nav
            aria-label={`${fullName(selected)} menüsü`}
            className="flex flex-col gap-1 rounded-lg border border-sidebar-border bg-sidebar p-2"
          >
            {menu.length === 0 && (
              <span className="px-2 py-3 text-xs text-subtle">
                Hiç sayfa görmez.
              </span>
            )}
            {menu.map((section, index) => (
              <div key={section.title ?? `s-${index}`} className="flex flex-col">
                {section.title && (
                  <span className="px-2 pt-2 pb-1 text-[11px] font-semibold text-subtle">
                    {section.title}
                  </span>
                )}
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <span
                      key={item.href}
                      className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] text-sidebar-foreground"
                    >
                      <Icon className="size-3.5 text-subtle" aria-hidden />
                      {item.label}
                    </span>
                  );
                })}
              </div>
            ))}
          </nav>

          <p className="text-xs leading-5 text-subtle">
            İzni olmayan bir sayfanın adresine doğrudan gidilirse ana sayfaya
            yönlendirilir.
          </p>
        </aside>
      )}
    </div>
  );
}