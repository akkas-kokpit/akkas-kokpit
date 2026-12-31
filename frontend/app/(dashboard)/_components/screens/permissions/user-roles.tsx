"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Ban, Check, ChevronDown, Info, Loader2, Search } from "lucide-react";


import type { ToastInput } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { PersonAvatar } from "@/components/person-avatar";
import {
  fullName,
  INBOX_ACCESS_LABELS,
  INBOX_PERMISSION,
  LEAVE_BLOCK_LABELS,
  LEAVE_MODULE_PERMISSIONS,
  permissionsFromAllRoles,
  permissionsFromRoles,
  sameSet,
  teamsGivingRole,
  UNDENIABLE_PERMISSIONS,
  updateUserAccess,
  type Role,
  type UserAccess,
} from "@/lib/role-permissions";
import { cn } from "@/lib/utils";

import { groupNavigation, navigationItems } from "../../../_lib/navigation";
import {
  ALL_PERMISSIONS,
  impliedFrom,
  PAGE_OPENED_BY,
  PERMISSION_CATALOG,
} from "../../../_lib/permission-catalog";
import { BASE_PERMISSIONS, type Permission } from "../../../_lib/permissions";

import {
  PermissionCheckbox,
  PermissionListTools,
  PermissionNote,
  PermissionSectionList,
  usePermissionSections,
  type PermissionSectionsState,
} from "./permission-sections";

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

