"use client";

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Info, Check, Eye, FileSpreadsheet, Loader2, Lock, Pencil, Plus, Search } from "lucide-react";

import type { ToastInput } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  fullName,
  INBOX_ACCESS_LABELS,
  INBOX_PERMISSION,
  LEAVE_BLOCK_LABELS,
  LEAVE_MODULE_PERMISSIONS,
  effectiveRoleIds,
  fetchRoles,
  logMatrixExport,
  permissionsFromAllRoles,
  sameSet,
  teamsGivingRole,
  UNDENIABLE_PERMISSIONS,
  updateRole,
  updateUserAccess,
  type Role,
  type UserAccess,
} from "@/lib/role-permissions";
import { cn } from "@/lib/utils";

import {
  groupedPermissions,
  IMPLIED_BY,
  impliedFrom,
  NEW_PERMISSIONS,
  pagesForPermission,
  PERMISSION_CATALOG,
  type CatalogGroup,
} from "../../../_lib/permission-catalog";
import {
  BASE_PERMISSIONS,
  type Permission,
} from "../../../_lib/permissions";

import { RoleAssignmentTable } from "./role-assignment-table";
import { AccessConfirmDialog, type AccessChange } from "./access-confirm-dialog";
import {
  PermissionCheckbox,
  SectionToggle,
  SUBGROUP_CLASS,
  ToggleAllButton,
  usePermissionSections,
} from "./permission-sections";

const GROUPS = groupedPermissions();

/** assign: Kişiler × Roller (kişiye rol verme) */
type Mode = "roles" | "people" | "assign";

/** Kişiler × İzinler'de kimler listelensin */
type HolderFilter = "all" | "with" | "without";

/** Kişide bu izin açık mı (nereden geldiği önemli değil; kapatılmış olan sayılmaz) */
function isOpenCell(cell: PersonCell): boolean {
  return cell === "role" || cell === "extra" || cell === "implied" || cell === "inbox";
}

/** Bu kadar sütuna kadar başlıklar yatay ve tam yazılır; fazlasında dik */
const WIDE_COLUMN_LIMIT = 9;

/** Kişi görünümünde bir hücrenin durumu */
type PersonCell =
  | "role" // rolünden geliyor
  | "extra" // kişiye özel verilmiş
  | "implied" // verilmiş başka bir izin bunu da açıyor
  | "inbox" // izin yok ama ekip yöneticisi / rapor aldığı için sayfa açık
  | "blocked" // işaretli ama çalışma şekli yüzünden kapalı (izin modülü)
  | "denied" // kişiye özel kapalı (rolünden / ekibinden gelse de)
  | null;

