"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, FileSpreadsheet, Loader2, Lock, Pencil, Search } from "lucide-react";

import type { ToastInput } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  fullName,
  INBOX_ACCESS_LABELS,
  INBOX_PERMISSION,
  LEAVE_BLOCK_LABELS,
  LEAVE_MODULE_PERMISSIONS,
  permissionsFromRoles,
  sameSet,
  updateRole,
  type Role,
  type UserAccess,
} from "@/lib/role-permissions";
import { cn } from "@/lib/utils";

import {
  groupedPermissions,
  pagesForPermission,
  PERMISSION_CATALOG,
  type CatalogGroup,
} from "../../../_lib/permission-catalog";
import {
  BASE_PERMISSIONS,
  type Permission,
} from "../../../_lib/permissions";

const GROUPS = groupedPermissions();

type Mode = "roles" | "people";

/** Kişi görünümünde bir hücrenin durumu */
type PersonCell =
  | "role" // rolünden geliyor
  | "extra" // kişiye özel verilmiş
  | "inbox" // izin yok ama ekip yöneticisi / rapor aldığı için sayfa açık
  | "blocked" // işaretli ama çalışma şekli yüzünden kapalı (izin modülü)
  | null;

export function PermissionMatrix({
  roles,
  people,
  myRoleIds,
  onRolesChange,
  onEditPerson,
  showToast,
  onDirtyChange,
}: {
  roles: Role[];
  people: UserAccess[];
  /** Ekranı kullanan kişinin rolleri: bunların izinlerini değiştiremez */
  myRoleIds: number[];
  onRolesChange: (roles: Role[]) => void;
  /** Kişi sütun başlığına tıklanınca: Kullanıcı rolleri sekmesine gider */
  onEditPerson: (personId: number) => void;
  showToast: (toast: ToastInput) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>("roles");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<number | "all">("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [showInactive, setShowInactive] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  /** Farenin üstünde olduğu sütun: Excel gibi bütün sütun renklenir */
  const [hoverCol, setHoverCol] = useState<string | null>(null);
  /** Adına dokunulan kişi: satırı işaretli kalır (tekrar dokununca kalkar) */
  const [pinnedId, setPinnedId] = useState<number | null>(null);

  // Rollerin taslak izinleri: kaydedilene kadar burada tutulur
  const [draft, setDraft] = useState<Record<number, Permission[]>>(() =>
    initialDraft(roles),
  );

  // Roller dışarıdan değişirse (ör. başka sekmede kaydedildi) taslağı yenile
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(initialDraft(roles));
  }, [roles]);

  const iAmAdmin = roles.some((r) => r.isSystem && myRoleIds.includes(r.id));

  const changedRoles = roles.filter(
    (role) => !sameSet(draft[role.id] ?? role.permissions, role.permissions),
  );
  const isDirty = changedRoles.length > 0;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  /** Bu rolün bu iznini değiştirebilir mi? Kurallar Roller sekmesiyle aynı. */
  function canEdit(role: Role, permission: Permission): boolean {
    if (isSaving) return false;
    if (role.isSystem) return iAmAdmin && permission !== "permissions:manage";
    if (myRoleIds.includes(role.id)) return false;
    return !BASE_PERMISSIONS.includes(permission);
  }

  /** Hücrede işaret var mı (herkese açık izinler Admin dışındaki her rolde işaretli) */
  function isOn(role: Role, permission: Permission): boolean {
    if (!role.isSystem && BASE_PERMISSIONS.includes(permission)) return true;
    return (draft[role.id] ?? role.permissions).includes(permission);
  }

  function setCell(roleId: number, permission: Permission, on: boolean) {
    setDraft((current) => {
      const list = current[roleId] ?? [];
      const has = list.includes(permission);
      if (on === has) return current;
      return {
        ...current,
        [roleId]: on ? [...list, permission] : list.filter((p) => p !== permission),
      };
    });
  }

  /** Satır başlığına tıklama: izni düzenlenebilen bütün rollerde aç / kapat */
  function toggleRow(permission: Permission) {
    const editable = roles.filter((role) => canEdit(role, permission));
    if (editable.length === 0) return;
    const turnOn = editable.some((role) => !isOn(role, permission));
    for (const role of editable) setCell(role.id, permission, turnOn);
  }

  async function save() {
    setIsSaving(true);
    const saved: Role[] = [];
    try {
      for (const role of changedRoles) {
        saved.push(await updateRole(role.id, { permissions: draft[role.id] }));
      }
      onRolesChange(
        roles.map((role) => saved.find((s) => s.id === role.id) ?? role),
      );
      showToast({
        kind: "success",
        title:
          saved.length === 1
            ? `"${saved[0].name}" rolü kaydedildi.`
            : `${saved.length} rol kaydedildi.`,
        description: "Bu rollerdeki kişiler sayfayı yenileyince yeni menülerini görür.",
      });
    } catch (err) {
      // Kaydedilenleri yine de listeye yaz; kalanlar taslakta kalır
      if (saved.length > 0) {
        onRolesChange(
          roles.map((role) => saved.find((s) => s.id === role.id) ?? role),
        );
      }
      showToast({
        kind: "error",
        title: "Bazı roller kaydedilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIsSaving(false);
    }
  }

  // Rollerde arama izinlerde, kişilerde kişi adında yapılır; grup filtresi ikisinde de
  const groups = useMemo(
    () =>
      filterGroups(mode === "roles" ? query : "").filter(
        (g) => groupFilter === "all" || g.title === groupFilter,
      ),
    [query, mode, groupFilter],
  );
  const rowCount = groups.reduce((sum, g) => sum + g.permissions.length, 0);

  const visiblePeople = useMemo(
    () =>
      people
        .filter((p) => showInactive || p.isActive)
        .filter((p) => roleFilter === "all" || p.roleIds.includes(roleFilter))
        .filter((p) => mode === "roles" || !query.trim() || normalize(fullName(p)).includes(normalize(query)))
        .sort((a, b) => fullName(a).localeCompare(fullName(b), "tr")),
    [people, showInactive, roleFilter, mode, query],
  );

  // Kişilerin etkin izinleri (rollerden + kişiye özel), kaydedilmiş rollere göre
  const personCells = useMemo(() => {
    const map = new Map<number, (permission: Permission) => PersonCell>();
    for (const person of people) {
      map.set(person.id, cellResolver(person, roles));
    }
    return map;
  }, [people, roles]);

  async function exportExcel() {
    setIsExporting(true);
    try {
      await downloadMatrixExcel(roles, people, personCells);
    } catch (err) {
      showToast({
        kind: "error",
        title: "Excel hazırlanamadı.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <section
      aria-label="Yetki matrisi"
      className="min-w-0 overflow-hidden rounded-xl border border-border bg-card"
    >
      {/* Araç çubuğu */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Sütunlar"
            className="flex rounded-lg border border-border bg-secondary/40 p-0.5"
          >
            {(
              [
                ["roles", "Roller × İzinler"],
                ["people", "Kişiler × İzinler"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => {
                  setMode(value);
                  setQuery("");
                }}
                className={cn(
                  "h-8 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors",
                  mode === value
                    ? "bg-card font-medium shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 sm:flex-none sm:w-64">
            <Search className="size-4 shrink-0 text-subtle" aria-hidden />
            <span className="sr-only">{mode === "roles" ? "İzin ara" : "Kişi ara"}</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={mode === "roles" ? "İzin ya da sayfa ara" : "Kişi ara"}
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </label>

          <label className="flex h-9 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 text-sm">
            <span className="text-xs text-muted-foreground">Grup</span>
            <select
              value={groupFilter}
              onChange={(event) => setGroupFilter(event.target.value)}
              className="h-full max-w-[180px] bg-transparent text-sm outline-none"
            >
              <option value="all">Hepsi</option>
              {GROUPS.map((group) => (
                <option key={group.title} value={group.title}>
                  {group.title}
                </option>
              ))}
            </select>
          </label>

          {mode === "people" && (
            <>
              <label className="flex h-9 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 text-sm">
                <span className="text-xs text-muted-foreground">Rol</span>
                <select
                  value={roleFilter}
                  onChange={(event) =>
                    setRoleFilter(
                      event.target.value === "all" ? "all" : Number(event.target.value),
                    )
                  }
                  className="h-full bg-transparent text-sm outline-none"
                >
                  <option value="all">Hepsi</option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex h-9 cursor-pointer items-center gap-2 px-1 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(event) => setShowInactive(event.target.checked)}
                  className="size-4 accent-chart-4"
                />
                Pasifleri de göster
              </label>
            </>
          )}
        </div>

        <Button
          variant="outline"
          className="h-9 gap-2"
          disabled={isExporting}
          onClick={() => void exportExcel()}
        >
          {isExporting ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <FileSpreadsheet className="size-4 text-[#1D6F42] dark:text-emerald-400" aria-hidden />
          )}
          Excel&apos;e aktar
        </Button>
      </div>

      {/* Açıklama */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-secondary/30 px-3 py-1.5 text-xs text-muted-foreground sm:px-4">
        {mode === "roles" ? (
          <>
            <span>Kutuya tıkla: izni aç / kapat. İzin adına tıkla: o izni bütün rollerde aç / kapat.</span>
            <span className="flex items-center gap-1">
              <Lock className="size-3" aria-hidden />
              Değiştiremediğin hücreler soluk görünür (Admin, kendi rolün, herkese açık izinler).
            </span>
          </>
        ) : (
          <>
            <Legend cell="role" text="Rolünden geliyor" />
            <Legend cell="extra" text="Kişiye özel" />
            <Legend cell="inbox" text="Ekip yöneticisi / rapor aldığı için açık" />
            <Legend cell="blocked" text="Verilmiş ama çalışma şekli yüzünden kapalı" />
            <span>Kişinin adına dokun: satırı işaretli kalır. Kalem: rollerini değiştir.</span>
          </>
        )}
      </div>

      {/* Tablo: kendi içinde kayar, başlıklar ve ilk sütun sabit kalır */}
      <div className="max-h-[calc(100vh-300px)] min-h-[320px] overflow-auto overscroll-contain">
        {rowCount === 0 || (mode === "people" && visiblePeople.length === 0) ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {rowCount === 0 ? "Bu filtreye uyan izin yok." : "Bu filtreye uyan kişi yok."}
          </p>
        ) : mode === "roles" ? (
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky top-0 left-0 z-30 w-[300px] min-w-[300px] border-r border-b border-border bg-secondary px-3 py-2 text-left align-bottom text-xs font-semibold text-muted-foreground"
                >
                  İzin / sayfa
                </th>
                {roles.map((role) => {
                  const changed = changedRoles.some((r) => r.id === role.id);
                  return (
                    <th
                      key={role.id}
                      scope="col"
                      className={cn(
                        "sticky top-0 z-20 w-[112px] min-w-[112px] border-r border-b border-border px-1.5 py-2 align-bottom",
                        hoverCol === `r${role.id}` ? "bg-accent" : "bg-secondary",
                      )}
                    >
                      <span className="flex flex-col items-center gap-0.5 text-center">
                        <span className="flex items-center gap-1 text-[13px] leading-tight font-semibold">
                          {role.name}
                          {(role.isSystem || myRoleIds.includes(role.id)) && (
                            <Lock
                              className="size-3 shrink-0 text-subtle"
                              aria-label={role.isSystem ? "Sabit rol" : "Senin rolün"}
                            />
                          )}
                        </span>
                        <span className="text-[11px] font-normal text-subtle tabular-nums">
                          {role.userCount} kişi
                          {changed && (
                            <span className="ml-1 inline-block size-1.5 rounded-full bg-warning align-middle" />
                          )}
                        </span>
                      </span>
                    </th>
                  );
                })}
                <th
                  scope="col"
                  className="sticky top-0 z-20 w-[72px] min-w-[72px] border-b border-border bg-secondary px-2 py-2 align-bottom text-xs font-semibold text-muted-foreground"
                >
                  Toplam
                </th>
              </tr>
            </thead>

            {groups.map((group) => (
              <tbody key={group.title} onMouseLeave={() => setHoverCol(null)}>
                <tr>
                  <th
                    scope="colgroup"
                    className="sticky left-0 z-10 border-r border-b border-border bg-muted px-3 py-1.5 text-left text-[11px] font-bold tracking-wide text-chart-4 uppercase"
                  >
                    {group.title}
                  </th>
                  <td colSpan={roles.length + 1} className="border-b border-border bg-muted" />
                </tr>

                {group.permissions.map((permission) => {
                  const info = PERMISSION_CATALOG[permission];
                  const pages = pagesForPermission(permission);
                  const sub = pages.length > 0 ? pages.join(", ") : "Sayfa içi işlem";
                  const editableCount = roles.filter((r) => canEdit(r, permission)).length;
                  const count = roles.filter((r) => isOn(r, permission)).length;
                  return (
                    <tr key={permission} className="group">
                      <th
                        scope="row"
                        className="sticky left-0 z-10 w-[300px] min-w-[300px] border-r border-b border-border bg-card p-0 text-left font-normal group-hover:bg-[#eaf6f8] dark:group-hover:bg-accent"
                      >
                        <button
                          type="button"
                          onClick={() => toggleRow(permission)}
                          disabled={editableCount === 0}
                          title={
                            editableCount === 0
                              ? info.note
                              : `Bu izni bütün rollerde aç / kapat${info.note ? `\n\n${info.note}` : ""}`
                          }
                          className="flex min-h-11 w-full flex-col justify-center px-3 py-1 text-left enabled:cursor-pointer"
                        >
                          <span className="text-[13px] leading-snug font-medium">{info.label}</span>
                          <span className="truncate text-[11px] text-subtle">{sub}</span>
                        </button>
                      </th>
                      {roles.map((role) => {
                        const on = isOn(role, permission);
                        const editable = canEdit(role, permission);
                        const changed =
                          on !==
                          ((!role.isSystem && BASE_PERMISSIONS.includes(permission)) ||
                            role.permissions.includes(permission));
                        return (
                          <td
                            key={role.id}
                            onMouseEnter={() => setHoverCol(`r${role.id}`)}
                            className={cn(
                              "border-r border-b border-border p-0 text-center",
                              changed
                                ? "bg-warning-muted"
                                : hoverCol === `r${role.id}`
                                  ? "bg-[#eaf6f8] dark:bg-muted group-hover:bg-accent"
                                  : "bg-card group-hover:bg-[#eaf6f8] dark:group-hover:bg-accent",
                            )}
                          >
                            <label
                              className={cn(
                                "relative mx-auto flex size-11 items-center justify-center",
                                editable ? "cursor-pointer" : "cursor-default",
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={!editable}
                                onChange={() => setCell(role.id, permission, !on)}
                                aria-label={`${role.name}: ${info.label}`}
                                className="size-[18px] cursor-pointer accent-chart-4 disabled:cursor-default disabled:opacity-50"
                              />
                              {changed && (
                                <span
                                  title="Kaydedilmedi"
                                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-warning"
                                />
                              )}
                            </label>
                          </td>
                        );
                      })}
                      <td className="border-b border-border bg-card px-2 text-center text-xs font-semibold text-muted-foreground tabular-nums group-hover:bg-[#eaf6f8] dark:group-hover:bg-accent">
                        {count} / {roles.length}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        ) : (
          /* Kişiler: satırlar kişiler, sütunlar izinler (dik başlık, dar sütun) */
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th
                  scope="col"
                  rowSpan={2}
                  className="sticky top-0 left-0 z-30 w-[220px] min-w-[220px] border-r border-b border-border bg-secondary px-3 py-2 text-left align-bottom text-xs font-semibold text-muted-foreground"
                >
                  Kişi · {visiblePeople.length}
                </th>
                {groups.map((group) => (
                  <th
                    key={group.title}
                    scope="colgroup"
                    colSpan={group.permissions.length}
                    className="sticky top-0 z-20 h-7 border-r-2 border-b border-border bg-muted px-2 text-left text-[11px] font-bold tracking-wide whitespace-nowrap text-chart-4 uppercase"
                  >
                    <span className="block max-w-full truncate" title={group.title}>
                      {group.title}
                    </span>
                  </th>
                ))}
              </tr>
              <tr>
                {groups.map((group) =>
                  group.permissions.map((permission, index) => {
                    const info = PERMISSION_CATALOG[permission];
                    const last = index === group.permissions.length - 1;
                    return (
                      <th
                        key={permission}
                        scope="col"
                        title={`${info.label}${info.note ? `\n\n${info.note}` : ""}`}
                        className={cn(
                          "sticky top-7 z-20 h-[168px] w-9 min-w-9 border-b border-border p-0 align-bottom",
                          last ? "border-r-2" : "border-r",
                          hoverCol === permission
                            ? "bg-accent font-semibold"
                            : "bg-secondary font-medium",
                        )}
                      >
                        <span className="mx-auto block max-h-[160px] overflow-hidden py-2 text-left text-[12px] leading-tight [writing-mode:vertical-rl] rotate-180">
                          {info.label}
                        </span>
                      </th>
                    );
                  }),
                )}
              </tr>
            </thead>
            <tbody onMouseLeave={() => setHoverCol(null)}>
              {visiblePeople.map((person) => {
                const resolve = personCells.get(person.id);
                const pinned = pinnedId === person.id;
                return (
                  <tr key={person.id} className="group">
                    <th
                      scope="row"
                      className={cn(
                        "sticky left-0 z-10 w-[220px] min-w-[220px] border-r border-b border-border p-0 text-left font-normal",
                        pinned
                          ? "bg-accent shadow-[inset_4px_0_0_var(--chart-4)]"
                          : "bg-card group-hover:bg-[#eaf6f8] dark:group-hover:bg-accent",
                      )}
                    >
                      <span className="flex items-center">
                      <button
                        type="button"
                        aria-pressed={pinned}
                        onClick={() => setPinnedId(pinned ? null : person.id)}
                        title={pinned ? "İşareti kaldır" : "Bu satırı işaretle"}
                        className="flex min-h-10 min-w-0 flex-1 flex-col justify-center py-1 pr-1 pl-3 text-left"
                      >
                        <span
                          className={cn(
                            "truncate text-[13px] font-medium",
                            !person.isActive && "text-muted-foreground",
                          )}
                        >
                          {fullName(person)}
                        </span>
                        <span className="truncate text-[11px] text-subtle">
                          {person.isActive ? roleNames(person, roles) : "Pasif"}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditPerson(person.id)}
                        aria-label={`${fullName(person)}: rollerini değiştir`}
                        title="Rollerini ve kişiye özel izinlerini değiştir"
                        className="mr-1 flex size-8 shrink-0 items-center justify-center rounded-md text-subtle opacity-0 transition-opacity group-hover:opacity-100 hover:bg-card hover:text-foreground focus-visible:opacity-100"
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </button>
                      </span>
                    </th>
                    {groups.map((group) =>
                      group.permissions.map((permission, index) => {
                        const cell = resolve?.(permission) ?? null;
                        const last = index === group.permissions.length - 1;
                        return (
                          <td
                            key={permission}
                            onMouseEnter={() => setHoverCol(permission)}
                            className={cn(
                              "border-b border-border p-0 text-center",
                              last ? "border-r-2" : "border-r",
                              cell === "extra"
                                ? "bg-warning-muted"
                                : pinned
                                  ? "bg-accent"
                                  : hoverCol === permission
                                    ? "bg-[#eaf6f8] dark:bg-muted group-hover:bg-accent"
                                    : "bg-card group-hover:bg-[#eaf6f8] dark:group-hover:bg-accent",
                            )}
                          >
                            <span className="mx-auto flex size-9 items-center justify-center">
                              <CellMark
                                cell={cell}
                                label={`${fullName(person)}: ${PERMISSION_CATALOG[permission].label}`}
                                person={person}
                              />
                            </span>
                          </td>
                        );
                      }),
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {/* Alt: kaydet */}
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-3 py-3 sm:px-4">
        <p
          aria-live="polite"
          className={cn(
            "text-sm",
            mode === "roles" && isDirty ? "font-medium text-warning" : "text-muted-foreground",
          )}
        >
          {mode === "people"
            ? `${visiblePeople.length} kişi. Bu görünüm salt okunur; kaydedilmiş rollere göre gösterir.`
            : isDirty
              ? `${changedRoles.length} rolde kaydedilmemiş değişiklik var: ${changedRoles.map((r) => r.name).join(", ")}`
              : "Değişiklik yok."}
        </p>
        {mode === "roles" && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="h-9"
              disabled={!isDirty || isSaving}
              onClick={() => setDraft(initialDraft(roles))}
            >
              Geri al
            </Button>
            <Button
              className="h-9 gap-2"
              disabled={!isDirty || isSaving}
              onClick={() => void save()}
            >
              {isSaving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Değişiklikleri kaydet
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

/* ---------- Hücre işaretleri ---------- */

function CellMark({
  cell,
  label,
  person,
}: {
  cell: PersonCell;
  label: string;
  person?: UserAccess;
}) {
  if (cell === "role") {
    return (
      <span
        role="img"
        aria-label={`${label}: var (rolünden)`}
        title="Rolünden geliyor"
        className="flex size-[22px] items-center justify-center rounded-md bg-chart-4 text-white"
      >
        <Check className="size-3.5" strokeWidth={3} aria-hidden />
      </span>
    );
  }
  if (cell === "extra") {
    return (
      <span
        role="img"
        aria-label={`${label}: var (kişiye özel)`}
        title="Kişiye özel verilmiş"
        className="flex size-[22px] items-center justify-center rounded-md border-[1.5px] border-warning bg-warning-muted text-[11px] font-bold text-warning"
      >
        K
      </span>
    );
  }
  if (cell === "inbox") {
    const note = person?.inboxAccess ? INBOX_ACCESS_LABELS[person.inboxAccess].label : "";
    return (
      <span
        role="img"
        aria-label={`${label}: açık (${note || "ekip"})`}
        title={note}
        className="flex size-[22px] items-center justify-center rounded-md border-[1.5px] border-dashed border-chart-4 text-[11px] font-bold text-chart-4"
      >
        E
      </span>
    );
  }
  if (cell === "blocked") {
    const note = person?.leaveBlock ? LEAVE_BLOCK_LABELS[person.leaveBlock].label : "";
    return (
      <span
        role="img"
        aria-label={`${label}: kapalı (${note})`}
        title={note}
        className="flex size-[22px] items-center justify-center rounded-md bg-muted text-[13px] font-bold text-muted-foreground line-through"
      >
        –
      </span>
    );
  }
  return <span className="sr-only">{label}: yok</span>;
}

function Legend({ cell, text }: { cell: Exclude<PersonCell, null>; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="scale-90">
        <CellMark cell={cell} label="" />
      </span>
      {text}
    </span>
  );
}

/* ---------- Yardımcılar ---------- */

function initialDraft(roles: Role[]): Record<number, Permission[]> {
  return Object.fromEntries(roles.map((role) => [role.id, [...role.permissions]]));
}

function normalize(text: string): string {
  return text.toLocaleLowerCase("tr-TR").trim();
}

function filterGroups(query: string): CatalogGroup[] {
  const q = normalize(query);
  if (!q) return GROUPS;
  return GROUPS.map((group) => ({
    ...group,
    permissions: group.permissions.filter((permission) => {
      const info = PERMISSION_CATALOG[permission];
      const haystack = [
        permission,
        info.label,
        info.note ?? "",
        group.title,
        ...pagesForPermission(permission),
      ]
        .map(normalize)
        .join(" ");
      return haystack.includes(q);
    }),
  })).filter((group) => group.permissions.length > 0);
}

function roleNames(person: UserAccess, roles: Role[]): string {
  const names = roles.filter((r) => person.roleIds.includes(r.id)).map((r) => r.name);
  return names.length > 0 ? names.join(", ") : "Rolü yok";
}

/** Bir kişinin her izin için hücre durumunu veren fonksiyon */
function cellResolver(
  person: UserAccess,
  roles: Role[],
): (permission: Permission) => PersonCell {
  const fromRoles = permissionsFromRoles(person.roleIds, roles);
  const extra = new Set(person.extraPermissions);
  const leaveBlock = person.leaveBlock ?? null;

  return (permission) => {
    const granted = fromRoles.has(permission) || extra.has(permission);
    if (granted && leaveBlock && LEAVE_MODULE_PERMISSIONS.includes(permission)) {
      return "blocked";
    }
    if (fromRoles.has(permission)) return "role";
    if (extra.has(permission)) return "extra";
    if (permission === INBOX_PERMISSION && person.inboxAccess) return "inbox";
    return null;
  };
}

/* ---------- Excel ---------- */

async function downloadMatrixExcel(
  roles: Role[],
  people: UserAccess[],
  personCells: Map<number, (permission: Permission) => PersonCell>,
): Promise<void> {
  // Kütüphane büyük; yalnızca Excel'e aktar'a basılınca yüklenir
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();

  const thin = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
  const thick = { style: "medium" as const, color: { argb: "FF808080" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = (argb: string) => ({
    type: "pattern" as const,
    pattern: "solid" as const,
    fgColor: { argb },
  });
  const HEADER = "FF00B0F0";
  const GROUP = "FFDDEBF7";
  const EXTRA = "FFFFF2CC";
  const font = { name: "Calibri", size: 11 };
  const page = {
    paperSize: 9,
    orientation: "landscape" as const,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  /* --- Roller: ekrandaki gibi satırlar izinler, sütunlar roller --- */
  {
    const sheet = workbook.addWorksheet("Roller", {
      views: [{ state: "frozen", xSplit: 2, ySplit: 1 }],
      pageSetup: page,
    });
    sheet.columns = [
      { width: 40 },
      { width: 30 },
      ...roles.map(() => ({ width: 14 })),
      { width: 9 },
    ];

    const header = sheet.addRow(["İzin", "Sayfa", ...roles.map((r) => r.name), "Toplam"]);
    header.height = 36;
    header.eachCell((cell, col) => {
      cell.fill = fill(HEADER);
      cell.font = { ...font, bold: true };
      cell.alignment = {
        vertical: "middle",
        horizontal: col > 2 ? "center" : "left",
        wrapText: true,
      };
      cell.border = border;
    });

    for (const group of GROUPS) {
      const groupRow = sheet.addRow([group.title]);
      sheet.mergeCells(groupRow.number, 1, groupRow.number, roles.length + 3);
      groupRow.getCell(1).fill = fill(GROUP);
      groupRow.getCell(1).font = { ...font, bold: true };

      for (const permission of group.permissions) {
        const values = roles.map((role) =>
          (!role.isSystem && BASE_PERMISSIONS.includes(permission)) ||
          role.permissions.includes(permission)
            ? "✓"
            : "",
        );
        const row = sheet.addRow([
          PERMISSION_CATALOG[permission].label,
          pagesForPermission(permission).join(", ") || "Sayfa içi işlem",
          ...values,
          `${values.filter(Boolean).length} / ${roles.length}`,
        ]);
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          cell.font = font;
          cell.alignment = {
            vertical: "middle",
            horizontal: col > 2 ? "center" : "left",
            wrapText: col <= 2,
          };
          cell.border = border;
        });
      }
    }
  }

  /* --- Kişiler: ekrandaki gibi satırlar kişiler, sütunlar izinler (grup başlığı üstte) --- */
  {
    const activePeople = people
      .filter((p) => p.isActive)
      .sort((a, b) => fullName(a).localeCompare(fullName(b), "tr"));
    const permissions = GROUPS.flatMap((g) => g.permissions);
    const lastOfGroup = new Set(GROUPS.map((g) => g.permissions[g.permissions.length - 1]));

    const sheet = workbook.addWorksheet("Kişiler", {
      views: [{ state: "frozen", xSplit: 2, ySplit: 2 }],
      pageSetup: page,
    });
    sheet.columns = [{ width: 28 }, { width: 24 }, ...permissions.map(() => ({ width: 5 }))];

    // 1. satır: grup başlıkları (birleştirilmiş)
    const groupRow = sheet.addRow(["", "", ...permissions.map(() => "")]);
    let col = 3;
    for (const group of GROUPS) {
      const from = col;
      const to = col + group.permissions.length - 1;
      groupRow.getCell(from).value = group.title;
      if (to > from) sheet.mergeCells(groupRow.number, from, groupRow.number, to);
      col = to + 1;
    }
    sheet.mergeCells(1, 1, 2, 1);
    sheet.mergeCells(1, 2, 2, 2);
    groupRow.getCell(1).value = "Kişi";
    groupRow.getCell(2).value = "Rolleri";
    groupRow.height = 30;
    groupRow.eachCell({ includeEmpty: true }, (cell, index) => {
      cell.fill = fill(index > 2 ? GROUP : HEADER);
      cell.font = { ...font, bold: true };
      cell.alignment = {
        vertical: index > 2 ? "middle" : "bottom",
        horizontal: index > 2 ? "center" : "left",
        wrapText: true,
      };
      cell.border = border;
    });

    // 2. satır: izin adları dik
    // mergeCells 2. satırı zaten oluşturdu; addRow 3. satıra yazardı
    const permRow = sheet.getRow(2);
    permissions.forEach((p, i) => {
      permRow.getCell(i + 3).value = PERMISSION_CATALOG[p].label;
    });
    permRow.height = 170;
    permRow.eachCell({ includeEmpty: true }, (cell, index) => {
      cell.fill = fill(HEADER);
      cell.font = { ...font, bold: index <= 2 };
      cell.alignment = {
        vertical: "bottom",
        horizontal: index > 2 ? "center" : "left",
        textRotation: index > 2 ? 90 : 0,
        wrapText: true,
      };
      cell.border = {
        ...border,
        right: index > 2 && lastOfGroup.has(permissions[index - 3]) ? thick : thin,
      };
    });

    for (const person of activePeople) {
      const resolve = personCells.get(person.id);
      const row = sheet.addRow([
        fullName(person),
        roleNames(person, roles),
        ...permissions.map((permission) => {
          const cell = resolve?.(permission) ?? null;
          return cell === "role"
            ? "✓"
            : cell === "extra"
              ? "K"
              : cell === "inbox"
                ? "E"
                : cell === "blocked"
                  ? "–"
                  : "";
        }),
      ]);
      row.eachCell({ includeEmpty: true }, (cell, index) => {
        cell.font = font;
        cell.alignment = {
          vertical: "middle",
          horizontal: index > 2 ? "center" : "left",
        };
        cell.border = {
          ...border,
          right: index > 2 && lastOfGroup.has(permissions[index - 3]) ? thick : thin,
        };
        if (cell.value === "K") cell.fill = fill(EXTRA);
      });
    }

    sheet.addRow([]);
    sheet.addRow([
      "✓ rolünden geliyor · K kişiye özel · E ekip yöneticisi / rapor aldığı için açık · – verilmiş ama çalışma şekli yüzünden kapalı",
    ]);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const today = new Date().toISOString().slice(0, 10);
  const link = document.createElement("a");
  link.href = url;
  link.download = `yetki-matrisi-${today}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
