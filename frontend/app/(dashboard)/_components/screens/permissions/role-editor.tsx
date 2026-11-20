"use client";

import { useState } from "react";
import { Loader2, Lock, Plus, Trash2 } from "lucide-react";

import type { ToastInput } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  createRole,
  deleteRole,
  sameSet,
  updateRole,
  type Role,
} from "@/lib/role-permissions";
import { cn } from "@/lib/utils";

import {
  ALL_PERMISSIONS,
  groupedPermissions,
  pagesForPermission,
  PERMISSION_CATALOG,
} from "../../../_lib/permission-catalog";
import {
  BASE_PERMISSIONS,
  type Permission,
} from "../../../_lib/permissions";

const GROUPS = groupedPermissions();

/**
 * Ayrı izni olmayan, herkese açık işler. Grupta işaretli ve kilitli görünür
 * ki kimse "bu kişi talep açabiliyor mu" diye düşünmesin.
 */
const PUBLIC_ROWS: Partial<Record<string, { label: string; note: string }[]>> = {
  "Yazılım Talepleri": [
    {
      label: "Talep aç, kendi taleplerini gör",
      note: "Herkes yazılım talebi açar; kendi açtığı ve kendisine gönderilen talepleri görür",
    },
  ],
};
const NEW = "new" as const;

type Selection = number | typeof NEW;

