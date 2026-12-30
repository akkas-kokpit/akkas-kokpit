"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Plus, Search, ShieldCheck, Trash2, Users, X } from "lucide-react";

import type { ToastInput } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { fullName, sameSet, type Role, type UserAccess } from "@/lib/role-permissions";
import {
  createTeam,
  deleteTeam,
  updateTeam,
  type Team,
  type TeamPerson,
} from "@/lib/teams";
import { cn } from "@/lib/utils";

/** null: seçili yok, "new": yeni ekip formu */
type Selection = number | "new" | null;

/** Üyeye geçmeyen ekip rolü kaydı: "kişiId:rolId" */
function blockKey(personId: number, roleId: number) {
  return `${personId}:${roleId}`;
}

function parseBlockKey(key: string) {
  const [userId, roleId] = key.split(":").map(Number);
  return { userId, roleId };
}

/** Yalnız ekipte kalan üyeler ve seçili roller için geçerli kayıtlar */
function effectiveBlocks(blocks: string[], memberIds: number[], roleIds: number[]) {
  return blocks.filter((key) => {
    const { userId, roleId } = parseBlockKey(key);
    return memberIds.includes(userId) && roleIds.includes(roleId);
  });
}

function initials(person: TeamPerson) {
  return `${person.firstName.charAt(0)}${person.lastName.charAt(0)}`.toLocaleUpperCase(
    "tr-TR",
  );
}

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

function byName(a: TeamPerson, b: TeamPerson) {
  return fullName(a).localeCompare(fullName(b), "tr-TR");
}

