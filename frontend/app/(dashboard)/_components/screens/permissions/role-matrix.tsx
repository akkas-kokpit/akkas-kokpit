"use client";

import { Fragment, useState } from "react";
import { Loader2, Lock } from "lucide-react";

import type { ToastInput } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import type { UserRole } from "@/lib/auth-storage";
import {
  clonePermissions,
  countChanges,
  ROLES,
  saveRolePermissions,
  type RolePermissions,
} from "@/lib/role-permissions";
import { cn } from "@/lib/utils";
import { ROLE_LABELS } from "@/lib/users";

import {
  ALL_PERMISSIONS,
  groupedPermissions,
  isLockedPermission,
  pagesForPermission,
  PERMISSION_CATALOG,
} from "../../../_lib/permission-catalog";
import type { Permission } from "../../../_lib/permissions";

const GROUPS = groupedPermissions();

export function RoleMatrix({
  saved,
  onSaved,
  showToast,
}: {
  /** Sunucudaki son kayıtlı hali */
  saved: RolePermissions;
  onSaved: (next: RolePermissions) => void;
  showToast: (toast: ToastInput) => void;
}) {
  const [draft, setDraft] = useState<RolePermissions>(() =>
    clonePermissions(saved),
  );
  const [isSaving, setIsSaving] = useState(false);

  const changeCount = countChanges(saved, draft);

  function isOn(source: RolePermissions, role: UserRole, p: Permission) {
    return source[role].includes(p);
  }

  function toggle(role: UserRole, permission: Permission) {
    if (isLockedPermission(role, permission)) return;

    setDraft((current) => {
      const next = clonePermissions(current);
      next[role] = next[role].includes(permission)
        ? next[role].filter((p) => p !== permission)
        : [...next[role], permission];
      return next;
    });
  }

  async function handleSave() {
    setIsSaving(true);

    try {
      const result = await saveRolePermissions(draft);
      onSaved(result);
      setDraft(clonePermissions(result));
      showToast({
        kind: "success",
        title: "İzinler kaydedildi.",
        description: "Değişiklik, kişinin bir sonraki girişinde geçerli olur.",
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "İzinler kaydedilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm md:min-w-[760px]">
            <thead>
              <tr className="text-left text-xs text-subtle">
                <th className="border-b border-border px-3.5 py-3 font-medium">
                  İzin
                </th>
                <th className="hidden border-b border-border px-3.5 py-3 font-medium md:table-cell">
                  Menüde açtığı sayfa
                </th>
                {ROLES.map((role) => (
                  <th
                    key={role}
                    className="w-[76px] border-b border-border px-1 py-3 text-center font-medium md:w-[120px] md:px-2"
                  >
                    <span className="block text-[13px] text-foreground">
                      {ROLE_LABELS[role]}
                    </span>
                    <span className="block font-normal tabular-nums">
                      {draft[role].length} / {ALL_PERMISSIONS.length} izin
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {GROUPS.map((group) => (
                <Fragment key={group.title}>
                  <tr>
                    <td
                      colSpan={2 + ROLES.length}
                      className="border-b border-secondary bg-secondary/50 px-3.5 py-2 text-xs font-semibold text-muted-foreground"
                    >
                      {group.title}
                    </td>
                  </tr>
                  {group.permissions.map((permission) => {
                    const info = PERMISSION_CATALOG[permission];
                    const pages = pagesForPermission(permission);

                    return (
                      <tr
                        key={permission}
                        className="border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/40"
                      >
                        <td className="px-3.5 py-2.5">
                          <span className="block font-medium leading-5">
                            {info.label}
                          </span>
                          <code className="text-xs text-subtle">
                            {permission}
                          </code>
                          <span className="mt-0.5 block text-xs text-muted-foreground md:hidden">
                            {pages.length > 0
                              ? pages.join(", ")
                              : (info.note ?? "Sayfa yok")}
                          </span>
                        </td>
                        <td className="hidden px-3.5 py-2.5 md:table-cell">
                          {pages.length > 0 ? (
                            <span className="flex flex-wrap gap-1">
                              {pages.map((page) => (
                                <span
                                  key={page}
                                  className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground"
                                >
                                  {page}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="text-xs text-subtle">
                              {info.note ?? "Sayfa yok"}
                            </span>
                          )}
                        </td>
                        {ROLES.map((role) => {
                          const checked = isOn(draft, role, permission);
                          const changed =
                            checked !== isOn(saved, role, permission);
                          const locked = isLockedPermission(role, permission);
                          const label = `${info.label}: ${ROLE_LABELS[role]}`;

                          return (
                            <td key={role} className="px-1 py-2.5 text-center md:px-2">
                              <span className="inline-flex items-center gap-1.5">
                                {locked ? (
                                  <span
                                    title="Admin bu izni kapatamaz"
                                    className="flex size-5 items-center justify-center rounded bg-accent text-accent-foreground"
                                  >
                                    <Lock className="size-3" aria-hidden />
                                    <span className="sr-only">
                                      {label} (kilitli, açık)
                                    </span>
                                  </span>
                                ) : (
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggle(role, permission)}
                                    disabled={isSaving}
                                    aria-label={label}
                                    className="size-5 cursor-pointer accent-chart-4"
                                  />
                                )}
                                <span
                                  aria-hidden
                                  title={changed ? "Kaydedilmedi" : undefined}
                                  className={cn(
                                    "size-1.5 rounded-full",
                                    changed ? "bg-warning" : "bg-transparent",
                                  )}
                                />
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
        <p
          aria-live="polite"
          className={cn(
            "flex items-center gap-2 text-sm",
            changeCount > 0 ? "font-medium text-warning" : "text-muted-foreground",
          )}
        >
          {changeCount > 0 && (
            <span aria-hidden className="size-2 rounded-full bg-warning" />
          )}
          {changeCount > 0
            ? `${changeCount} değişiklik kaydedilmedi`
            : "Tüm izinler kayıtlı."}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="h-9"
            disabled={changeCount === 0 || isSaving}
            onClick={() => setDraft(clonePermissions(saved))}
          >
            Geri al
          </Button>
          <Button
            className="h-9 gap-2"
            disabled={changeCount === 0 || isSaving}
            onClick={() => void handleSave()}
          >
            {isSaving && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Değişiklikleri kaydet
          </Button>
        </div>
      </div>
    </div>
  );
}