export function RoleEditor({
  roles,
  onRolesChange,
  myRoleIds,
  showToast,
}: {
  roles: Role[];
  onRolesChange: (roles: Role[]) => void;
  /** Ekranı kullanan kişinin rolleri: bunların izinlerini değiştiremez */
  myRoleIds: number[];
  showToast: (toast: ToastInput) => void;
}) {
  const [selected, setSelected] = useState<Selection>(
    () => roles.find((r) => !r.isSystem)?.id ?? roles[0]?.id ?? NEW,
  );
  const [isDirty, setIsDirty] = useState(false);

  const role = selected === NEW ? null : roles.find((r) => r.id === selected);
  const iAmAdmin = roles.some((r) => r.isSystem && myRoleIds.includes(r.id));

  function pick(next: Selection) {
    if (next === selected) return;

    if (isDirty) {
      showToast({
        kind: "confirm",
        title: "Kaydedilmemiş değişiklikler var.",
        description: "Başka bir role geçersen bu değişiklikler kaybolur.",
        actionLabel: "Değişiklikleri bırak",
        danger: true,
        onAction: () => {
          setIsDirty(false);
          setSelected(next);
        },
      });
      return;
    }

    setSelected(next);
  }

  function handleSaved(saved: Role, created: boolean) {
    onRolesChange(
      created
        ? [...roles, saved]
        : roles.map((r) => (r.id === saved.id ? saved : r)),
    );
    setIsDirty(false);
    setSelected(saved.id);
  }

  function handleDeleted(id: number) {
    const rest = roles.filter((r) => r.id !== id);
    onRolesChange(rest);
    setIsDirty(false);
    setSelected(rest.find((r) => !r.isSystem)?.id ?? rest[0]?.id ?? NEW);
  }

  return (
    <div className="flex flex-wrap items-start gap-3">
      {/* Rol listesi */}
      <section
        aria-label="Roller"
        className="flex min-w-0 flex-[1_1_240px] flex-col gap-1 rounded-xl border border-border bg-card p-2.5 lg:max-w-[280px]"
      >
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-xs font-semibold text-muted-foreground">
            Roller · {roles.length}
          </h2>
          <Button
            size="sm"
            className="h-8 gap-1.5"
            onClick={() => pick(NEW)}
            aria-pressed={selected === NEW}
          >
            <Plus className="size-3.5" aria-hidden />
            Yeni rol
          </Button>
        </div>

        <ul className="flex flex-col gap-0.5">
          {selected === NEW && (
            <li>
              <span className="flex min-h-10 w-full items-center rounded-lg bg-accent px-2.5 py-1.5 text-sm font-medium">
                Yeni rol
              </span>
            </li>
          )}
          {roles.map((item) => {
            const active = item.id === selected;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => pick(item.id)}
                  className={cn(
                    "flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors",
                    active ? "bg-accent" : "hover:bg-secondary/60",
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      <span className="truncate">{item.name}</span>
                      {item.isSystem && (
                        <Lock
                          className="size-3 shrink-0 text-subtle"
                          aria-label="Sabit rol"
                        />
                      )}
                    </span>
                    <span className="text-xs text-subtle">
                      {item.userCount} kişi · {item.permissions.length} izin
                    </span>
                  </span>
                  {active && isDirty && (
                    <span
                      title="Kaydedilmedi"
                      className="size-2 shrink-0 rounded-full bg-warning"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Seçili rol */}
      <RoleForm
        key={String(selected)}
        role={role ?? null}
        isMine={role ? myRoleIds.includes(role.id) : false}
        canEditAdmin={iAmAdmin}
        onDirtyChange={setIsDirty}
        onSaved={handleSaved}
        onDeleted={handleDeleted}
        showToast={showToast}
      />
    </div>
  );
}

function RoleForm({
  role,
  isMine,
  canEditAdmin,
  onDirtyChange,
  onSaved,
  onDeleted,
  showToast,
}: {
  /** null: yeni rol */
  role: Role | null;
  isMine: boolean;
  /** Admin rolündeki çalışan sayfalarını sadece Admin açıp kapatabilir */
  canEditAdmin: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (role: Role, created: boolean) => void;
  onDeleted: (id: number) => void;
  showToast: (toast: ToastInput) => void;
}) {
  const isNew = role === null;
  const initialName = role?.name ?? "";
  const initialPermissions: Permission[] = role?.permissions ?? ["home:view"];

  const [name, setName] = useState(initialName);
  const [permissions, setPermissions] = useState<Permission[]>(initialPermissions);
  const [isSaving, setIsSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  // Admin rolünü yalnızca Admin düzenler; "Yetkilendirme" her zaman kilitli.
  // Diğer roller: kendi rolünün izinlerini değiştiremezsin (adını değiştirebilirsin).
  const locked = role?.isSystem ?? false;
  const canEditPermissions = locked ? canEditAdmin : !isMine;
  const isLockedPermission = (permission: Permission) => {
    if (!canEditPermissions) return true;
    return locked && permission === "permissions:manage";
  };

  const nameChanged = name.trim() !== initialName;
  const permissionsChanged = !sameSet(permissions, initialPermissions);
  const dirty = isNew || nameChanged || permissionsChanged;

  function setDirtyState(nextName: string, nextPermissions: Permission[]) {
    onDirtyChange(
      isNew ||
        nextName.trim() !== initialName ||
        !sameSet(nextPermissions, initialPermissions),
    );
  }

  function toggle(permission: Permission) {
    if (isLockedPermission(permission)) return;
    const next = permissions.includes(permission)
      ? permissions.filter((p) => p !== permission)
      : [...permissions, permission];
    setPermissions(next);
    setDirtyState(name, next);
  }

  function reset() {
    setName(initialName);
    setPermissions(initialPermissions);
    setNameError(null);
    onDirtyChange(isNew);
  }

  async function handleSave() {
    const trimmed = name.trim();

    if (!trimmed) {
      setNameError("Rol adı zorunludur.");
      return;
    }

    setIsSaving(true);
    setNameError(null);

    try {
      if (isNew) {
        const created = await createRole({ name: trimmed, permissions });
        onSaved(created, true);
        showToast({ kind: "success", title: `"${created.name}" rolü eklendi.` });
      } else {
        const updated = await updateRole(role.id, {
          ...(nameChanged ? { name: trimmed } : {}),
          ...(permissionsChanged ? { permissions } : {}),
        });
        onSaved(updated, false);
        showToast({
          kind: "success",
          title: "Rol kaydedildi.",
          description: "Bu roldeki kişiler sayfayı yenileyince yeni menülerini görür.",
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Kaydedilemedi.";
      if (message.includes("adla")) setNameError(message);
      showToast({ kind: "error", title: "Rol kaydedilemedi.", description: message });
    } finally {
      setIsSaving(false);
    }
  }

  function handleDelete() {
    if (!role) return;

    showToast({
      kind: "confirm",
      title: `"${role.name}" rolü silinsin mi?`,
      description: "Bu işlem geri alınamaz.",
      actionLabel: "Rolü sil",
      danger: true,
      onAction: () => void applyDelete(role),
    });
  }

  async function applyDelete(target: Role) {
    setIsSaving(true);
    try {
      await deleteRole(target.id);
      onDeleted(target.id);
      showToast({ kind: "success", title: `"${target.name}" rolü silindi.` });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Rol silinemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
      setIsSaving(false);
    }
  }

  return (
    <section
      aria-label={isNew ? "Yeni rol" : `${role.name} rolü`}
      className="min-w-0 flex-[3_1_320px] overflow-hidden rounded-xl border border-border bg-card"
    >
      {/* Üst: ad ve durum */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 sm:px-5 py-2.5">
        <div className="flex min-w-0 flex-[1_1_240px] items-center gap-2.5">
          <label htmlFor="role-name" className="shrink-0 text-xs font-medium text-muted-foreground">
            Rol adı
          </label>
          <input
            id="role-name"
            value={name}
            disabled={locked || isSaving}
            placeholder="Örn. Muhasebe yöneticisi"
            aria-invalid={nameError ? true : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setDirtyState(event.target.value, permissions);
            }}
            className={cn(
              "h-9 w-full max-w-sm rounded-lg border bg-popover px-3 text-[15px] font-medium outline-none focus:border-ring disabled:opacity-70",
              nameError ? "border-destructive" : "border-input",
            )}
          />
        </div>

        <div className="flex items-center gap-3">
          {!isNew && (
            <span className="text-sm text-muted-foreground tabular-nums">
              {role.userCount} kişide ·{" "}
              {new Set([...(locked ? [] : BASE_PERMISSIONS), ...permissions]).size} /{" "}
              {ALL_PERMISSIONS.length} izin
            </span>
          )}
          {!isNew && !locked && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-destructive"
              disabled={role.userCount > 0 || isSaving}
              title={
                role.userCount > 0
                  ? "Bu rolde kişiler var; önce onları başka bir role taşıyın."
                  : undefined
              }
              onClick={handleDelete}
            >
              <Trash2 className="size-3.5" aria-hidden />
              Rolü sil
            </Button>
          )}
        </div>
      </div>

      {nameError && (
        <div className="border-b border-border px-4 sm:px-5 py-1.5 text-xs text-destructive">
          {nameError}
        </div>
      )}

      {(locked || isMine || permissions.includes("permissions:manage")) && (
        <div className="flex flex-col gap-0.5 border-b border-border bg-secondary/40 px-4 sm:px-5 py-1.5 text-xs text-muted-foreground">
          {locked && (
            <span>
              {canEditAdmin
                ? "Admin rolünün izinlerini düzenleyebilirsin. Yalnızca “Yetkilendirme” her zaman açık kalır; böylece kendini sistemden kilitleyemezsin."
                : "Admin rolünü yalnızca Admin yetkisi olan biri düzenleyebilir."}
            </span>
          )}
          {!locked && isMine && (
            <span>Bu rol sende de var. İzinlerini başka bir yetkili değiştirmeli.</span>
          )}
          {!locked && permissions.includes("permissions:manage") && (
            <span className="text-warning">
              Bu roldekiler yetkilendirme yapabilir; Admin rolüne ve kendi yetkilerine dokunamazlar.
            </span>
          )}
        </div>
      )}

      {/* İzinler */}
      {/* İzinler: sıkı aralıklı liste, sayfa çok uzamasın */}
      <div className="px-4 sm:px-5 pt-0.5 pb-3">
        {GROUPS.map((group) => (
          <fieldset key={group.title} className="border-0 p-0">
            <legend className="pt-3 pb-0.5 text-xs font-semibold text-muted-foreground">
              {group.title}
            </legend>
            {(PUBLIC_ROWS[group.title] ?? []).map((row) => (
              <div
                key={row.label}
                className="-mx-2 flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-md px-2 py-1"
              >
                <input
                  type="checkbox"
                  checked
                  disabled
                  readOnly
                  aria-label={row.label}
                  className="size-4 shrink-0 accent-chart-4 disabled:cursor-default"
                />
                <span className="flex min-w-0 flex-[1_1_200px] flex-col">
                  <span className="text-sm font-medium">{row.label}</span>
                </span>
                <span className="flex flex-wrap items-center gap-1">
                  <span className="rounded-full border border-border px-2 text-xs leading-5 font-medium text-muted-foreground">
                    Herkese açık
                  </span>
                  <span className="text-xs text-subtle">{row.note}</span>
                </span>
                <span aria-hidden className="size-1.5 shrink-0" />
              </div>
            ))}
            {group.permissions.map((permission) => {
              const info = PERMISSION_CATALOG[permission];
              const pages = pagesForPermission(permission);
              // Herkese açık izinler her rolde işaretli ve kilitli görünür
              const isBase = !locked && BASE_PERMISSIONS.includes(permission);
              const checked = isBase || permissions.includes(permission);
              const disabled = isBase || isLockedPermission(permission) || isSaving;
              const changed = !isNew && checked !== initialPermissions.includes(permission);
              const id = `perm-${permission}`;

              return (
                <label
                  key={permission}
                  htmlFor={id}
                  className={cn(
                    "-mx-2 flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-md px-2 py-1 transition-colors",
                    disabled ? "cursor-default" : "cursor-pointer hover:bg-secondary/40",
                    !checked && "text-muted-foreground",
                  )}
                >
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(permission)}
                    className="size-4 shrink-0 cursor-pointer accent-chart-4 disabled:cursor-default"
                  />
                  <span className="flex min-w-0 flex-[1_1_200px] flex-col">
                    <span className="text-sm font-medium">{info.label}</span>
                    {/* Sayfa izinlerinde açıklama sağdaki sayfa adının yerine burada görünür */}
                    {pages.length > 0 && info.note && (
                      <span className="text-xs text-subtle">{info.note}</span>
                    )}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {isBase && (
                      <span className="rounded-full border border-border px-2 text-xs leading-5 font-medium text-muted-foreground">
                        Herkese açık
                      </span>
                    )}
                    {pages.length > 0 ? (
                      pages.map((page) => (
                        <span
                          key={page}
                          className="rounded-full bg-accent px-2 text-xs leading-5 font-medium text-accent-foreground"
                        >
                          {page}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-subtle">{"note" in info ? info.note : "Sayfa yok"}</span>
                    )}
                  </span>
                  <span
                    aria-hidden
                    title={changed ? "Kaydedilmedi" : undefined}
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      changed ? "bg-warning" : "bg-transparent",
                    )}
                  />
                </label>
              );
            })}
          </fieldset>
        ))}
      </div>

      {/* Alt: kaydet */}
      {(!locked || canEditAdmin) && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-4 sm:px-5 py-3">
          <p
            aria-live="polite"
            className={cn(
              "text-sm",
              dirty && !isNew ? "font-medium text-warning" : "text-muted-foreground",
            )}
          >
            {isNew
              ? "Adını yaz, izinlerini seç ve oluştur."
              : dirty
                ? "Kaydedilmemiş değişiklik var"
                : "Değişiklik yok."}
          </p>
          <div className="flex gap-2">
            {!isNew && (
              <Button
                variant="outline"
                className="h-9"
                disabled={!dirty || isSaving}
                onClick={reset}
              >
                Geri al
              </Button>
            )}
            <Button
              className="h-9 gap-2"
              disabled={!dirty || isSaving}
              onClick={() => void handleSave()}
            >
              {isSaving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {isNew ? "Rolü oluştur" : "Değişiklikleri kaydet"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
