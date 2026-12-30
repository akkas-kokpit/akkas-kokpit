"use client";

import { Lock } from "lucide-react";

import { cn } from "@/lib/utils";
import { fullName, teamsGivingRole, type Role, type UserAccess } from "@/lib/role-permissions";

import { PermissionCheckbox } from "./permission-sections";

/**
 * Yetki matrisi → Kişiler × Roller: satırlar kişiler, sütunlar roller.
 * Kutuya tıklayınca rol kişiye verilir / alınır; değişiklikler taslaktır,
 * onaylanıp kaydedilene kadar geçerli olmaz. Kurallar Kullanıcı rolleri ile aynı.
 */
export function RoleAssignmentTable({
  people,
  roles,
  roleIdsOf,
  readOnlyReason,
  canGiveAdmin,
  canManage,
  isSaving,
  onToggle,
}: {
  people: UserAccess[];
  roles: Role[];
  /** Kişinin taslakla birlikte KENDİ rolleri (ekipten gelenler hariç) */
  roleIdsOf: (person: UserAccess) => number[];
  /** Satır değiştirilemiyorsa nedeni; değiştirilebiliyorsa null */
  readOnlyReason: (person: UserAccess) => string | null;
  /** Admin rolünü yalnızca Admin verebilir */
  canGiveAdmin: boolean;
  /** false: yalnız görüntüleme */
  canManage: boolean;
  isSaving: boolean;
  onToggle: (person: UserAccess, roleId: number) => void;
}) {
  if (people.length === 0) {
    return (
      <p className="px-4 py-10 text-center text-sm text-muted-foreground">
        Bu filtreye uyan kişi yok.
      </p>
    );
  }

  return (
    <table className="w-max border-separate border-spacing-0 text-sm">
      <thead>
        <tr>
          <th
            scope="col"
            className="sticky top-0 left-0 z-30 w-[150px] min-w-[150px] border-r border-b border-border bg-secondary px-2.5 py-1.5 text-left align-bottom text-xs font-semibold text-muted-foreground sm:w-[240px] sm:min-w-[240px]"
          >
            Kişi · {people.length}
          </th>
          {roles.map((role) => (
            <th
              key={role.id}
              scope="col"
              className="sticky top-0 z-20 w-[92px] min-w-[92px] border-r border-b border-border bg-secondary px-1.5 py-1.5 text-center align-bottom text-xs font-semibold"
            >
              <span className="line-clamp-2 leading-tight" title={role.name}>
                {role.name}
              </span>
              <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                {people.filter((person) => roleIdsOf(person).includes(role.id)).length} kişi
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {people.map((person) => {
          const name = fullName(person);
          const lockedBy = readOnlyReason(person);
          const own = roleIdsOf(person);
          return (
            <tr key={person.id} className="group">
              <th
                scope="row"
                className="sticky left-0 z-10 w-[150px] max-w-[150px] min-w-[150px] border-r border-b border-border bg-card px-2.5 text-left text-xs font-medium group-hover:bg-secondary sm:w-[240px] sm:max-w-[240px] sm:min-w-[240px] dark:group-hover:bg-accent"
              >
                <span className="flex items-center gap-1.5">
                  <span className="min-w-0 truncate" title={name}>
                    {name}
                  </span>
                  {lockedBy && (
                    <span title={lockedBy} className="ml-auto shrink-0 text-subtle">
                      <Lock className="size-3" aria-label={lockedBy} />
                    </span>
                  )}
                </span>
              </th>
              {roles.map((role) => {
                const on = own.includes(role.id);
                const changed = on !== person.roleIds.includes(role.id);
                const teams = teamsGivingRole(person, role.id);
                const reason =
                  lockedBy ??
                  (role.isSystem && !canGiveAdmin
                    ? "Admin rolünü yalnızca Admin verebilir"
                    : null);
                const disabled = !canManage || reason !== null || isSaving;
                return (
                  <td
                    key={role.id}
                    className={cn(
                      "border-r border-b border-border p-0",
                      changed
                        ? "bg-warning-muted"
                        : "bg-card group-hover:bg-secondary dark:group-hover:bg-accent",
                    )}
                  >
                    <label
                      title={
                        canManage
                          ? (reason ?? `${name}: ${role.name} rolünü ${on ? "al" : "ver"}`)
                          : `${name}: ${role.name}`
                      }
                      className={cn(
                        "relative flex h-10 items-center justify-center gap-1.5 sm:h-7",
                        disabled ? "cursor-default" : "cursor-pointer",
                      )}
                    >
                      <PermissionCheckbox
                        checked={on}
                        disabled={disabled}
                        onChange={() => onToggle(person, role.id)}
                        aria-label={`${name}: ${role.name} rolü`}
                      />
                      {teams.length > 0 && (
                        <span
                          role="img"
                          aria-label={`Ekibinden geliyor: ${teams.join(", ")}`}
                          title={`Ekibinden geliyor: ${teams.join(", ")}. Ekipler sekmesinden değişir.`}
                          className="rounded border border-dashed border-chart-4 px-1 text-[10px] leading-4 font-semibold text-chart-4"
                        >
                          E
                        </span>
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
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