export function UserRoles({
  people,
  roles,
  currentUserId,
  iAmAdmin,
  canManage,
  onPersonUpdated,
  onEditRoles,
  showToast,
  onDirtyChange,
  initialPersonId,
}: {
  people: UserAccess[];
  roles: Role[];
  currentUserId: number;
  /** Ekranı kullanan kişi Admin mi (Admin rolünü sadece Admin verebilir) */
  iAmAdmin: boolean;
  /** false: yalnız görüntüleme */
  canManage: boolean;
  onPersonUpdated: (person: UserAccess) => void;
  onEditRoles: () => void;
  showToast: (toast: ToastInput) => void;
  /** Kaydedilmemiş değişiklik: sekme değiştirirken uyarı için */
  onDirtyChange?: (dirty: boolean) => void;
  /** Açılışta seçili kişi (Yetki matrisinden kişiye tıklanınca) */
  initialPersonId?: number | null;
}) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(
    () =>
      initialPersonId ??
      people.find((p) => p.isActive && p.id !== currentUserId)?.id ??
      null,
  );
  /** Seçili kişide kaydedilmemiş değişiklik var mı */
  const [isDirty, setIsDirty] = useState(false);
  /** Açık gruplar burada tutulur: başka kişiye geçince aynı gruplar açık kalır */
  const sections = usePermissionSections();
  /**
   * Telefon / tablet: liste ile kişi paneli aynı anda sığmaz, biri gösterilir.
   * Yetki matrisinden bir kişi için gelindiyse doğrudan o kişi açılır.
   */
  const [showDetail, setShowDetail] = useState(initialPersonId != null);

  function openDetail() {
    setShowDetail(true);
    // Dar ekranda kişi paneli sayfanın başından görünsün
    if (window.matchMedia("(max-width: 1023px)").matches) {
      window.scrollTo({ top: 0 });
      document.querySelector("main")?.scrollTo({ top: 0 });
    }
  }

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Rollerdeki ve ekiplerdeki uyarının aynısı
  function selectPerson(id: number) {
    if (id === selectedId) {
      openDetail();
      return;
    }
    if (isDirty) {
      showToast({
        kind: "confirm",
        title: "Kaydetmediğin değişiklikler var",
        description: "Bu kişide yaptığın değişiklikleri henüz kaydetmedin. Başka kişiye geçersen kaydedilmeden silinir.",
        actionLabel: "Kaydetmeden geç",
        cancelLabel: "Kal, kaydedeceğim",
        danger: true,
        onAction: () => {
          setIsDirty(false);
          setSelectedId(id);
          openDetail();
        },
      });
      return;
    }
    setSelectedId(id);
    openDetail();
  }

  const roleName = useMemo(
    () => new Map(roles.map((r) => [r.id, r.name])),
    [roles],
  );

  const filtered = useMemo(() => {
    const query = toSearchText(search);
    return people.filter(
      (person) =>
        !query ||
        [fullName(person), person.email].some((text) =>
          toSearchText(text).includes(query),
        ),
    );
  }, [people, search]);

  const selected = people.find((p) => p.id === selectedId) ?? null;

  return (
    <div className="flex flex-wrap items-start gap-5 lg:min-h-0 lg:flex-1 lg:flex-nowrap lg:items-stretch lg:gap-2.5">
      {/* Kişi listesi */}
      <section
        aria-label="Kullanıcılar"
        className={cn(
          "min-w-0 flex-[1_1_260px] flex-col gap-3 rounded-xl border border-border bg-card p-3 lg:flex lg:min-h-0 lg:max-w-[280px] lg:gap-2 lg:p-2.5",
          showDetail ? "hidden" : "flex",
        )}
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

        <ul className="flex max-h-[calc(100dvh-300px)] min-h-[200px] flex-col gap-0.5 overflow-y-auto lg:relative lg:max-h-none lg:min-h-0 lg:flex-1">
          {filtered.length === 0 && (
            <li className="px-2 py-6 text-center text-sm text-muted-foreground">
              Aramaya uygun kişi bulunamadı.
            </li>
          )}
          {filtered.map((person) => {
            const active = person.id === selectedId;
            const teamRoleNames = (person.teamRoles ?? [])
              .filter((t) => !person.roleIds.includes(t.roleId))
              .map((t) => roleName.get(t.roleId))
              .filter(Boolean)
              .map((name) => `${name} (ekip)`);
            const roleText =
              [
                ...person.roleIds.map((id) => roleName.get(id)).filter(Boolean),
                ...new Set(teamRoleNames),
              ].join(" · ") || "Rolü yok";
            return (
              <li key={person.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectPerson(person.id)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                    active ? "bg-accent" : "hover:bg-secondary/60",
                  )}
                >
                  <PersonAvatar
                    person={{
                      id: person.id,
                      firstName: person.firstName,
                      lastName: person.lastName,
                      isActive: person.isActive,
                    }}
                    className={cn(
                      "size-8 text-[11px]",
                      person.isActive && "bg-primary text-primary-foreground",
                    )}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span
                      className={cn(
                        "truncate text-sm font-medium",
                        !person.isActive && "text-muted-foreground",
                      )}
                    >
                      {fullName(person)}
                      {person.id === currentUserId && (
                        <span className="ml-1 text-xs font-normal text-subtle">(siz)</span>
                      )}
                    </span>
                    <span className="truncate text-xs text-subtle">
                      {roleText}
                      {person.extraPermissions.length > 0 &&
                        ` · +${person.extraPermissions.length} özel`}
                      {!person.isActive && " · Pasif"}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Geniş ekranda "contents": kişi paneli ve menü önizlemesi eskisi gibi listenin yanında ayrı sütunlar */}
      <div
        className={cn(
          "min-w-0 flex-col gap-3 lg:contents",
          showDetail ? "flex" : "hidden",
        )}
      >
      {/* Dar ekranda listeye dönüş */}
      <button
        type="button"
        onClick={() => setShowDetail(false)}
        className="inline-flex h-9 w-fit items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium lg:hidden"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Kişiler
      </button>
      {selected ? (
        <PersonAccess
          key={selected.id}
          person={selected}
          sections={sections}
          roles={roles}
          isSelf={selected.id === currentUserId}
          iAmAdmin={iAmAdmin}
          canManage={canManage}
          onSaved={onPersonUpdated}
          onEditRoles={onEditRoles}
          showToast={showToast}
          onDirtyChange={setIsDirty}
        />
      ) : (
        <section className="flex min-h-[200px] min-w-0 items-center justify-center rounded-xl lg:flex-[3_1_420px] border border-border bg-card px-5 text-sm text-muted-foreground">
          Soldan bir kişi seç.
        </section>
      )}
      </div>
    </div>
  );
}

function PersonAccess({
  person,
  sections,
  roles,
  isSelf,
  iAmAdmin,
  canManage,
  onSaved,
  onEditRoles,
  showToast,
  onDirtyChange,
}: {
  person: UserAccess;
  sections: PermissionSectionsState;
  roles: Role[];
  isSelf: boolean;
  iAmAdmin: boolean;
  /** false: yalnız görüntüleme */
  canManage: boolean;
  onSaved: (person: UserAccess) => void;
  onEditRoles: () => void;
  showToast: (toast: ToastInput) => void;
  /** Kaydedilmemiş değişiklik durumu: başka kişiye geçerken uyarı için */
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [roleIds, setRoleIds] = useState<number[]>(person.roleIds);
  const [extras, setExtras] = useState<Permission[]>(person.extraPermissions);
  // Kişiye özel kapatılanlar: rolünden / ekibinden gelse de bu kişide kapalı
  const savedDenied = useMemo(() => person.deniedPermissions ?? [], [person.deniedPermissions]);
  const [denied, setDenied] = useState<Permission[]>(savedDenied);
  const [isSaving, setIsSaving] = useState(false);
  /** Telefonda menü önizlemesi kapalı başlar (üstte tek satır); geniş ekranda hep açık */
  const [previewOpen, setPreviewOpen] = useState(false);

  const adminRoleIds = roles.filter((r) => r.isSystem).map((r) => r.id);
  const targetIsAdmin = person.roleIds.some((id) => adminRoleIds.includes(id));
  // Kendi yetkisini değiştiremez; Admin olmayan biri Admin'e dokunamaz
  const readOnly = !canManage || isSelf || (!iAmAdmin && targetIsAdmin);

  // Ekiplerinden gelen roller: buradan değişmez, Ekipler sekmesinden
  const teamRoleIds = useMemo(
    () => [...new Set((person.teamRoles ?? []).map((t) => t.roleId))],
    [person.teamRoles],
  );

  // Ekranda "rolünden geliyor": kendi rolleri + ekip rolleri
  const fromRoles = useMemo(
    () => permissionsFromAllRoles(person, roleIds, roles),
    [person, roleIds, roles],
  );
  // Yalnız kişinin KENDİ rolleri. Kişiye özel izin, sadece kendi rolünde
  // varsa gereksiz sayılır. Ekip rolünde de olması yetmez: kişi ekipten
  // çıkınca ya da ekibin rolü değişince izni kaybetmesin.
  const fromOwnRoles = useMemo(
    () => permissionsFromRoles(roleIds, roles),
    [roleIds, roles],
  );

  // Admin'e kapatma uygulanmaz: Admin her şeyi görür
  const willBeAdmin = roleIds.some((id) => adminRoleIds.includes(id));
  const effectiveDenied = useMemo(
    () => (willBeAdmin ? [] : denied),
    [willBeAdmin, denied],
  );

  const granted = useMemo(() => {
    const set = new Set<Permission>(fromRoles);
    for (const p of extras) set.add(p);
    for (const p of effectiveDenied) set.delete(p);
    return set;
  }, [fromRoles, extras, effectiveDenied]);

  // İzin olmadan açık olan "Günlük Çalışma Raporları" (ekip yöneticisi / rapor almış)
  const inboxAccess = person.inboxAccess ?? null;
  // Yarı zamanlı / danışman: izin modülü işaretli olsa bile kapalı
  const leaveBlock = person.leaveBlock ?? null;

  const menu = useMemo(
    () =>
      groupNavigation(
        navigationItems.filter(
          (item) =>
            !(LEAVE_MODULE_PERMISSIONS.includes(item.permission) && leaveBlock !== null) &&
            (granted.has(item.permission) ||
              PAGE_OPENED_BY[item.permission]?.some((p) => granted.has(p)) ||
              impliedFrom([...granted], item.permission) !== null ||
              (item.permission === INBOX_PERMISSION && inboxAccess !== null)),
        ),
      ),
    [granted, inboxAccess, leaveBlock],
  );
  const pageCount = menu.reduce((sum, s) => sum + s.items.length, 0);

  // Kendi rolünden zaten gelen izinler kişiye özel sayılmaz (backend de böyle)
  const effectiveExtras = extras.filter((p) => !fromOwnRoles.has(p));
  // Kayıtlı hâl de aynı kuralla okunur. Biri sonradan kişinin rolüne aynı
  // izni eklediyse eski kişiye özel kayıt "değişiklik var" sanılmasın.
  const savedExtras = useMemo(() => {
    const savedFromOwnRoles = permissionsFromRoles(person.roleIds, roles);
    return person.extraPermissions.filter((p) => !savedFromOwnRoles.has(p));
  }, [person.roleIds, person.extraPermissions, roles]);
  const dirty =
    !sameSet(roleIds, person.roleIds) ||
    !sameSet(effectiveExtras, savedExtras) ||
    !sameSet(effectiveDenied, savedDenied);

  /** Kişiye özel açma / kapatma kaydedilmeyi bekliyor mu */
  const isChanged = (permission: Permission) =>
    effectiveExtras.includes(permission) !== savedExtras.includes(permission) ||
    effectiveDenied.includes(permission) !== savedDenied.includes(permission);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  function toggleRole(role: Role) {
    if (readOnly) return;
    if (role.isSystem && !iAmAdmin) return;
    setRoleIds((list) =>
      list.includes(role.id) ? list.filter((id) => id !== role.id) : [...list, role.id],
    );
  }

  function toggleExtra(permission: Permission) {
    if (readOnly) return;
    setExtras((list) =>
      list.includes(permission) ? list.filter((p) => p !== permission) : [...list, permission],
    );
  }

  /** Rolünden / ekibinden gelen izni bu kişide kapat ya da yeniden aç */
  function toggleDenied(permission: Permission) {
    if (readOnly) return;
    setDenied((list) =>
      list.includes(permission) ? list.filter((p) => p !== permission) : [...list, permission],
    );
  }

  function reset() {
    setRoleIds(person.roleIds);
    setExtras(person.extraPermissions);
    setDenied(savedDenied);
  }

  async function handleSave() {
    setIsSaving(true);
    try {
      const updated = await updateUserAccess(person.id, {
        roleIds,
        extraPermissions: effectiveExtras.filter((p) => !effectiveDenied.includes(p)),
        deniedPermissions: effectiveDenied,
      });
      onSaved(updated);
      setExtras(updated.extraPermissions);
      setDenied(updated.deniedPermissions ?? []);
      showToast({
        kind: "success",
        title: `${fullName(person)} kaydedildi.`,
        description: "Sayfayı yenilediğinde yeni menüsünü görür.",
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Kaydedilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <section
        aria-label={`${fullName(person)} yetkileri`}
        className="order-2 min-w-0 overflow-hidden rounded-xl border border-border bg-card lg:relative lg:order-none lg:min-h-0 lg:flex-[3_1_420px] lg:overflow-y-auto"
      >
        <div className="flex flex-col border-b border-border px-5 py-4 lg:sticky lg:top-0 lg:z-10 lg:flex-row lg:items-baseline lg:gap-2 lg:bg-card lg:px-4 lg:py-2">
          <h2 className="truncate text-base font-semibold">
            {fullName(person)}
            {isSelf && <span className="ml-1.5 text-xs font-normal text-subtle">(siz)</span>}
          </h2>
          <span className="truncate text-sm text-muted-foreground">{person.email}</span>
        </div>

        {/* Roller */}
        <div className="flex flex-col gap-2.5 border-b border-border px-5 py-4 lg:gap-2 lg:px-4 lg:py-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-muted-foreground">
              Rolleri{canManage && " · birden fazla seçilebilir"}
            </h3>
            <button
              type="button"
              onClick={onEditRoles}
              className="text-xs font-medium text-chart-4 hover:underline"
            >
              {canManage ? "Rolleri düzenle" : "Rolleri gör"}
            </button>
          </div>
          <div role="group" aria-label="Roller" className="flex flex-wrap gap-2">
            {roles.map((role) => {
              const on = roleIds.includes(role.id);
              const disabled = readOnly || isSaving || (role.isSystem && !iAmAdmin);
              return (
                <button
                  key={role.id}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  disabled={disabled}
                  onClick={() => toggleRole(role)}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                    on
                      ? "border-chart-4 bg-chart-4 font-medium text-white"
                      : "border-input bg-popover text-foreground hover:bg-secondary/60",
                  )}
                >
                  {on && <Check className="size-3.5" aria-hidden />}
                  {role.name}
                </button>
              );
            })}
          </div>
          {(teamRoleIds.length > 0 || (person.blockedTeamRoles ?? []).length > 0) && (
            <div className="flex flex-col gap-1.5 rounded-lg bg-secondary/50 px-3 py-2.5">
              <span className="text-xs font-semibold text-muted-foreground">
                Ekiplerinden gelen roller
              </span>
              <ul className="flex flex-wrap gap-1.5">
                {teamRoleIds.map((roleId) => {
                  const role = roles.find((r) => r.id === roleId);
                  if (!role) return null;
                  return (
                    <li
                      key={roleId}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-chart-4 px-3 text-[13px] text-chart-4"
                    >
                      <span className="font-medium">{role.name}</span>
                      <span className="text-xs text-muted-foreground">
                        · {teamsGivingRole(person, roleId).join(", ")}
                      </span>
                    </li>
                  );
                })}
                {(person.blockedTeamRoles ?? []).map((item) => {
                  const role = roles.find((r) => r.id === item.roleId);
                  if (!role) return null;
                  return (
                    <li
                      key={`blocked-${item.teamId}-${item.roleId}`}
                      title="Kişi bu ekipte ama ekibin rollerini almıyor (Ekipler sekmesinde ayarlı)"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-destructive/40 bg-destructive/5 px-3 text-[13px] text-destructive"
                    >
                      <span className="font-medium line-through">{role.name}</span>
                      <span className="text-xs">· {item.teamName} · bu kişiye geçmiyor</span>
                    </li>
                  );
                })}
              </ul>
              <span className="text-xs text-subtle">
                Kişi bu ekiplerde kaldıkça geçerli. Bir ekibin rollerinin bu kişiye geçmemesi
                ya da yeniden geçmesi için Ekipler sekmesinde üye satırındaki ayar.
              </span>
            </div>
          )}
          {canManage && isSelf && (
            <p className="text-xs text-subtle">
              Kendi rollerini ve izinlerini değiştiremezsin; bunu başka bir yetkili yapmalı.
            </p>
          )}
          {canManage && !isSelf && readOnly && (
            <p className="text-xs text-subtle">
              Admin olan bir kişinin yetkisini sadece bir Admin değiştirebilir.
            </p>
          )}
          {!readOnly && granted.size === 0 && (
            <p className="text-xs text-warning">
              Hiç rolü yok: sadece herkese açık sayfaları (Ana sayfa, Günlük raporum) görür.
            </p>
          )}
        </div>

        {/* İzinler */}
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-1 lg:px-4 lg:pt-2.5 lg:pb-0">
          <h3 className="text-xs font-semibold text-muted-foreground">
            İzinleri · {granted.size} / {ALL_PERMISSIONS.length}
          </h3>
          <span
            title="Rolden gelmeyen bir izni bu kişiye özel açabilir, rolden ya da ekipten geleni yalnız bu kişide kapatabilirsin."
            className="hidden cursor-help items-center gap-1 text-xs text-muted-foreground sm:inline-flex"
          >
            <Info className="size-3.5" aria-hidden />
            Nasıl kullanılır?
          </span>
        </div>
        <div className="flex flex-col gap-1.5 px-3 pt-1.5 pb-4 sm:px-5 lg:px-3 lg:pb-2">
          <PermissionListTools state={sections} />
          <PermissionSectionList
            state={sections}
            countOf={(permission) => granted.has(permission)}
            changedIn={isChanged}
            renderRow={(permission) => {
              // Kişiye özel kapalı: rolünden / ekibinden gelse de bu kişide kapalı
              const isDenied = effectiveDenied.includes(permission);
              const canDeny =
                !readOnly &&
                !willBeAdmin &&
                !UNDENIABLE_PERMISSIONS.includes(permission);
              const viaRole = fromRoles.has(permission) && !isDenied;
              const extra = !viaRole && !isDenied && extras.includes(permission);
              const on = viaRole || extra;
              // Yarı zamanlı / danışman: izin modülü işaretli olsa bile kapalı
              const blocked = LEAVE_MODULE_PERMISSIONS.includes(permission) && !!leaveBlock;
              const sources = roles
                .filter(
                  (r) =>
                    (roleIds.includes(r.id) || teamRoleIds.includes(r.id)) &&
                    r.permissions.includes(permission),
                )
                .map((r) =>
                  roleIds.includes(r.id) ? r.name : `${r.name} (ekip)`,
                );
              const id = `extra-${permission}`;

              return (
                <PermissionNote key={permission} permission={permission}>
                  {(infoButton) => (
                    <div
                      className={cn(
                        "flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1 lg:py-0.5",
                        (!on || blocked) && "text-muted-foreground",
                      )}
                    >
                      {isDenied ? (
                        <span
                          title="Kişiye özel kapalı"
                          className="flex size-5 shrink-0 items-center justify-center rounded-full bg-destructive/15 text-destructive"
                        >
                          <Ban className="size-3" aria-hidden />
                        </span>
                      ) : blocked ? (
                        <span
                          title="Bu kişide kapalı"
                          className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground"
                        >
                          <Ban className="size-3" aria-hidden />
                        </span>
                      ) : viaRole ? (
                        <span
                          title="Rolden geliyor"
                          className="flex size-5 shrink-0 items-center justify-center rounded-full bg-chart-4 text-white"
                        >
                          <Check className="size-3" aria-hidden />
                        </span>
                      ) : (
                        <PermissionCheckbox
                          id={id}
                          tone="extra"
                          checked={extra}
                          disabled={readOnly || isSaving}
                          onChange={() => toggleExtra(permission)}
                          className="size-5"
                        />
                      )}
                      <label
                        htmlFor={viaRole || blocked || isDenied ? undefined : id}
                        className={cn(
                          "flex-[1_1_180px] text-sm",
                          (blocked || isDenied) && "line-through",
                        )}
                      >
                        {PERMISSION_CATALOG[permission].label}
                      </label>
                      {isDenied ? (
                        <span className="flex items-center gap-2">
                          <span
                            title={`Rolünden / ekibinden gelse de bu kişide kapalı${sources.length ? ` (${sources.join(", ")})` : ""}`}
                            className="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive"
                          >
                            Kişiye özel kapalı
                          </span>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => toggleDenied(permission)}
                              disabled={isSaving}
                              className="rounded-md px-1.5 py-0.5 text-xs font-medium text-chart-4 underline-offset-2 hover:underline"
                            >
                              Aç
                            </button>
                          )}
                        </span>
                      ) : blocked ? null : viaRole ? (
                        <span className="flex items-center gap-2">
                          <span className="text-xs font-medium text-chart-4">
                            {BASE_PERMISSIONS.includes(permission)
                              ? "Herkese açık"
                              : sources.join(", ")}
                          </span>
                          {canDeny && (
                            <button
                              type="button"
                              onClick={() => toggleDenied(permission)}
                              disabled={isSaving}
                              title="Rol ve ekip değişmez; izin yalnız bu kişide kapanır"
                              className="rounded-md px-1.5 py-0.5 text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                            >
                              Bu kişide kapat
                            </button>
                          )}
                        </span>
                      ) : extra ? (
                        <span className="rounded-full border border-warning-border bg-warning-muted px-2 py-0.5 text-xs font-medium text-warning">
                          Kişiye özel
                        </span>
                      ) : permission === INBOX_PERMISSION && inboxAccess ? (
                        <span
                          title={INBOX_ACCESS_LABELS[inboxAccess].note}
                          className="cursor-help rounded-full border border-border bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground"
                        >
                          {INBOX_ACCESS_LABELS[inboxAccess].label}
                        </span>
                      ) : null}
                      {blocked && leaveBlock && (
                        <span
                          title={LEAVE_BLOCK_LABELS[leaveBlock].note}
                          className="cursor-help rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive"
                        >
                          {LEAVE_BLOCK_LABELS[leaveBlock].label}
                        </span>
                      )}
                      {infoButton}
                    </div>
                  )}
                </PermissionNote>
              );
            }}
          />
        </div>

        {!readOnly && (
          <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-5 py-3 lg:z-10 lg:px-4 lg:py-1.5">
            <p
              aria-live="polite"
              className={cn("text-sm", dirty ? "font-medium text-warning" : "text-muted-foreground")}
            >
              {dirty ? "Kaydedilmemiş değişiklik var" : "Değişiklik yok."}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" className="h-9" disabled={!dirty || isSaving} onClick={reset}>
                Geri al
              </Button>
              <Button className="h-9 gap-2" disabled={!dirty || isSaving} onClick={() => void handleSave()}>
                {isSaving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Kaydet
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* Menü önizlemesi: geniş ekranda sağ sütun; telefonda kişi panelinin üstünde, açılır kapanır tek satır */}
      <aside
        aria-label="Menü önizlemesi"
        className="order-1 flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:relative lg:order-none lg:min-h-0 lg:max-w-[250px] lg:flex-[1_1_200px] lg:gap-2 lg:overflow-y-auto lg:p-2.5"
      >
        <button
          type="button"
          aria-expanded={previewOpen}
          onClick={() => setPreviewOpen((open) => !open)}
          className="flex items-center justify-between gap-3 text-left lg:pointer-events-none"
        >
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold">Menü önizlemesi</span>
            <span className="text-xs text-muted-foreground">Giriş yapınca {pageCount} sayfa görür.</span>
          </span>
          <ChevronDown
            className={cn("size-4 shrink-0 text-subtle transition-transform lg:hidden", previewOpen && "rotate-180")}
            aria-hidden
          />
        </button>

        <nav
          aria-label={`${fullName(person)} menüsü`}
          className={cn(
            "flex-col gap-1 rounded-lg border border-sidebar-border bg-sidebar p-2 lg:flex",
            previewOpen ? "flex" : "hidden",
          )}
        >
          {menu.length === 0 && (
            <span className="px-2 py-3 text-xs text-subtle">Hiç sayfa görmez.</span>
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
                    className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] text-sidebar-foreground lg:py-1"
                  >
                    <Icon className="size-3.5 text-subtle" aria-hidden />
                    {item.label}
                  </span>
                );
              })}
            </div>
          ))}
        </nav>

        <p className={cn("text-xs leading-5 text-subtle lg:block", previewOpen ? "block" : "hidden")}>
          İzni olmayan bir sayfanın adresine doğrudan gidilirse izni olan ilk sayfaya yönlendirilir.
        </p>
      </aside>
    </>
  );
}