export function PermissionMatrix({
  roles,
  people,
  myRoleIds,
  canManage,
  onRolesChange,
  onEditPerson,
  showToast,
  onDirtyChange,
  currentUserId,
  onPeopleChange,
}: {
  roles: Role[];
  people: UserAccess[];
  /** Ekranı kullanan kişinin rolleri: bunların izinlerini değiştiremez */
  myRoleIds: number[];
  /** false: yalnız görüntüleme */
  canManage: boolean;
  onRolesChange: (roles: Role[]) => void;
  /** Kişi sütun başlığına tıklanınca: Kullanıcı rolleri sekmesine gider */
  onEditPerson: (personId: number) => void;
  showToast: (toast: ToastInput) => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** Ekranı kullanan kişi: kendi yetkisini değiştiremez */
  currentUserId: number;
  /** Telefonda kişiye özel izin kaydedilince güncellenen kişiler */
  onPeopleChange?: (updated: UserAccess[]) => void;
}) {
  const [mode, setMode] = useState<Mode>("roles");
  /** Roller görünümü: sol menüdeki gibi açılır kapanır gruplar ve izin araması */
  const sections = usePermissionSections();
  const [personQuery, setPersonQuery] = useState("");
  const query = mode === "roles" ? sections.query : personQuery;
  const setQuery = mode === "roles" ? sections.setQuery : setPersonQuery;
  const [roleFilter, setRoleFilter] = useState<number | "all">("all");
  const [permissionFilter, setPermissionFilter] = useState<Permission | "all">("all");
  const [holderFilter, setHolderFilter] = useState<HolderFilter>("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [isSaving, setIsSaving] = useState(false);
  /** "Kaydet"e basıldı: onay penceresi açık */
  const [isConfirming, setIsConfirming] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  /** Farenin üstünde olduğu sütun: Excel gibi bütün sütun renklenir */
  const [hoverCol, setHoverCol] = useState<string | null>(null);
  // İzin sütunu: rollerden artan genişliği alır, rol eklendikçe daralır
  // (en az NAME_WIDTH_MIN); elle sürüklenirse o genişlikte kalır.
  const {
    width: nameWidth,
    startDrag: startNameDrag,
    reset: resetNameWidth,
    attachContainer,
  } = useResizableWidth(
    roles.length * ROLE_COLUMN_WIDTH + TOTAL_COLUMN_WIDTH,
  );
  /** Adına dokunulan kişi: satırı işaretli kalır (tekrar dokununca kalkar) */
  const [pinnedId, setPinnedId] = useState<number | null>(null);
  /** Telefon görünümü: tek seferde bir rol / bir kişi gösterilir */
  const [mobileRoleId, setMobileRoleId] = useState<number | null>(null);
  const [mobilePersonId, setMobilePersonId] = useState<number | null>(null);
  /** Telefonda kişiye özel izin taslakları: kişi id → kişiye özel izinler */
  const [extraDraft, setExtraDraft] = useState<Record<number, Permission[]>>({});

  /** Kişiye özel kapatma taslakları: rolünden gelse de bu kişide kapalı olacaklar */
  const [deniedDraft, setDeniedDraft] = useState<Record<number, Permission[]>>({});
  /** Rol verme taslakları: kişi id → kişinin KENDİ rolleri (ekipten gelenler hariç) */
  const [roleDraft, setRoleDraft] = useState<Record<number, number[]>>({});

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
  const rolesDirty = changedRoles.length > 0;

  const adminRoleIds = roles.filter((r) => r.isSystem).map((r) => r.id);
  function extrasOf(person: UserAccess): Permission[] {
    return extraDraft[person.id] ?? person.extraPermissions;
  }
  /** Kullanıcı rolleri sekmesindeki kuralın aynısı */
  function isPersonReadOnly(person: UserAccess): boolean {
    return (
      !canManage ||
      person.id === currentUserId ||
      (!iAmAdmin && person.roleIds.some((id) => adminRoleIds.includes(id)))
    );
  }
  // Güncelleme önceki taslaktan hesaplanır, işlevler sabit kalır: tıklayınca
  // bütün tablo değil yalnız o kişinin satırı yeniden çizilir
  const toggleExtra = useCallback((person: UserAccess, permission: Permission) => {
    setExtraDraft((current) => ({
      ...current,
      [person.id]: toggled(current[person.id] ?? person.extraPermissions, permission),
    }));
  }, []);
  /** Rolünden / ekibinden gelen izni yalnız bu kişide kapat ya da yeniden aç */
  const toggleDenied = useCallback((person: UserAccess, permission: Permission) => {
    setDeniedDraft((current) => ({
      ...current,
      [person.id]: toggled(current[person.id] ?? person.deniedPermissions ?? [], permission),
    }));
  }, []);
  // Üst ekran her çizildiğinde değişen işlevi satırlara sabit geçir
  const editPersonRef = useRef(onEditPerson);
  useEffect(() => {
    editPersonRef.current = onEditPerson;
  }, [onEditPerson]);
  const editPerson = useCallback((personId: number) => editPersonRef.current(personId), []);
  function deniedOf(person: UserAccess): Permission[] {
    return deniedDraft[person.id] ?? person.deniedPermissions ?? [];
  }
  function roleIdsOf(person: UserAccess): number[] {
    return roleDraft[person.id] ?? person.roleIds;
  }
  function toggleRole(person: UserAccess, roleId: number) {
    if (isPersonReadOnly(person) || (adminRoleIds.includes(roleId) && !iAmAdmin)) return;
    setRoleDraft((current) => {
      const list = current[person.id] ?? person.roleIds;
      return {
        ...current,
        [person.id]: list.includes(roleId)
          ? list.filter((id) => id !== roleId)
          : [...list, roleId],
      };
    });
  }
  const dirtyPeople = people.filter(
    (person) =>
      !sameSet(roleIdsOf(person), person.roleIds) ||
      !sameSet(extrasOf(person), person.extraPermissions) ||
      !sameSet(deniedOf(person), person.deniedPermissions ?? []),
  );
  const peopleDirty = dirtyPeople.length > 0;
  const isDirty = rolesDirty || peopleDirty;
  /** Kaydet çubuğu açık görünümdeki değişikliğe göre */
  const viewDirty = mode === "roles" ? rolesDirty : peopleDirty;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  /** Bu rolün bu iznini değiştirebilir mi? Kurallar Roller sekmesiyle aynı. */
  function canEdit(role: Role, permission: Permission): boolean {
    if (isSaving || !canManage) return false;
    if (role.isSystem) return iAmAdmin && permission !== "permissions:manage";
    // Kendi rolünden "Yetki ver" kaldırılamaz: kişi kendini dışarıda bırakmasın
    if (
      permission === "permissions:manage" &&
      myRoleIds.includes(role.id) &&
      role.permissions.includes(permission)
    ) {
      return false;
    }
    return !BASE_PERMISSIONS.includes(permission);
  }

  /** Hücrede işaret var mı (herkese açık izinler Admin dışındaki her rolde işaretli) */
  function isOn(role: Role, permission: Permission): boolean {
    if (!role.isSystem && BASE_PERMISSIONS.includes(permission)) return true;
    return (draft[role.id] ?? role.permissions).includes(permission);
  }

  /** Hücrede kaydedilmemiş değişiklik var mı */
  function isCellChanged(role: Role, permission: Permission): boolean {
    const saved =
      (!role.isSystem && BASE_PERMISSIONS.includes(permission)) ||
      role.permissions.includes(permission);
    return isOn(role, permission) !== saved;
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

  /** Onay penceresinde yazan değişiklikler: kime ne verilecek, ne kapatılacak */
  function pendingChanges(): AccessChange[] {
    if (mode === "roles") {
      return changedRoles.map((role) => {
        const next = draft[role.id] ?? role.permissions;
        return {
          id: role.id,
          name: role.name,
          // Rolü ekibinden alanlar da etkilenir
          people: people
            .filter((person) => person.isActive && effectiveRoleIds(person).includes(role.id))
            .map((person) => ({
              id: person.id,
              name: fullName(person),
              team: person.roleIds.includes(role.id)
                ? undefined
                : teamsGivingRole(person, role.id).join(", "),
            }))
            .sort((a, b) => a.name.localeCompare(b.name, "tr")),
          added: missingFrom(role.permissions, next),
          removed: missingFrom(next, role.permissions),
        };
      });
    }
    return dirtyPeople.map((person) => {
      const denied = person.deniedPermissions ?? [];
      const nextRoles = roleIdsOf(person);
      const namesOf = (ids: number[]) =>
        roles.filter((role) => ids.includes(role.id)).map((role) => role.name);
      return {
        addedRoles: namesOf(nextRoles.filter((id) => !person.roleIds.includes(id))),
        removedRoles: namesOf(person.roleIds.filter((id) => !nextRoles.includes(id))),
        becomesAdmin: adminRoleIds.some(
          (id) => nextRoles.includes(id) && !person.roleIds.includes(id),
        ),
        leftWithoutRole:
          effectiveRoleIds(person).length > 0 &&
          effectiveRoleIds({ ...person, roleIds: nextRoles }).length === 0,
        id: person.id,
        name: fullName(person),
        detail: roleNames(person, roles),
        // Verilen + yeniden açılan / kaldırılan + bu kişide kapatılan
        added: [
          ...missingFrom(person.extraPermissions, extrasOf(person)),
          ...missingFrom(deniedOf(person), denied),
        ],
        removed: [
          ...missingFrom(extrasOf(person), person.extraPermissions),
          ...missingFrom(denied, deniedOf(person)),
        ],
      };
    });
  }

  function resetPeople() {
    setExtraDraft({});
    setDeniedDraft({});
    setRoleDraft({});
  }

  async function savePeople() {
    setIsSaving(true);
    const saved: UserAccess[] = [];
    try {
      for (const person of dirtyPeople) {
        saved.push(
          await updateUserAccess(person.id, {
            roleIds: roleIdsOf(person),
            extraPermissions: extrasOf(person),
            // Dokunulmadıysa gönderilmez: sunucu mevcut kapatmaları olduğu gibi bırakır
            ...(deniedDraft[person.id] ? { deniedPermissions: deniedOf(person) } : {}),
          }),
        );
      }
      showToast({
        kind: "success",
        title:
          saved.length === 1
            ? `${fullName(saved[0])} kaydedildi.`
            : `${saved.length} kişi kaydedildi.`,
        description: "Sayfayı yenilediğinde yeni menüsünü görür.",
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Bazı kişiler kaydedilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      // Kaydedilenler listeye yazılır ve taslaktan çıkar; hata olursa kalanlar taslakta durur
      if (saved.length > 0) {
        const savedIds = new Set(saved.map((person) => String(person.id)));
        const keepUnsaved = <T,>(draft: Record<number, T>): Record<number, T> =>
          Object.fromEntries(Object.entries(draft).filter(([id]) => !savedIds.has(id)));
        // Rollerdeki kişi sayıları değişti. Roller görünümünde kaydedilmemiş
        // değişiklik varsa yenilenmez: yenilemek o taslağı silerdi.
        if (!rolesDirty && saved.some((person) => roleDraft[person.id])) {
          void fetchRoles().then(onRolesChange).catch(() => {});
        }
        setRoleDraft(keepUnsaved);
        setExtraDraft(keepUnsaved);
        setDeniedDraft(keepUnsaved);
        onPeopleChange?.(saved);
      }
      setIsSaving(false);
    }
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

  // Grup filtresi yalnız Kişiler görünümünde; Roller'de gruplar açılıp kapanır
  const groups = useMemo(
    () =>
      GROUPS.filter((g) => groupFilter === "all" || g.title === groupFilter)
        .map((g) =>
          permissionFilter === "all"
            ? g
            : { ...g, permissions: g.permissions.filter((p) => p === permissionFilter) },
        )
        .filter((g) => g.permissions.length > 0),
    [groupFilter, permissionFilter],
  );
  const wideColumns =
    groups.reduce((sum, group) => sum + group.permissions.length, 0) <= WIDE_COLUMN_LIMIT;
  const rowCount = mode === "roles" ? sections.sections.length : groups.length;

  // Kişilerin etkin izinleri (rollerden + kişiye özel), kaydedilmiş rollere göre
  const personCells = useMemo(() => {
    const map = new Map<number, (permission: Permission) => PersonCell>();
    for (const person of people) {
      map.set(person.id, cellResolver(person, roles));
    }
    return map;
  }, [people, roles]);

  /** Kaydedilmemiş değişikliği olan kişiler: filtreye uymasa da listeden kaybolmaz */
  const draftIds = useMemo(
    () => new Set([...Object.keys(extraDraft), ...Object.keys(deniedDraft), ...Object.keys(roleDraft)].map(Number)),
    [extraDraft, deniedDraft, roleDraft],
  );

  const visiblePeople = useMemo(
    () =>
      people
        .filter((p) => p.isActive)
        .filter((p) => roleFilter === "all" || effectiveRoleIds(p).includes(roleFilter))
        .filter((p) => mode === "roles" || !personQuery.trim() || normalize(fullName(p)).includes(normalize(personQuery)))
        .filter((p) => {
          if (mode !== "people" || holderFilter === "all" || draftIds.has(p.id)) return true;
          const cellOf = personCells.get(p.id);
          // Herkese açık izinler (ör. Ana sayfa) sayılmaz, yoksa herkes "yetkili" çıkar
          const has = groups.some((g) =>
            g.permissions.some(
              (permission) =>
                (permissionFilter !== "all" || !BASE_PERMISSIONS.includes(permission)) &&
                isOpenCell(cellOf?.(permission) ?? null),
            ),
          );
          return has === (holderFilter === "with");
        })
        .sort((a, b) => fullName(a).localeCompare(fullName(b), "tr")),
    [people, roleFilter, mode, personQuery, holderFilter, permissionFilter, groups, personCells, draftIds],
  );

  const mobileRole = roles.find((r) => r.id === mobileRoleId) ?? roles[0];
  const mobilePerson =
    visiblePeople.find((p) => p.id === mobilePersonId) ?? visiblePeople[0];
  const mobileReadOnly = mobilePerson ? isPersonReadOnly(mobilePerson) : true;

  async function exportExcel() {
    setIsExporting(true);
    try {
      // Önce kayda geçer: kayıt isteği ulaşmazsa dosya da verilmez
      await logMatrixExport();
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
      className="min-w-0 overflow-clip rounded-xl border border-border bg-card md:flex md:min-h-0 md:flex-1 md:flex-col"
    >
      {/* Araç çubuğu */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5 sm:px-3 lg:justify-start">
        {/* Bilgisayarda filtreler ve Excel aynı sırada akar: dar ekranda üçüncü satır açılmaz */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 lg:contents">
          <div
            role="group"
            aria-label="Sütunlar"
            className="flex rounded-lg border border-border bg-secondary/40 p-0.5"
          >
            {(
              [
                ["roles", "Roller × İzinler"],
                ["people", "Kişiler × İzinler"],
                ["assign", "Kişiler × Roller"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => {
                  setMode(value);
                  sections.setQuery("");
                  setPersonQuery("");
                }}
                className={cn(
                  "h-8 whitespace-nowrap rounded-md px-2 text-[13px] transition-colors sm:px-3",
                  mode === value
                    ? "bg-card font-medium shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Telefonda Kişiler görünümünde gizli: kişi zaten aşağıdaki "Kişi" listesinden seçiliyor */}
          <label
            className={cn(
              "h-8 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 sm:flex sm:flex-none",
              mode === "people" ? "hidden sm:w-36 sm:min-w-0" : "flex sm:w-52",
            )}
          >
            <Search className="size-4 shrink-0 text-subtle" aria-hidden />
            <span className="sr-only">{mode === "roles" ? "İzin ara" : "Kişi ara"}</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={mode === "roles" ? "İzin ya da sayfa ara" : "Kişi ara"}
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </label>

          {mode === "roles" && <ToggleAllButton state={sections} />}

          {mode !== "roles" && (
            <>
              {mode === "people" && (
              <label className="flex h-8 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 text-sm">
                <span className="text-xs text-muted-foreground">Grup</span>
                <select
                  value={groupFilter}
                  onChange={(event) => {
                    setGroupFilter(event.target.value);
                    // Seçili izin başka gruptaysa tablo boş kalmasın
                    setPermissionFilter("all");
                  }}
                  className="h-full max-w-[180px] bg-transparent text-sm outline-none lg:w-[92px] 2xl:w-auto 2xl:max-w-[150px]"
                >
                  <option value="all">Hepsi</option>
                  {GROUPS.map((group) => (
                    <option key={group.title} value={group.title}>
                      {group.title}
                    </option>
                  ))}
                </select>
              </label>
              )}
              {mode === "people" && (
                <label className="flex h-8 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 text-sm">
                  <span className="text-xs text-muted-foreground">İzin</span>
                  <select
                    value={permissionFilter}
                    onChange={(event) => setPermissionFilter(event.target.value as Permission | "all")}
                    className="h-full max-w-[180px] bg-transparent text-sm outline-none lg:w-[92px] 2xl:w-auto 2xl:max-w-[150px]"
                  >
                    <option value="all">Hepsi</option>
                    {GROUPS.filter((g) => groupFilter === "all" || g.title === groupFilter).map((group) => (
                      <optgroup key={group.title} label={group.title}>
                        {group.permissions.map((permission) => (
                          <option key={permission} value={permission}>
                            {PERMISSION_CATALOG[permission].label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              )}
              {mode === "people" && (
                <label
                  className={cn(
                    "flex h-8 items-center gap-2 rounded-lg border px-2.5 text-sm",
                    holderFilter === "all" ? "border-input bg-popover" : "border-chart-4 bg-accent",
                  )}
                >
                  <span className="text-xs text-muted-foreground">Göster</span>
                  <select
                    value={holderFilter}
                    onChange={(event) => setHolderFilter(event.target.value as HolderFilter)}
                    title="Seçili grup ya da izne göre listeler. Herkese açık izinler (ör. Ana sayfa) sayılmaz."
                    className="h-full bg-transparent text-sm outline-none"
                  >
                    <option value="all">Tüm kişiler</option>
                    <option value="with">Yetkisi olanlar</option>
                    <option value="without">Yetkisi olmayanlar</option>
                  </select>
                </label>
              )}
              <label className="flex h-8 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 text-sm">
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
            </>
          )}
        </div>

        <span
          title={
            mode === "assign"
              ? "Kutuya tıkla: rolü o kişiye ver ya da al. Bir kişinin birden fazla rolü olabilir.\n" +
                "E: rol ekibinden geliyor, Ekipler sekmesinden değişir.\n" +
                "Kaydet'e basıp onaylayana kadar hiçbir şey değişmez."
            : mode === "people"
              ? "Boş kutuya tıkla: izni yalnız o kişiye verir (K).\n" +
                "Rolünden gelen işarete tıkla: rol değişmez, izin yalnız o kişide kapanır (×).\n" +
                "Tekrar tıklayınca geri alınır. Kaydet'e basana kadar hiçbir şey değişmez.\n" +
                "Kişinin adına tıkla: satırı işaretli kalır. Kalem: rollerini değiştir."
              : "Gruba tıkla: izinleri açılır. Kutuya tıkla: izni aç / kapat. İzin adına tıkla: o izni bütün rollerde aç / kapat.\n" +
            "Değiştiremediğin hücreler soluk görünür (Admin, herkese açık izinler, kendi rolündeki Yetki ver)."
          }
          className={cn(
            "ml-auto hidden cursor-help items-center gap-1 text-xs text-muted-foreground",
            // Tıklamayı anlatır; yalnız görüntüleyende tıklanacak bir şey yok
            canManage && "sm:inline-flex",
          )}
        >
          <Info className="size-3.5" aria-hidden />
          Nasıl kullanılır?
        </span>
        <Button
          variant="outline"
          className="h-8 gap-2"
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
      {/* Telefonda gizli: listede her satırın altında zaten "Rolünden geliyor", "Kişiye özel" gibi yazıyor */}
      {/* Rollerde açıklama satırı yok (yer kaplamasın): araç çubuğundaki ⓘ simgesinin üzerinde yazar */}
      <div
        className={cn(
          "hidden flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-secondary/30 px-3 py-0.5 text-[11px] text-muted-foreground",
          mode === "people" && "sm:flex",
        )}
      >
        {mode !== "people" ? null : (
          <>
            <Legend cell="role" text="Rolünden geliyor" />
            <Legend cell="extra" text="Kişiye özel" />
            <Legend cell="inbox" text="Ekip yöneticisi / rapor aldığı için açık" />
            <Legend cell="blocked" text="Verilmiş ama çalışma şekli yüzünden kapalı" />
            <Legend cell="denied" text="Kişiye özel kapalı" />
            {canManage && (
              <span className="font-medium text-foreground">Kutuya tıkla: yetkiyi o kişiye ver ya da kapat.</span>
            )}
          </>
        )}
      </div>

      {/* Kişiler × Roller: telefonda da aynı tablo, yana kayar */}
      {mode === "assign" && (
        <div className="relative max-h-[calc(100dvh-300px)] min-h-[320px] overflow-auto overscroll-contain md:max-h-none md:min-h-[200px] md:flex-1">
          <RoleAssignmentTable
            people={visiblePeople}
            roles={roles}
            roleIdsOf={roleIdsOf}
            readOnlyReason={(person) =>
              !isPersonReadOnly(person) || !canManage
                ? null
                : person.id === currentUserId
                  ? "Kendi rolünü değiştiremezsin; bunu başka bir yetkili yapmalı"
                  : "Admin olan birinin rollerini yalnızca Admin değiştirir"
            }
            canGiveAdmin={iAmAdmin}
            isSaving={isSaving}
            canManage={canManage}
            onToggle={toggleRole}
          />
        </div>
      )}

      {/* Telefon: tablo yerine liste. Üstten rol (ya da kişi) seçilir, altında izinler. */}
      <div className={cn("sm:hidden", mode === "assign" && "hidden")}>
        {rowCount === 0 || (mode === "people" && !mobilePerson) ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {rowCount === 0 ? "Bu filtreye uyan izin yok." : "Bu filtreye uyan kişi yok."}
          </p>
        ) : mode === "roles" ? (
          mobileRole && (
            <>
              <div
                role="tablist"
                aria-label="Rol seç"
                className="flex gap-1.5 overflow-x-auto border-b border-border px-3 py-2"
              >
                {roles.map((role) => {
                  const selected = role.id === mobileRole.id;
                  const changed = changedRoles.some((r) => r.id === role.id);
                  return (
                    <button
                      key={role.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setMobileRoleId(role.id)}
                      className={cn(
                        "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors",
                        selected
                          ? "border-chart-4 bg-chart-4 font-medium text-white"
                          : "border-border bg-card text-foreground",
                      )}
                    >
                      {role.name}
                      <span className={cn("text-[11px] tabular-nums", selected ? "text-white/80" : "text-subtle")}>
                        {role.userCount}
                      </span>
                      {canManage && role.isSystem && (
                        <Lock className="size-3 shrink-0" aria-label="Değiştirilemez" />
                      )}
                      {changed && <span className="size-1.5 rounded-full bg-warning" title="Kaydedilmedi" />}
                    </button>
                  );
                })}
              </div>

              {sections.sections.map((section) => (
                <section key={section.title} aria-label={section.title}>
                  <SectionToggle
                    section={section}
                    isOpen={sections.isOpen(section.title)}
                    onToggle={() => sections.toggle(section.title)}
                    count={section.permissions.filter((p) => isOn(mobileRole, p)).length}
                    changed={section.permissions.some((p) => isCellChanged(mobileRole, p))}
                    className={cn(
                      "min-h-12 border-b border-border px-3",
                      sections.isOpen(section.title) ? "bg-accent font-semibold" : "bg-card",
                    )}
                  />
                  {sections.isOpen(section.title) && (
                  section.groups.map((group) => (
                  <Fragment key={group.title}>
                  {section.groups.length > 1 && (
                    <h4 className={cn("border-b border-b-border px-3 py-1.5 text-xs", SUBGROUP_CLASS)}>
                      {group.title}
                    </h4>
                  )}
                  <ul>
                    {group.permissions.map((permission) => {
                      const info = PERMISSION_CATALOG[permission];
                      const pages = pagesForPermission(permission);
                      const on = isOn(mobileRole, permission);
                      const editable = canEdit(mobileRole, permission);
                      const changed = isCellChanged(mobileRole, permission);
                      return (
                        <li key={permission}>
                          <label
                            className={cn(
                              "flex min-h-12 items-center gap-3 border-b border-border px-3 py-2",
                              changed && "bg-warning-muted",
                              editable ? "cursor-pointer" : "cursor-default",
                            )}
                          >
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="flex items-center gap-1 text-[13px] leading-snug font-medium">
                                {info.label}
                                <PermissionLabelExtras permission={permission} />
                              </span>
                              <span className="truncate text-[11px] text-subtle">
                                {pages.join(", ")}
                              </span>
                            </span>
                            <PermissionCheckbox
                              checked={on}
                              disabled={!editable}
                              onChange={() => setCell(mobileRole.id, permission, !on)}
                              aria-label={`${mobileRole.name}: ${info.label}`}
                              className="size-5"
                            />
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  </Fragment>
                  )))}
                </section>
              ))}
            </>
          )
        ) : (
          mobilePerson && (
            <>
              {/* Kişi seçimi: aşağı kaydırırken üstte sabit kalır */}
              <div className="sticky top-14 z-20 flex h-[76px] flex-col justify-center gap-1 border-b border-border bg-card px-3">
                <div className="flex items-center gap-2">
                  <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-popover px-2.5">
                    <span className="text-xs text-muted-foreground">Kişi</span>
                    <select
                      value={mobilePerson.id}
                      onChange={(event) => setMobilePersonId(Number(event.target.value))}
                      className="h-full min-w-0 flex-1 bg-transparent text-sm font-medium outline-none"
                    >
                      {visiblePeople.map((person) => (
                        <option key={person.id} value={person.id}>
                          {fullName(person)}
                          {person.isActive ? "" : " (pasif)"}
                          {dirtyPeople.some((d) => d.id === person.id) ? " •" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    variant="outline"
                    className="h-10 gap-1.5"
                    onClick={() => onEditPerson(mobilePerson.id)}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                    Roller
                  </Button>
                </div>
                <p className="truncate text-[11px] text-muted-foreground">
                  {!mobilePerson.isActive
                    ? "Pasif"
                    : `Rolleri: ${roleNames(mobilePerson, roles) || "yok"}`}
                  {canManage &&
                    mobileReadOnly &&
                    (mobilePerson.id === currentUserId
                      ? " · Kendi yetkini değiştiremezsin"
                      : " · Admin'in yetkisini yalnızca Admin değiştirir")}
                </p>
              </div>

              {groups.map((group) => {
                const extras = extrasOf(mobilePerson);
                const resolve = cellResolver(
                  withDrafts(
                    mobilePerson,
                    extraDraft[mobilePerson.id],
                    deniedDraft[mobilePerson.id],
                    roleDraft[mobilePerson.id],
                  ),
                  roles,
                );
                return (
                  <section key={group.title}>
                    <h3 className="sticky top-[132px] z-10 border-b border-border bg-muted px-3 py-1.5 text-[11px] font-bold tracking-wide text-chart-4 uppercase">
                      {group.title}
                    </h3>
                    <ul>
                      {group.permissions.map((permission) => {
                        const cell = resolve(permission);
                        const info = PERMISSION_CATALOG[permission];
                        const isExtra = extras.includes(permission);
                        // Rolden gelen izin buradan kaldırılamaz (rolü değiştirmek gerekir)
                        // Kişiye özel kapalı izin Kullanıcı rolleri'nden açılır
                        const fromRole = cell === "implied" || (cell === "role" || cell === "denied" || (cell === "blocked" && !isExtra));
                        const changed = isExtra !== mobilePerson.extraPermissions.includes(permission);
                        const toggle = !fromRole && !mobileReadOnly && !isSaving;
                        return (
                          <li key={permission}>
                            <label
                              className={cn(
                                "flex min-h-12 items-center gap-3 border-b border-border px-3 py-2",
                                (cell === "extra" || changed) && "bg-warning-muted",
                                toggle ? "cursor-pointer" : "cursor-default",
                              )}
                            >
                              <span className="flex min-w-0 flex-1 flex-col">
                                <span className="flex items-center gap-1 text-[13px] leading-snug font-medium">
                                  {info.label}
                                  <PermissionLabelExtras permission={permission} />
                                </span>
                                <span className="text-[11px] text-subtle">
                                  {cell === "role"
                                    ? BASE_PERMISSIONS.includes(permission)
                                      ? "Herkese açık"
                                      : "Rolünden geliyor"
                                    : cell === "extra"
                                      ? "Kişiye özel"
                                      : cell === "inbox"
                                        ? "Ekip yöneticisi / rapor aldığı için açık"
                                        : cell === "implied"
                                          ? "Başka bir izinle açık"
                                        : cell === "blocked"
                                          ? "Çalışma şekli yüzünden kapalı"
                                          : cell === "denied"
                                            ? "Kişiye özel kapalı (Kullanıcı rolleri'nden açılır)"
                                            : "Yok"}
                                </span>
                              </span>
                              {fromRole ? (
                                <span className="flex size-6 shrink-0 items-center justify-center">
                                  <CellMark
                                    cell={cell}
                                    label={`${fullName(mobilePerson)}: ${info.label}`}
                                    person={mobilePerson}
                                  />
                                </span>
                              ) : (
                                <PermissionCheckbox
                                  checked={isExtra}
                                  disabled={!toggle}
                                  onChange={() => toggleExtra(mobilePerson, permission)}
                                  aria-label={`${fullName(mobilePerson)}: ${info.label} (kişiye özel)`}
                                  tone="extra"
                                  className="size-5"
                                />
                              )}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </>
          )
        )}
      </div>

      {/* Tablo (tablet ve bilgisayar): kendi içinde kayar, başlıklar ve ilk sütun sabit kalır */}
      {/* relative: hücrelerdeki ekran okuyucu yazıları (sr-only, absolute) tablonun dışına taşıp sayfayı uzatmasın */}
      <div
        ref={attachContainer}
        className={cn(
          "relative hidden max-h-[calc(100vh-300px)] min-h-[320px] overflow-auto overscroll-contain md:max-h-none md:min-h-[200px] md:flex-1",
          mode !== "assign" && "sm:block",
        )}
      >
        {rowCount === 0 || (mode === "people" && visiblePeople.length === 0) ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {rowCount === 0 ? "Bu filtreye uyan izin yok." : "Bu filtreye uyan kişi yok."}
          </p>
        ) : mode === "roles" ? (
          // Tablo ekranı doldurmak için boşluğu izin sütununa vermesin (w-max, min-w-full yok)
          <table className="w-max border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th
                  scope="col"
                  style={{ width: nameWidth, minWidth: nameWidth, maxWidth: nameWidth }}
                  className="sticky top-0 left-0 z-30 border-r border-b border-border bg-secondary px-3 py-1 text-left align-bottom text-xs font-semibold text-muted-foreground"
                >
                  İzin / sayfa
                  {/* Kenarı sürükleyerek genişlik ayarlanır; çift tıklayınca ilk hâline döner */}
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="İzin sütununun genişliği"
                    title="Sürükleyerek genişlet / daralt (çift tık: ekrana göre otomatik)"
                    onPointerDown={startNameDrag}
                    onDoubleClick={resetNameWidth}
                    className="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize touch-none hover:bg-chart-4/30 active:bg-chart-4/50"
                  />
                </th>
                {roles.map((role) => {
                  const changed = changedRoles.some((r) => r.id === role.id);
                  return (
                    <th
                      key={role.id}
                      scope="col"
                      className={cn(
                        "sticky top-0 z-20 w-[80px] max-w-[80px] min-w-[80px] border-r border-b border-border px-1 py-0.5 align-bottom",
                        hoverCol === `r${role.id}` ? "bg-accent" : "bg-secondary",
                      )}
                    >
                      <span className="flex flex-col items-center gap-0.5 text-center">
                        <span className="flex items-center justify-center gap-1 text-[11px] leading-tight font-semibold">
                          {role.name}
                          {canManage && role.isSystem && (
                            <Lock
                              className="size-3 shrink-0 text-subtle"
                              aria-label="Sabit rol"
                            />
                          )}
                        </span>
                        <span className="text-[10px] font-normal text-subtle tabular-nums">
                          {role.userCount} kişi
                          {(role.teamCount ?? 0) > 0 && ` · ${role.teamCount} ekip`}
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
                  className="sticky top-0 z-20 w-[52px] max-w-[52px] min-w-[52px] border-b border-border bg-secondary px-2 py-1 align-bottom text-xs font-semibold text-muted-foreground"
                >
                  Toplam
                </th>
              </tr>
            </thead>

            {sections.sections.map((section) => {
              const isOpen = sections.isOpen(section.title);
              return (
              <tbody key={section.title} onMouseLeave={() => setHoverCol(null)}>
                {/* Grup satırı: kapalıyken de her rolde kaç iznin açık olduğu görünür */}
                <tr className="group">
                  <th
                    scope="rowgroup"
                    style={{ width: nameWidth, minWidth: nameWidth, maxWidth: nameWidth }}
                    className={cn(
                      "sticky left-0 z-10 border-r border-b border-border p-0 text-left group-hover:bg-accent",
                      isOpen ? "bg-accent" : "bg-muted",
                    )}
                  >
                    <SectionToggle
                      section={section}
                      isOpen={isOpen}
                      onToggle={() => sections.toggle(section.title)}
                      changed={roles.some((r) => section.permissions.some((p) => isCellChanged(r, p)))}
                      className="h-[30px] px-2 text-[13px] font-bold"
                    />
                  </th>
                  {roles.map((role) => {
                    const count = section.permissions.filter((p) => isOn(role, p)).length;
                    return (
                      <td
                        key={role.id}
                        title={`${role.name}: ${section.title} içinde ${count} / ${section.permissions.length} izin açık`}
                        className={cn(
                          "border-r border-b border-border px-1 text-center text-[11px] tabular-nums group-hover:bg-accent",
                          isOpen ? "bg-accent" : "bg-muted",
                          count > 0 ? "font-semibold text-chart-4" : "text-subtle",
                        )}
                      >
                        {count > 0 ? `${count} / ${section.permissions.length}` : "–"}
                      </td>
                    );
                  })}
                  <td
                    className={cn(
                      "border-b border-border group-hover:bg-accent",
                      isOpen ? "bg-accent" : "bg-muted",
                    )}
                  />
                </tr>

                {isOpen && section.groups.map((group) => (
                  <Fragment key={group.title}>
                {/* Tek alt grubu olan başlıkta aynı ad ikinci kez yazılmaz */}
                {section.groups.length > 1 && (
                  <tr>
                    {/* Zemin iki katlı: sabit sütunun altından kayan hücreler görünmesin */}
                    <th
                      scope="rowgroup"
                      className="sticky left-0 z-10 border-r border-b border-border bg-card p-0 text-left"
                    >
                      <span className={cn("ml-5 flex h-6 items-center px-2 text-xs", SUBGROUP_CLASS)}>
                        {group.title}
                      </span>
                    </th>
                    {roles.map((role) => {
                      const count = group.permissions.filter((p) => isOn(role, p)).length;
                      return (
                        <td
                          key={role.id}
                          className={cn(
                            "border-r border-b border-border bg-chart-4/10 px-1 text-center text-[11px] tabular-nums",
                            count > 0 ? "font-medium text-chart-4" : "text-subtle",
                          )}
                        >
                          {count > 0 ? `${count} / ${group.permissions.length}` : "–"}
                        </td>
                      );
                    })}
                    <td className="border-b border-border bg-chart-4/10" />
                  </tr>
                )}
                {group.permissions.map((permission) => {
                  const info = PERMISSION_CATALOG[permission];
                  const pages = pagesForPermission(permission);
                  const sub = pages.join(", ");
                  const editableCount = roles.filter((r) => canEdit(r, permission)).length;
                  const count = roles.filter((r) => isOn(r, permission)).length;
                  return (
                    <tr key={permission} className="group">
                      <th
                        scope="row"
                        style={{ width: nameWidth, minWidth: nameWidth, maxWidth: nameWidth }}
                        className="sticky left-0 z-10 border-r border-b border-border bg-card p-0 text-left font-normal group-hover:bg-secondary dark:group-hover:bg-accent"
                      >
                        {/* overflow-hidden: uzun sayfa adları hücreden taşarsa tablonun sağında boş alan oluşur */}
                        <span className="flex h-[26px] w-full min-w-0 items-center gap-1 overflow-hidden pr-2">
                          <button
                            type="button"
                            onClick={() => toggleRow(permission)}
                            disabled={editableCount === 0}
                            title={
                              editableCount === 0
                                ? info.note
                                : `Bu izni bütün rollerde aç / kapat${info.note ? `\n\n${info.note}` : ""}`
                            }
                            className={cn(
                              "flex h-full min-w-0 items-center gap-1.5 text-left enabled:cursor-pointer",
                              section.groups.length > 1 ? "pl-10" : "pl-8",
                            )}
                          >
                            <span className="min-w-0 truncate text-xs font-medium" title={info.label}>
                              {info.label}
                            </span>
                            <span className="min-w-0 shrink-[4] truncate text-[10px] text-subtle" title={sub}>
                              {sub}
                            </span>
                          </button>
                          <PermissionLabelExtras permission={permission} />
                        </span>
                      </th>
                      {roles.map((role) => {
                        const on = isOn(role, permission);
                        const editable = canEdit(role, permission);
                        const changed = isCellChanged(role, permission);
                        // Başka bir izinden kendiliğinden açık (ör. "Bütün görevleri yönet")
                        const implied = on ? null : impliedFrom(role.permissions, permission);
                        return (
                          <td
                            key={role.id}
                            onMouseEnter={() => setHoverCol(`r${role.id}`)}
                            className={cn(
                              "border-r border-b border-border p-0 text-center",
                              changed
                                ? "bg-warning-muted"
                                : hoverCol === `r${role.id}`
                                  ? "bg-secondary dark:bg-muted group-hover:bg-accent"
                                  : "bg-card group-hover:bg-secondary dark:group-hover:bg-accent",
                            )}
                          >
                            <label
                              className={cn(
                                "relative mx-auto flex h-[26px] w-full items-center justify-center",
                                editable ? "cursor-pointer" : "cursor-default",
                              )}
                            >
                              {implied ? (
                                <span
                                  role="img"
                                  aria-label={`${role.name}: ${info.label} (${PERMISSION_CATALOG[implied].label} ile açık)`}
                                  title={`"${PERMISSION_CATALOG[implied].label}" verildiği için kendiliğinden açık`}
                                  className="flex size-3.5 items-center justify-center rounded-[3px] border border-chart-4/40 bg-chart-4/20 text-chart-4"
                                >
                                  <Check className="size-2.5" aria-hidden />
                                </span>
                              ) : (
                                <PermissionCheckbox
                                  checked={on}
                                  disabled={!editable}
                                  onChange={() => setCell(role.id, permission, !on)}
                                  aria-label={`${role.name}: ${info.label}`}
                                />
                              )}
                              {changed && (
                                <span
                                  title="Kaydedilmedi"
                                  className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-warning"
                                />
                              )}
                            </label>
                          </td>
                        );
                      })}
                      <td className="border-b border-border bg-card px-1 text-center text-[11px] font-semibold text-muted-foreground tabular-nums group-hover:bg-secondary dark:group-hover:bg-accent">
                        {count} / {roles.length}
                      </td>
                    </tr>
                  );
                })}
                  </Fragment>
                ))}
              </tbody>
              );
            })}
          </table>
        ) : mode === "assign" ? null : (
          /* Kişiler: satırlar kişiler, sütunlar izinler (dik başlık, dar sütun) */
          <>
          {/* Sütun vurgusu tek CSS kuralıyla: fare gezdikçe binlerce hücre yeniden çizilmez */}
          {hoverCol && (
            <style>{`
              [data-people-matrix] td[data-col="${hoverCol}"][data-plain] { background-color: var(--secondary); }
              [data-people-matrix] tr:hover td[data-col="${hoverCol}"][data-plain] { background-color: var(--accent); }
            `}</style>
          )}
          <table data-people-matrix className="w-max border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th
                  scope="col"
                  rowSpan={2}
                  className="sticky top-0 left-0 z-30 w-[240px] min-w-[240px] border-r border-b border-border bg-secondary px-2.5 py-1 text-left align-bottom text-xs font-semibold text-muted-foreground"
                >
                  Kişi · {visiblePeople.length}
                  {visiblePeople.length !== people.length && ` / ${people.length}`}
                </th>
                {groups.map((group) => (
                  <th
                    key={group.title}
                    scope="colgroup"
                    colSpan={group.permissions.length}
                    className="sticky top-0 z-20 h-5 border-r-2 border-b border-border bg-muted px-1.5 text-left text-[10px] font-bold tracking-wide whitespace-nowrap text-chart-4 uppercase"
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
                          "sticky top-5 z-20 border-b border-border p-0 align-bottom",
                          wideColumns ? "w-[120px] min-w-[120px]" : "h-[118px] w-7 min-w-7",
                          last ? "border-r-2" : "border-r",
                          hoverCol === permission
                            ? "bg-accent font-semibold"
                            : "bg-secondary font-medium",
                        )}
                      >
                        <span
                          className={cn(
                            "text-[11px] leading-tight",
                            wideColumns
                              ? "block px-1.5 py-1.5 text-center"
                              : "mx-auto block max-h-[114px] overflow-hidden py-1 text-left text-ellipsis whitespace-nowrap [writing-mode:vertical-rl] rotate-180",
                          )}
                        >
                          {info.label}
                        </span>
                      </th>
                    );
                  }),
                )}
              </tr>
            </thead>
            <tbody
              onMouseLeave={() => setHoverCol(null)}
              onMouseOver={(event) => {
                const cell = (event.target as HTMLElement).closest<HTMLElement>("td[data-col]");
                setHoverCol(cell?.dataset.col ?? null);
              }}
            >
              {visiblePeople.map((person) => (
                <PersonRow
                  key={person.id}
                  person={person}
                  roles={roles}
                  groups={groups}
                  savedCell={personCells.get(person.id)}
                  extraDraft={extraDraft[person.id]}
                  deniedDraft={deniedDraft[person.id]}
                  roleDraft={roleDraft[person.id]}
                  pinned={pinnedId === person.id}
                  readOnly={isPersonReadOnly(person)}
                  isSelf={person.id === currentUserId}
                  canManage={canManage}
                  isSaving={isSaving}
                  onPin={setPinnedId}
                  onEditPerson={editPerson}
                  onToggleExtra={toggleExtra}
                  onToggleDenied={toggleDenied}
                />
              ))}
            </tbody>
          </table>
          </>
        )}
      </div>
      {/* Alt: kaydet */}
      <div
        className={cn(
          // Telefonda ekranın altına yapışır; tablet ve bilgisayarda tablonun altında sabit durur
          // (orada tablo kendi içinde kaydığı için yapışırsa tablonun üstüne biniyordu)
          "sticky bottom-0 z-20 flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-3 py-3 sm:static sm:z-auto sm:flex sm:px-3 sm:py-1.5",
          // Telefonda yalnızca kaydedilecek bir şey varsa görünür
          viewDirty ? "flex" : "hidden",
        )}
      >
        <p
          aria-live="polite"
          className={cn(
            "text-sm sm:text-xs",
            viewDirty ? "font-medium text-warning" : "hidden text-muted-foreground sm:block",
          )}
        >
          {mode !== "roles"
            ? peopleDirty
              ? `${dirtyPeople.length} kişide kaydedilmemiş değişiklik var: ${dirtyPeople.map(fullName).join(", ")}`
              : `${visiblePeople.length} kişi${canManage ? ". Değişiklik yok." : ""}`
            : rolesDirty
              ? `${changedRoles.length} rolde kaydedilmemiş değişiklik var: ${changedRoles.map((r) => r.name).join(", ")}`
              : canManage
                ? "Değişiklik yok."
                : `${roles.length} rol`}
        </p>
        {canManage && (mode === "roles" || peopleDirty) && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="h-9"
              disabled={!viewDirty || isSaving}
              onClick={() =>
                mode === "roles" ? setDraft(initialDraft(roles)) : resetPeople()
              }
            >
              Geri al
            </Button>
            <Button
              className="h-9 gap-2"
              disabled={!viewDirty || isSaving}
              onClick={() => setIsConfirming(true)}
            >
              {isSaving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Değişiklikleri kaydet
            </Button>
          </div>
        )}
      </div>

      <AccessConfirmDialog
        open={isConfirming}
        kind={mode === "roles" ? "roles" : "people"}
        changes={isConfirming ? pendingChanges() : []}
        onCancel={() => setIsConfirming(false)}
        onConfirm={() => {
          setIsConfirming(false);
          void (mode === "roles" ? save() : savePeople());
        }}
      />
    </section>
  );
}

/* ---------- Kişi satırı ---------- */

/** `to` listesinde olup `from` listesinde olmayanlar */
function missingFrom(from: Permission[], to: Permission[]): Permission[] {
  return to.filter((permission) => !from.includes(permission));
}

function toggled(list: Permission[], permission: Permission): Permission[] {
  return list.includes(permission)
    ? list.filter((p) => p !== permission)
    : [...list, permission];
}

/** Kişinin kaydedilmemiş değişiklikleriyle birlikte hâli */
function withDrafts(
  person: UserAccess,
  extra: Permission[] | undefined,
  denied: Permission[] | undefined,
  roleIds: number[] | undefined,
): UserAccess {
  if (!extra && !denied && !roleIds) return person;
  return {
    ...person,
    roleIds: roleIds ?? person.roleIds,
    extraPermissions: extra ?? person.extraPermissions,
    deniedPermissions: denied ?? person.deniedPermissions,
  };
}

/** Hücreye tıklayınca ne olur? null: tıklanamaz (Kullanıcı rolleri'ndeki kurallarla aynı) */
function cellAction(
  person: UserAccess,
  roles: Role[],
  permission: Permission,
  cell: PersonCell,
): { kind: "extra" | "denied"; text: string } | null {
  switch (cell) {
    case "implied":
      return null;
    case "blocked":
      return person.extraPermissions.includes(permission)
        ? { kind: "extra", text: "Kişiye özel izni kaldır" }
        : null;
    case "denied":
      return { kind: "denied", text: "Bu kişide yeniden aç" };
    case "role": {
      const isAdmin = roles.some((r) => r.isSystem && person.roleIds.includes(r.id));
      if (isAdmin || UNDENIABLE_PERMISSIONS.includes(permission)) return null;
      return { kind: "denied", text: "Rolünden geliyor. Tıkla: yalnız bu kişide kapat" };
    }
    case "extra":
      return { kind: "extra", text: "Kişiye özel izni kaldır" };
    default:
      return { kind: "extra", text: "Bu kişiye özel ver" };
  }
}

/** Kişiler × İzinler'de bir satır. memo: 80+ kişi × 110+ izinde tıklama ve fare hızlı kalsın */
const PersonRow = memo(function PersonRow({
  person,
  roles,
  groups,
  savedCell,
  extraDraft,
  deniedDraft,
  roleDraft,
  pinned,
  readOnly,
  isSelf,
  canManage,
  isSaving,
  onPin,
  onEditPerson,
  onToggleExtra,
  onToggleDenied,
}: {
  person: UserAccess;
  roles: Role[];
  groups: CatalogGroup[];
  /** Kaydedilmiş hâl (değişen hücreyi işaretlemek için) */
  savedCell: ((permission: Permission) => PersonCell) | undefined;
  extraDraft: Permission[] | undefined;
  deniedDraft: Permission[] | undefined;
  roleDraft: number[] | undefined;
  pinned: boolean;
  /** Kendisi ya da Admin olmayanın dokunamayacağı bir Admin */
  readOnly: boolean;
  isSelf: boolean;
  /** false: yalnız görüntüleme; her satıra kilit simgesi konmaz */
  canManage: boolean;
  isSaving: boolean;
  onPin: (personId: number | null) => void;
  onEditPerson: (personId: number) => void;
  onToggleExtra: (person: UserAccess, permission: Permission) => void;
  onToggleDenied: (person: UserAccess, permission: Permission) => void;
}) {
  const drafted = withDrafts(person, extraDraft, deniedDraft, roleDraft);
  const resolve = drafted === person ? savedCell : cellResolver(drafted, roles);

  return (
    <tr className="group">
      <th
        scope="row"
        className={cn(
          "sticky left-0 z-10 w-[240px] max-w-[240px] min-w-[240px] border-r border-b border-border p-0 text-left font-normal",
          pinned
            ? "bg-accent shadow-[inset_4px_0_0_var(--chart-4)]"
            : "bg-card group-hover:bg-secondary dark:group-hover:bg-accent",
        )}
      >
        <span className="flex items-center">
        <button
          type="button"
          aria-pressed={pinned}
          onClick={() => onPin(pinned ? null : person.id)}
          title={pinned ? "İşareti kaldır" : "Bu satırı işaretle"}
          className="flex h-6 min-w-0 flex-1 items-baseline gap-1.5 pr-1 pl-2.5 text-left"
        >
          <span
            className={cn(
              "shrink-0 truncate text-xs font-medium",
              !person.isActive && "text-muted-foreground",
            )}
          >
            {fullName(person)}
          </span>
          <span className="min-w-0 truncate text-[10px] text-subtle">
            {person.isActive ? roleNames(drafted, roles) : "Pasif"}
          </span>
        </button>
        {readOnly && canManage && (
          <span
            title={
              isSelf
                ? "Kendi yetkini değiştiremezsin"
                : "Admin'in yetkisini yalnızca Admin değiştirir"
            }
            className="mr-1 shrink-0 text-subtle"
          >
            <Lock className="size-3" aria-label="Değiştirilemez" />
          </span>
        )}
        <button
          type="button"
          onClick={() => onEditPerson(person.id)}
          aria-label={`${fullName(person)}: rollerini ${canManage ? "değiştir" : "gör"}`}
          title={`Rollerini ve kişiye özel izinlerini ${canManage ? "değiştir" : "gör"}`}
          className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-subtle transition-opacity sm:opacity-0 sm:group-hover:opacity-100 hover:bg-card hover:text-foreground focus-visible:opacity-100"
        >
          {canManage ? (
            <Pencil className="size-3.5" aria-hidden />
          ) : (
            <Eye className="size-3.5" aria-hidden />
          )}
        </button>
        </span>
      </th>
      {groups.map((group) =>
        group.permissions.map((permission, index) => {
          const cell = resolve?.(permission) ?? null;
          const changed = resolve !== savedCell && cell !== (savedCell?.(permission) ?? null);
          const action = readOnly || isSaving ? null : cellAction(drafted, roles, permission, cell);
          const label = `${fullName(person)}: ${PERMISSION_CATALOG[permission].label}`;
          const last = index === group.permissions.length - 1;
          return (
            <td
              key={permission}
              data-col={permission}
                  data-plain={cell === "extra" || changed || pinned ? undefined : ""}
              className={cn(
                "border-b border-border p-0 text-center",
                last ? "border-r-2" : "border-r",
                cell === "extra" || changed
                  ? "bg-warning-muted"
                  : pinned
                    ? "bg-accent"
                    : "bg-card group-hover:bg-secondary dark:group-hover:bg-accent",
              )}
            >
              {action ? (
                <button
                  type="button"
                  onClick={() =>
                        action.kind === "extra"
                          ? onToggleExtra(person, permission)
                          : onToggleDenied(person, permission)
                      }
                  title={`${PERMISSION_CATALOG[permission].label}\n${action.text}`}
                  className="group/cell relative flex h-6 w-full cursor-pointer items-center justify-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                >
                  <CellMark cell={cell} label={label} person={person} />
                  {/* Boş hücrenin tıklanabildiği üzerine gelince belli olur */}
                  {cell === null && (
                    <Plus
                      className="size-[18px] rounded border-[1.5px] border-dashed border-warning p-px text-warning opacity-0 group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100"
                      aria-hidden
                    />
                  )}
                  {changed && (
                    <span
                      title="Kaydedilmedi"
                      className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-warning"
                    />
                  )}
                </button>
              ) : (
                <span className="mx-auto flex size-6 items-center justify-center">
                  <CellMark cell={cell} label={label} person={person} />
                </span>
              )}
            </td>
          );
        }),
      )}
    </tr>
  );
});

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
        className="flex size-[18px] items-center justify-center rounded bg-chart-4 text-white"
      >
        <Check className="size-3" strokeWidth={3} aria-hidden />
      </span>
    );
  }
  if (cell === "implied") {
    return (
      <span
        role="img"
        aria-label={`${label}: açık (başka bir izinle)`}
        title="Verilmiş başka bir izin bunu kendiliğinden açıyor"
        className="flex size-[18px] items-center justify-center rounded border border-chart-4/40 bg-chart-4/20 text-chart-4"
      >
        <Check className="size-3" strokeWidth={3} aria-hidden />
      </span>
    );
  }
  if (cell === "extra") {
    return (
      <span
        role="img"
        aria-label={`${label}: var (kişiye özel)`}
        title="Kişiye özel verilmiş"
        className="flex size-[18px] items-center justify-center rounded border-[1.5px] border-warning bg-warning-muted text-[11px] font-bold text-warning"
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
        className="flex size-[18px] items-center justify-center rounded border-[1.5px] border-dashed border-chart-4 text-[11px] font-bold text-chart-4"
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
        className="flex size-[18px] items-center justify-center rounded bg-muted text-[13px] font-bold text-muted-foreground line-through"
      >
        –
      </span>
    );
  }
  if (cell === "denied") {
    return (
      <span
        role="img"
        aria-label={`${label}: kişiye özel kapalı`}
        title="Kişiye özel kapalı: rolünden / ekibinden gelse de bu kişide kapalı"
        className="flex size-[18px] items-center justify-center rounded border border-destructive/40 bg-destructive/10 text-[12px] font-bold text-destructive"
      >
        ×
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

/** Kişinin rolleri; ekipten gelenlerin yanında "(ekip)" yazar */
function roleNames(person: UserAccess, roles: Role[]): string {
  const all = effectiveRoleIds(person);
  const names = roles
    .filter((r) => all.includes(r.id))
    .map((r) => (person.roleIds.includes(r.id) ? r.name : `${r.name} (ekip)`));
  return names.length > 0 ? names.join(", ") : "Rolü yok";
}

/** Bir kişinin her izin için hücre durumunu veren fonksiyon */
function cellResolver(
  person: UserAccess,
  roles: Role[],
): (permission: Permission) => PersonCell {
  // Ekiplerinden gelen roller de "rolünden geliyor" sayılır (ekip rolünden
  // geçmeyen izinler hariç, ör. firma listesi)
  const fromRoles = permissionsFromAllRoles(person, person.roleIds, roles);
  const extra = new Set(person.extraPermissions);
  const leaveBlock = person.leaveBlock ?? null;
  // Admin'de kişiye özel kapatma yok sayılır
  const isAdmin = roles.some((r) => r.isSystem && person.roleIds.includes(r.id));
  const denied = new Set(isAdmin ? [] : (person.deniedPermissions ?? []));

  return (permission) => {
    if (denied.has(permission)) return "denied";
    const granted = fromRoles.has(permission) || extra.has(permission);
    if (granted && leaveBlock && LEAVE_MODULE_PERMISSIONS.includes(permission)) {
      return "blocked";
    }
    if (fromRoles.has(permission)) return "role";
    if (extra.has(permission)) return "extra";
    const isOpened = IMPLIED_BY[permission]?.some(
      (source) =>
        (fromRoles.has(source) || extra.has(source)) &&
        // Yetki verme kişide kapalıysa sayfayı da açmaz (backend de böyle)
        !(source === "permissions:manage" && denied.has(source)),
    );
    if (isOpened) return "implied";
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
          return cell === "role" || cell === "implied"
            ? "✓"
            : cell === "extra"
              ? "K"
              : cell === "inbox"
                ? "E"
                : cell === "blocked"
                  ? "–"
                  : cell === "denied"
                    ? "×"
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
      "✓ rolünden geliyor · K kişiye özel · E ekip yöneticisi / rapor aldığı için açık · – verilmiş ama çalışma şekli yüzünden kapalı · × kişiye özel kapalı",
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

/* ---------- İzin sütunu genişliği ---------- */

/** Rol sütunu ve Toplam sütunu genişlikleri (tablodaki sınıflarla aynı) */
const ROLE_COLUMN_WIDTH = 80;
const TOTAL_COLUMN_WIDTH = 52;

const NAME_WIDTH_KEY = "yetki-matrisi-izin-genisligi-v2";
const NAME_WIDTH_MIN = 200;
const NAME_WIDTH_MAX = 520;

function clampWidth(value: number): number {
  return Math.min(NAME_WIDTH_MAX, Math.max(NAME_WIDTH_MIN, Math.round(value)));
}

/**
 * İzin sütununun genişliği.
 * - Otomatik (varsayılan): tablonun alanından rol sütunları düşüldükten sonra
 *   kalan genişlik; boşluk kalmaz. Rol eklendikçe daralır, NAME_WIDTH_MIN'e
 *   inince tablo yana kaydırılır.
 * - Elle: kenar sürüklenince o genişlikte kalır ve tarayıcıda hatırlanır.
 *   Çift tıklayınca otomatiğe döner.
 */
function useResizableWidth(otherColumnsWidth: number) {
  const [manual, setManual] = useState<number | null>(() => {
    try {
      const saved = Number(window.localStorage.getItem(NAME_WIDTH_KEY));
      return saved ? clampWidth(saved) : null;
    } catch {
      return null;
    }
  });
  const [containerWidth, setContainerWidth] = useState(0);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      setContainerWidth(entry.contentRect.width);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [container]);

  const auto = Math.max(
    NAME_WIDTH_MIN,
    Math.floor(containerWidth - otherColumnsWidth - 1),
  );
  const width = manual ?? (containerWidth > 0 ? auto : 230);

  function save(value: number | null) {
    try {
      if (value === null) window.localStorage.removeItem(NAME_WIDTH_KEY);
      else window.localStorage.setItem(NAME_WIDTH_KEY, String(value));
    } catch {
      // Gizli sekme vb.: yalnız bu oturumda geçerli olur
    }
  }

  function startDrag(event: React.PointerEvent<HTMLElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    let latest = width;

    const move = (moveEvent: PointerEvent) => {
      latest = clampWidth(startWidth + moveEvent.clientX - startX);
      setManual(latest);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      document.body.style.cursor = "";
      save(latest);
    };

    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

  function reset() {
    setManual(null);
    save(null);
  }

  return { width, startDrag, reset, attachContainer: setContainer };
}

/** İzin adının yanında: yeni izinse "YENİ" işareti */
function PermissionLabelExtras({ permission }: { permission: Permission }) {
  if (!NEW_PERMISSIONS.includes(permission)) return null;
  return <span className="shrink-0 rounded bg-chart-4 px-1 text-[9px] leading-4 font-semibold text-white">YENİ</span>;
}