export function TeamEditor({
  teams,
  canManage,
  people,
  roles,
  onTeamsChange,
  onAccessChanged,
  showToast,
  onDirtyChange,
}: {
  teams: Team[];
  /** false: yalnız görüntüleme */
  canManage: boolean;
  /** Ekipte seçilebilecek kişiler (Yetkilendirme'deki kişi listesi) */
  people: UserAccess[];
  /** Ekibe verilebilecek roller (Admin hariç gösterilir) */
  roles: Role[];
  onTeamsChange: (teams: Team[]) => void;
  /** Ekip rolleri ya da yöneticinin rapor izni değişmiş olabilir: kişiler ve roller yenilensin */
  onAccessChanged: () => void;
  showToast: (toast: ToastInput) => void;
  /** Kaydedilmemiş değişiklik: sekme değiştirirken uyarı için */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [selected, setSelected] = useState<Selection>(
    () => teams[0]?.id ?? null,
  );
  const [isDirty, setIsDirty] = useState(false);
  const inactiveIds = useMemo(
    () => new Set(people.filter((p) => !p.isActive).map((p) => p.id)),
    [people],
  );
  /** Ekip adı ya da kişi adı: kişinin hangi ekipte olduğunu bulmak için */
  const [search, setSearch] = useState("");

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Aramaya uyan ekipler ve o ekipte bulunan kişiler (yönetici / üye)
  const results = useMemo(() => {
    const query = toSearchText(search);
    return teams
      .map((item) => {
        if (!query) return { team: item, hits: [] as { person: TeamPerson; role: string }[] };
        const hits: { person: TeamPerson; role: string }[] = [];
        if (
          !inactiveIds.has(item.manager.id) &&
          toSearchText(fullName(item.manager)).includes(query)
        ) {
          hits.push({ person: item.manager, role: "yönetici" });
        }
        for (const member of item.members) {
          if (member.id === item.manager.id || inactiveIds.has(member.id)) continue;
          if (toSearchText(fullName(member)).includes(query)) {
            hits.push({ person: member, role: "üye" });
          }
        }
        const nameMatch = toSearchText(item.name).includes(query);
        return nameMatch || hits.length > 0 ? { team: item, hits } : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [teams, search, inactiveIds]);

  const team =
    typeof selected === "number"
      ? (teams.find((t) => t.id === selected) ?? null)
      : null;

  // Bir kişinin hangi ekiplerde olduğu (üye listesinde göstermek için)
  const teamsOf = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const t of teams) {
      for (const m of t.members) {
        map.set(m.id, [...(map.get(m.id) ?? []), t.name]);
      }
    }
    return map;
  }, [teams]);

  function pick(next: Selection) {
    if (next === selected) return;
    if (isDirty) {
      showToast({
        kind: "confirm",
        title: "Kaydetmediğin değişiklikler var",
        description: "Bu ekipte yaptığın değişiklikleri henüz kaydetmedin. Başka ekibe geçersen kaydedilmeden silinir.",
        actionLabel: "Kaydetmeden geç",
        cancelLabel: "Kal, kaydedeceğim",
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

  function handleSaved(saved: Team, created: boolean) {
    const next = created
      ? [...teams, saved]
      : teams.map((t) => (t.id === saved.id ? saved : t));
    onTeamsChange(next.sort((a, b) => a.name.localeCompare(b.name, "tr-TR")));
    setIsDirty(false);
    setSelected(saved.id);
    onAccessChanged();
  }

  function handleDeleted(id: number) {
    const next = teams.filter((t) => t.id !== id);
    onTeamsChange(next);
    setIsDirty(false);
    setSelected(next[0]?.id ?? null);
  }

  return (
    <div className="flex flex-wrap items-start gap-3 sm:gap-5 lg:min-h-0 lg:flex-1 lg:flex-nowrap lg:items-stretch lg:gap-2.5">
      {/* Ekip listesi */}
      <section
        aria-label="Ekipler"
        className="flex min-w-0 flex-[1_1_260px] flex-col gap-2 rounded-xl border border-border bg-card p-3 lg:min-h-0 lg:max-w-[280px] lg:p-2.5"
      >
        <div className="flex items-center justify-between px-1.5 pt-1 pb-1.5">
          <h2 className="text-[13px] font-semibold text-muted-foreground">
            Ekipler · {teams.length}
          </h2>
          {canManage && (
            <Button size="sm" className="h-8 gap-1.5 md:text-xs" onClick={() => pick("new")}>
              <Plus className="size-3.5" aria-hidden />
              Yeni ekip
            </Button>
          )}
        </div>

        <div className="flex h-9 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 focus-within:border-ring">
          <Search className="size-4 text-subtle" aria-hidden />
          <label htmlFor="team-search" className="sr-only">
            Ekip ya da kişi ara
          </label>
          <input
            id="team-search"
            type="search"
            placeholder="Ekip ya da kişi ara"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
          />
        </div>

        <ul className="flex flex-col gap-0.5 lg:relative lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {teams.length === 0 && selected !== "new" && (
            <li className="px-2 py-6 text-center text-sm text-muted-foreground">
              Henüz ekip yok.
            </li>
          )}
          {teams.length > 0 && results.length === 0 && (
            <li className="px-2 py-6 text-center text-sm text-muted-foreground">
              Bu ada uyan ekip ya da ekipte kişi yok.
            </li>
          )}
          {results.map(({ team: item, hits }) => {
            const active = item.id === selected;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => pick(item.id)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                    active ? "bg-accent" : "hover:bg-secondary/60",
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{item.name}</span>
                    <span className="truncate text-xs text-subtle">
                      {inactiveIds.has(item.manager.id) ? (
                        <span className="font-medium text-warning">Yönetici seçilmeli</span>
                      ) : (
                        fullName(item.manager)
                      )}{" "}
                      ·{" "}
                      {item.members.filter((m) => !inactiveIds.has(m.id)).length} üye
                    </span>
                    {(item.roles?.length ?? 0) > 0 && (
                      <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-chart-4">
                        <ShieldCheck className="size-3 shrink-0" aria-hidden />
                        <span className="truncate">
                          {item.roles!.map((r) => r.name).join(", ")}
                        </span>
                      </span>
                    )}
                    {hits.map((hit) => (
                      <span
                        key={hit.person.id}
                        className="mt-0.5 truncate text-xs font-medium text-teal-700 dark:text-teal-300"
                      >
                        {fullName(hit.person)} · {hit.role}
                      </span>
                    ))}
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

      {/* Seçili ekip */}
      {selected === null ? (
        <section className="flex min-h-[240px] min-w-0 flex-[3_1_320px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          <Users className="size-6 text-subtle" aria-hidden />
          {canManage ? "Ekip kurmak için “Yeni ekip”e bas." : "Henüz ekip yok."}
        </section>
      ) : (
        <TeamForm
          // Ekip yeniden yüklenince (ör. biri pasife alındı) form da tazelenir
          key={`${String(selected)}:${team ? `${team.manager.id}-${team.members.map((m) => `${m.id}${(m.blockedRoleIds ?? []).length ? `x${(m.blockedRoleIds ?? []).join(".")}` : ""}`).join(",")}-${(team.roles ?? []).map((r) => r.id).join(",")}` : ""}:${inactiveIds.size}`}
          team={team}
          people={people}
          roles={roles}
          teamsOf={teamsOf}
          canManage={canManage}
          onDirtyChange={setIsDirty}
          onSaved={handleSaved}
          onDeleted={handleDeleted}
          showToast={showToast}
        />
      )}
    </div>
  );
}

function TeamForm({
  team,
  people,
  roles,
  teamsOf,
  canManage,
  onDirtyChange,
  onSaved,
  onDeleted,
  showToast,
}: {
  /** null: yeni ekip */
  team: Team | null;
  people: UserAccess[];
  roles: Role[];
  teamsOf: Map<number, string[]>;
  canManage: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (team: Team, created: boolean) => void;
  onDeleted: (id: number) => void;
  showToast: (toast: ToastInput) => void;
}) {
  const isNew = team === null;
  const initialName = team?.name ?? "";
  // İşten ayrılmış yönetici gösterilmez; yerine yenisi seçilmeli
  const managerLeft = team ? people.find((p) => p.id === team.manager.id)?.isActive === false : false;
  const initialManagerId = team && !managerLeft ? team.manager.id : null;
  // İşten ayrılmış (pasif) üyeler hiç gösterilmez; kaydedince ekipten de silinir
  const initialMemberIds = useMemo(() => {
    const inactive = new Set(people.filter((p) => !p.isActive).map((p) => p.id));
    return team?.members.map((m) => m.id).filter((id) => !inactive.has(id)) ?? [];
  }, [team, people]);
  const initialRoleIds = useMemo(
    () => team?.roles?.map((r) => r.id) ?? [],
    [team],
  );
  // Üyeye geçmeyen ekip rolleri: "kişiId:rolId" anahtarları
  const initialBlocks = useMemo(
    () =>
      team?.members
        .filter((m) => initialMemberIds.includes(m.id))
        .flatMap((m) => (m.blockedRoleIds ?? []).map((roleId) => blockKey(m.id, roleId))) ?? [],
    [team, initialMemberIds],
  );
  // Admin rolü ekibe verilmez; kişiye tek tek verilir
  const teamRoleOptions = roles.filter((r) => !r.isSystem);

  const [name, setName] = useState(initialName);
  const [managerId, setManagerId] = useState<number | null>(initialManagerId);
  const [memberIds, setMemberIds] = useState<number[]>(initialMemberIds);
  const [roleIds, setRoleIds] = useState<number[]>(initialRoleIds);
  // Ekipten çıkan üyenin ayarı da burada kalır: "Vazgeç" deyince geri gelir.
  // Kaydederken yalnız ekipte kalan üyeler ve seçili roller gönderilir.
  const [blocks, setBlocks] = useState<string[]>(initialBlocks);
  const [pickId, setPickId] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Seçilebilecekler: aktif kişiler (ekipteki pasif kişi listede kalır)
  const personById = useMemo(
    () => new Map(people.map((p) => [p.id, p])),
    [people],
  );
  const activePeople = useMemo(
    () => people.filter((p) => p.isActive).sort(byName),
    [people],
  );

  const members = memberIds
    .map((id) => personById.get(id) ?? team?.members.find((m) => m.id === id))
    .filter((p): p is TeamPerson => Boolean(p))
    .sort(byName);
  // Kaydedilmiş üyeyken listeden çıkarılanlar: kaydedene kadar soluk görünür
  const removedMembers = initialMemberIds
    .filter((id) => !memberIds.includes(id) && id !== managerId)
    .map((id) => personById.get(id) ?? team?.members.find((m) => m.id === id))
    .filter((p): p is TeamPerson => Boolean(p));
  const rows = [
    ...members.map((person) => ({ person, removed: false })),
    ...removedMembers.map((person) => ({ person, removed: true })),
  ].sort((a, b) => byName(a.person, b.person));
  const selectedRoles = roleIds
    .map((id) => roles.find((r) => r.id === id))
    .filter((r): r is Role => Boolean(r))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  const activeBlocks = effectiveBlocks(blocks, memberIds, roleIds);
  const isBlocked = (personId: number, roleId: number) =>
    activeBlocks.includes(blockKey(personId, roleId));
  const membersWithBlocks = members.filter((p) =>
    roleIds.some((r) => isBlocked(p.id, r)),
  ).length;
  const membersGettingNone = members.filter(
    (p) => roleIds.length > 0 && roleIds.every((r) => isBlocked(p.id, r)),
  ).length;
  const memberOptions = activePeople.filter(
    (p) => p.id !== managerId && !memberIds.includes(p.id),
  );

  const dirty =
    name.trim() !== initialName ||
    managerId !== initialManagerId ||
    !sameSet(memberIds, initialMemberIds) ||
    !sameSet(roleIds, initialRoleIds) ||
    !sameSet(activeBlocks, effectiveBlocks(initialBlocks, initialMemberIds, initialRoleIds));

  function update(next: {
    name?: string;
    managerId?: number | null;
    memberIds?: number[];
    roleIds?: number[];
    blocks?: string[];
  }) {
    const n = next.name ?? name;
    const m = next.managerId !== undefined ? next.managerId : managerId;
    const ids = next.memberIds ?? memberIds;
    const rIds = next.roleIds ?? roleIds;
    const b = next.blocks ?? blocks;
    if (next.name !== undefined) setName(n);
    if (next.managerId !== undefined) setManagerId(m);
    if (next.memberIds) setMemberIds(ids);
    if (next.roleIds) setRoleIds(rIds);
    if (next.blocks) setBlocks(b);
    setError(null);
    onDirtyChange(
      n.trim() !== initialName ||
      m !== initialManagerId ||
      !sameSet(ids, initialMemberIds) ||
      !sameSet(rIds, initialRoleIds) ||
      !sameSet(
        effectiveBlocks(b, ids, rIds),
        effectiveBlocks(initialBlocks, initialMemberIds, initialRoleIds),
      ),
    );
  }

  /** Bu ekip rolü bu üyeye geçsin / geçmesin */
  function toggleBlock(personId: number, roleId: number) {
    const key = blockKey(personId, roleId);
    update({
      blocks: blocks.includes(key)
        ? blocks.filter((k) => k !== key)
        : [...blocks, key],
    });
  }

  function toggleRole(id: number) {
    update({
      roleIds: roleIds.includes(id)
        ? roleIds.filter((r) => r !== id)
        : [...roleIds, id],
    });
  }

  function chooseManager(value: string) {
    const id = value ? Number(value) : null;
    // Yönetici aynı zamanda üye olarak tutulmaz
    update({
      managerId: id,
      memberIds: id ? memberIds.filter((m) => m !== id) : memberIds,
    });
  }

  function addMember() {
    if (!pickId) return;
    update({ memberIds: [...memberIds, Number(pickId)] });
    setPickId("");
  }

  function reset() {
    setName(initialName);
    setManagerId(initialManagerId);
    setMemberIds(initialMemberIds);
    setRoleIds(initialRoleIds);
    setBlocks(initialBlocks);
    setError(null);
    onDirtyChange(false);
  }

  async function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Ekip adı zorunludur.");
      return;
    }
    if (!managerId) {
      setError("Ekip yöneticisini seç.");
      return;
    }

    setIsSaving(true);
    try {
      const input = {
        name: trimmed,
        managerId,
        memberIds,
        roleIds,
        roleBlocks: activeBlocks.map(parseBlockKey),
      };
      const saved = isNew
        ? await createTeam(input)
        : await updateTeam(team.id, input);
      onSaved(saved, isNew);
      showToast({
        kind: "success",
        title: isNew ? `"${saved.name}" ekibi kuruldu.` : "Ekip kaydedildi.",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      setError(message ?? "Ekip kaydedilemedi.");
      showToast({ kind: "error", title: "Ekip kaydedilemedi.", description: message });
    } finally {
      setIsSaving(false);
    }
  }

  function handleDelete() {
    if (!team) return;
    showToast({
      kind: "confirm",
      title: `"${team.name}" ekibi silinsin mi?`,
      description: "Kişiler silinmez, sadece ekip kaldırılır.",
      actionLabel: "Ekibi sil",
      danger: true,
      onAction: () => void applyDelete(team),
    });
  }

  async function applyDelete(target: Team) {
    setIsSaving(true);
    try {
      await deleteTeam(target.id);
      onDeleted(target.id);
      showToast({ kind: "success", title: `"${target.name}" ekibi silindi.` });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Ekip silinemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
      setIsSaving(false);
    }
  }

  const manager = managerId ? personById.get(managerId) : null;

  return (
    <section
      aria-label={isNew ? "Yeni ekip" : `${team.name} ekibi`}
      className="min-w-0 flex-[3_1_320px] overflow-hidden rounded-xl border border-border bg-card lg:relative lg:min-h-0 lg:overflow-y-auto"
    >
      {/* Yalnız görüntülemede bütün kutular ve düğmeler tek yerden kapanır */}
      <fieldset disabled={!canManage} className="contents">
      {/* Üst: ad */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 sm:px-5 py-4 lg:sticky lg:top-0 lg:z-10 lg:bg-card lg:px-4 lg:py-2">
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5">
          <label htmlFor="team-name" className="text-xs font-medium text-muted-foreground">
            Ekip adı
          </label>
          <input
            id="team-name"
            value={name}
            disabled={isSaving}
            placeholder="Örn. Satış ekibi"
            onChange={(event) => update({ name: event.target.value })}
            className="h-10 w-full max-w-sm rounded-lg border border-input bg-popover px-3 text-[15px] font-medium outline-none focus:border-ring disabled:opacity-70"
          />
        </div>
        {!isNew && (
          <div className="flex flex-col items-end gap-1.5">
            <span className="text-sm text-muted-foreground tabular-nums">
              {initialMemberIds.length} üye
            </span>
            {canManage && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-destructive md:text-xs"
                disabled={isSaving}
                onClick={handleDelete}
              >
                <Trash2 className="size-3.5" aria-hidden />
                Ekibi sil
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Yönetici */}
      <div className="flex flex-col gap-2.5 border-b border-border px-4 sm:px-5 py-4 lg:gap-2 lg:px-4 lg:py-2.5">
        <div className="flex flex-col gap-0.5">
          <label htmlFor="team-manager" className="text-[13px] font-semibold">
            Ekip yöneticisi
          </label>
          <span className="text-xs text-muted-foreground">
            Üyeler rapor yazarken alıcı olarak bu kişi hazır gelir. Yöneticiye
            &quot;Çalışanların raporlarını oku&quot; izni kendiliğinden verilir.
          </span>
        </div>
        <select
          id="team-manager"
          value={managerId ?? ""}
          disabled={isSaving}
          onChange={(event) => chooseManager(event.target.value)}
          className="h-10 w-full max-w-sm rounded-lg border border-input bg-popover px-3 text-sm"
        >
          <option value="">Yönetici seç</option>
          {activePeople.map((person) => (
            <option key={person.id} value={person.id}>
              {fullName(person)}
            </option>
          ))}
        </select>
        {manager && (
          <PersonRoles
            person={manager}
            roles={roles}
            teamId={team?.id ?? null}
            getsTeamRole={selectedRoles.length > 0}
            thisTeamRoles={selectedRoles}
          />
        )}
        {managerLeft && !managerId && (
          <p className="text-xs font-medium text-warning">
            Önceki yönetici işten ayrıldı. Ekibi kaydetmek için yeni bir yönetici seç.
          </p>
        )}
      </div>

      {/* Ekip rolleri */}
      <div className="flex flex-col gap-2.5 border-b border-border px-4 sm:px-5 py-4 lg:gap-2 lg:px-4 lg:py-2.5">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-[13px] font-semibold">
            Ekip rolleri{roleIds.length > 0 ? ` · ${roleIds.length}` : ""}
          </h3>
          <span className="text-xs text-muted-foreground">
            Yönetici ve bütün üyeler bu rollerin izinlerini alır. Ekibe katılan
            kendiliğinden alır, ekipten çıkan kaybeder.
          </span>
        </div>
        {teamRoleOptions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Verilebilecek rol yok. Önce Roller sekmesinden bir rol oluştur.
          </p>
        ) : (
          <div role="group" aria-label="Ekip rolleri" className="flex flex-wrap gap-2">
            {teamRoleOptions.map((role) => {
              const on = roleIds.includes(role.id);
              return (
                <button
                  key={role.id}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  disabled={isSaving}
                  onClick={() => toggleRole(role.id)}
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
        )}
        {roleIds.length > 0 && (
          <p className="text-xs text-subtle">
            {members.length - membersGettingNone + (managerId ? 1 : 0)} kişi bu rolleri alıyor
            {managerId && manager ? ` (yönetici ${fullName(manager)} dahil)` : ""}.
            {membersWithBlocks > 0
              ? ` ${membersWithBlocks} üyede bazı roller kapalı (üye satırında üstü çizili).`
              : ""}{" "}
            {canManage &&
              "Bir rolün bir üyeye geçmemesi için üye satırındaki rol adına bas. Admin rolü ekibe verilemez."}
          </p>
        )}
      </div>

      {/* Üyeler */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 sm:px-5 pt-4 pb-1">
        <h3 className="text-[13px] font-semibold">Üyeler · {members.length}</h3>
        <span className="text-xs text-subtle">Bir kişi birden fazla ekipte olabilir</span>
      </div>
      <ul className="flex flex-col px-4 sm:px-5">
        {rows.length === 0 && (
          <li className="py-4 text-sm text-muted-foreground">Henüz üye yok.</li>
        )}
        {rows.map(({ person, removed }) => {
          const others = (teamsOf.get(person.id) ?? []).filter(
            (n) => n !== initialName,
          );
          if (removed) {
            return (
              <li
                key={person.id}
                className="flex items-center gap-3 border-b border-border/60 py-2.5 opacity-70 last:border-b-0"
              >
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-muted-foreground"
                >
                  {initials(person)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium line-through">{fullName(person)}</span>
                  <span className="truncate text-xs text-destructive">
                    Kaydedince ekipten çıkacak
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => update({ memberIds: [...memberIds, person.id] })}
                >
                  Vazgeç
                </Button>
              </li>
            );
          }
          return (
            <li
              key={person.id}
              className="flex items-center gap-3 border-b border-border/60 py-2.5 last:border-b-0"
            >
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-accent-foreground"
              >
                {initials(person)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1.5 xl:flex-row xl:items-center xl:gap-4">
                <span className="flex min-w-0 flex-col xl:w-44 xl:shrink-0">
                  <span className="truncate text-sm font-medium">{fullName(person)}</span>
                  <span className="truncate text-xs text-subtle">
                    {others.length > 0 ? `Ayrıca: ${others.join(", ")}` : "Sadece bu ekipte"}
                  </span>
                </span>
                <PersonRoles
                  person={personById.get(person.id)}
                  roles={roles}
                  teamId={team?.id ?? null}
                  getsTeamRole={selectedRoles.some((role) => !isBlocked(person.id, role.id))}
                />
              </span>
              {selectedRoles.length > 0 && (
                <span className="flex max-w-[45%] flex-wrap items-center justify-end gap-1.5">
                  <span className="hidden text-xs text-subtle md:inline">Bu ekipten:</span>
                  {selectedRoles.map((role) => {
                    const off = isBlocked(person.id, role.id);
                    return (
                      <button
                        key={role.id}
                        type="button"
                        disabled={isSaving}
                        aria-pressed={!off}
                        onClick={() => toggleBlock(person.id, role.id)}
                        title={
                          off
                            ? `"${role.name}" bu kişiye geçmiyor. Basınca yeniden geçer.`
                            : `"${role.name}" bu kişiye geçiyor. Basınca geçmez (kişi ekipte kalır; rol sonradan değişse de ona geçmez).`
                        }
                        className={cn(
                          "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors",
                          off
                            ? "border-destructive/40 bg-destructive/5 text-destructive"
                            : "border-dashed border-chart-4 text-chart-4 hover:border-destructive/40 hover:text-destructive",
                        )}
                      >
                        {off ? <X className="size-3" aria-hidden /> : <Check className="size-3" aria-hidden />}
                        <span className={cn(off && "line-through")}>{role.name}</span>
                      </button>
                    );
                  })}
                </span>
              )}
              {canManage && (
              <Button
                variant="outline"
                size="icon"
                className="size-9"
                aria-label={`${fullName(person)} ekipten çıkar`}
                disabled={isSaving}
                onClick={() =>
                  update({ memberIds: memberIds.filter((id) => id !== person.id) })
                }
              >
                <X className="size-4" aria-hidden />
              </Button>
              )}
            </li>
          );
        })}
      </ul>

      {canManage && (
      <div className="flex flex-wrap items-end gap-2.5 px-4 sm:px-5 pt-3 pb-5">
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5">
          <label htmlFor="team-add-member" className="text-xs font-medium text-muted-foreground">
            Üye ekle
          </label>
          <select
            id="team-add-member"
            value={pickId}
            disabled={isSaving}
            onChange={(event) => setPickId(event.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-popover px-3 text-sm"
          >
            <option value="">Kişi seç</option>
            {memberOptions.map((person) => (
              <option key={person.id} value={person.id}>
                {fullName(person)}
              </option>
            ))}
          </select>
        </div>
        <Button
          variant="outline"
          className="h-10 gap-1.5"
          disabled={!pickId || isSaving}
          onClick={addMember}
        >
          <Plus className="size-4" aria-hidden />
          Ekle
        </Button>
      </div>
      )}
      </fieldset>

      {/* Alt: kaydet */}
      {canManage && (
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-4 sm:px-5 py-3 lg:z-10 lg:px-4 lg:py-1.5">
        <p
          aria-live="polite"
          className={cn(
            "text-sm",
            error
              ? "font-medium text-destructive"
              : dirty && !isNew
                ? "font-medium text-warning"
                : "text-muted-foreground",
          )}
        >
          {error ??
            (isNew
              ? "Adını yaz, yöneticisini ve üyelerini seç."
              : dirty
                ? "Kaydedilmemiş değişiklik var"
                : "Değişiklik yok.")}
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
            disabled={(!dirty && !isNew) || isSaving}
            onClick={() => void handleSave()}
          >
            {isSaving && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {isNew ? "Ekibi kur" : "Kaydet"}
          </Button>
        </div>
      </div>
      )}
    </section>
  );
}

/**
 * Kişinin aldığı roller: kendi rolleri (dolu) ve diğer ekiplerinden gelenler
 * (kesik çizgili). Bu ekibin rolleri üye satırında ayrı düğmelerle görünür;
 * yöneticide `thisTeamRoles` ile buraya eklenir.
 */
function PersonRoles({
  person,
  roles,
  teamId,
  getsTeamRole,
  thisTeamRoles = [],
}: {
  person: UserAccess | undefined;
  roles: Role[];
  /** null: henüz kaydedilmemiş ekip */
  teamId: number | null;
  /** Bu ekipten en az bir rol alıyor: "Rolü yok" yazılmaz */
  getsTeamRole: boolean;
  thisTeamRoles?: Role[];
}) {
  if (!person) return null;

  const own = roles.filter((role) => person.roleIds.includes(role.id));
  // Bu ekibin kayıtlı rolleri sayılmaz: ekrandaki (kaydedilmemiş) seçim geçerli
  const fromOtherTeams = (person.teamRoles ?? [])
    .filter((item) => item.teamId !== teamId)
    .flatMap((item) => {
      const role = roles.find((r) => r.id === item.roleId);
      return role ? [{ role, teamId: item.teamId, teamName: item.teamName }] : [];
    });

  if (own.length === 0 && fromOtherTeams.length === 0 && !getsTeamRole) {
    return <span className="text-xs text-warning">Hiç rolü yok</span>;
  }

  return (
    <ul aria-label={`${fullName(person)} rolleri`} className="flex min-w-0 flex-wrap items-center gap-1.5">
      <li className="text-xs text-subtle">{own.length > 0 ? "Kendi rolleri:" : "Kendi rolü yok"}</li>
      {own.map((role) => (
        <li
          key={role.id}
          title={`"${role.name}" kişinin kendi rolü. Kullanıcı rolleri ya da Yetki matrisinden değişir.`}
          className="inline-block rounded-xl bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground"
        >
          {role.name}
        </li>
      ))}
      {fromOtherTeams.map(({ role, teamId: id, teamName }) => (
        <li
          key={`${id}-${role.id}`}
          title={`"${role.name}" rolü ${teamName} ekibinden geliyor.`}
          className="inline-block rounded-xl border border-dashed border-chart-4 px-2.5 py-0.5 text-xs text-chart-4"
        >
          <span className="font-medium">{role.name}</span>
          <span className="ml-1 text-muted-foreground">· {teamName}</span>
        </li>
      ))}
      {thisTeamRoles.map((role) => (
        <li
          key={`bu-${role.id}`}
          title={`"${role.name}" bu ekipten geliyor. Yönetici ekibin bütün rollerini alır.`}
          className="inline-block rounded-xl border border-dashed border-chart-4 px-2.5 py-0.5 text-xs text-chart-4"
        >
          <span className="font-medium">{role.name}</span>
          <span className="ml-1 text-muted-foreground">· bu ekipten</span>
        </li>
      ))}
    </ul>
  );
}
