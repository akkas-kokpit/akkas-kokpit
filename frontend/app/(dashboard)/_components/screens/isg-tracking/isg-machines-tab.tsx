"use client";

import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Pencil, Plus, Search } from "lucide-react";

import {
  dueStatus,
  monthsLabel,
  todayString,
  updateIsgMachine,
  type DueStatus,
  type IsgMachine,
} from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { MachineDialog } from "./isg-tracking-dialogs";
import {
  DUE_ROW_CLASS,
  DueDate,
  EmptyRow,
  FileCell,
  dateLabel,
  iconButtonClass,
  readableError,
  tdClass,
  thClass,
  type NotifyFn,
} from "./isg-tracking-ui";
import { FilterChips } from "./isg-trainings-tab";

export type MachineFilter = "active" | "WARRANTY" | "NO_CONTRACT" | "inactive";

const FILTERS: { value: MachineFilter; label: string }[] = [
  { value: "active", label: "Aktif makineler" },
  { value: "WARRANTY", label: "Garantisi biten / yaklaşan" },
  { value: "NO_CONTRACT", label: "Sözleşmesi yüklenmemiş" },
  { value: "inactive", label: "Pasif" },
];

const WARRANTY_LABELS: Partial<Record<DueStatus, string>> = {
  OK: "Garantide",
  SOON: "Garanti bitiyor",
  OVERDUE: "Garanti bitti",
};

/** "Toyota 8FBE · SN 123" */
export function machineSubtitle(machine: IsgMachine): string {
  const name = [machine.brand, machine.model].filter(Boolean).join(" ");
  return [name, machine.serialNumber ? `SN ${machine.serialNumber}` : ""].filter(Boolean).join(" · ");
}

export function matchesMachineSearch(machine: IsgMachine, query: string): boolean {
  if (!query) return true;
  return [machine.name, machine.brand, machine.model, machine.serialNumber, machine.location, machine.supplier]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("tr")
    .includes(query);
}

export function MachinesTab({
  machines,
  canManage,
  filter,
  onFilterChange,
  notify,
  reload,
}: {
  machines: IsgMachine[];
  canManage: boolean;
  filter: MachineFilter;
  onFilterChange: (filter: MachineFilter) => void;
  notify: NotifyFn;
  reload: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<IsgMachine | "new" | null>(null);
  const [toggling, setToggling] = useState<IsgMachine | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  const today = todayString();

  const withStatus = useMemo(
    () => machines.map((m) => ({ machine: m, status: m.isActive ? dueStatus(m.warrantyEndDate, today) : "NONE" as DueStatus })),
    [machines, today],
  );

  const counts = useMemo(() => {
    const result: Record<MachineFilter, number> = { active: 0, WARRANTY: 0, NO_CONTRACT: 0, inactive: 0 };
    for (const { machine, status } of withStatus) {
      if (!machine.isActive) {
        result.inactive += 1;
        continue;
      }
      result.active += 1;
      if (status === "OVERDUE" || status === "SOON") result.WARRANTY += 1;
      if (!machine.contract) result.NO_CONTRACT += 1;
    }
    return result;
  }, [withStatus]);

  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("tr");
    return withStatus.filter(({ machine, status }) => {
      if (filter === "inactive" ? machine.isActive : !machine.isActive) return false;
      if (filter === "WARRANTY" && status !== "OVERDUE" && status !== "SOON") return false;
      if (filter === "NO_CONTRACT" && machine.contract) return false;
      return matchesMachineSearch(machine, query);
    });
  }, [withStatus, filter, search]);

  async function confirmToggle() {
    if (!toggling) return;
    setToggleBusy(true);
    try {
      await updateIsgMachine(toggling.id, { isActive: !toggling.isActive });
      notify("success", toggling.isActive ? `${toggling.name} pasife alındı.` : `${toggling.name} aktif yapıldı.`);
      setToggling(null);
      await reload();
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setToggleBusy(false);
    }
  }

  const colSpan = canManage ? 7 : 6;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <FilterChips value={filter} options={FILTERS} counts={counts} onChange={onFilterChange} />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              className={`${inputClass} w-64 pl-8`}
              placeholder="Makine, seri no, konum ara"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {canManage && (
            <button type="button" className={primaryButtonClass} onClick={() => setEditing("new")}>
              <Plus className="size-4" aria-hidden />
              Makine ekle
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="border-b border-border bg-secondary/40">
            <tr>
              <th className={thClass}>Makine</th>
              <th className={thClass}>Konum</th>
              <th className={thClass}>Tedarikçi</th>
              <th className={thClass}>Satın alma</th>
              <th className={thClass}>Garanti bitişi</th>
              <th className={thClass}>Satın alma sözleşmesi</th>
              {canManage && <th className={thClass}><span className="sr-only">İşlemler</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <EmptyRow colSpan={colSpan}>
                {machines.length === 0
                  ? canManage
                    ? "Henüz makine yok. \"Makine ekle\" ile başlayın."
                    : "Henüz makine yok."
                  : "Bu filtreye uyan makine yok."}
              </EmptyRow>
            ) : (
              rows.map(({ machine, status }) => (
                <tr key={machine.id} className={cn(DUE_ROW_CLASS[status], !machine.isActive && "opacity-70")}>
                  <td className={tdClass}>
                    <p className="font-medium">{machine.name}</p>
                    {machineSubtitle(machine) && (
                      <p className="text-xs text-muted-foreground">{machineSubtitle(machine)}</p>
                    )}
                  </td>
                  <td className={cn(tdClass, "text-muted-foreground")}>{machine.location ?? "—"}</td>
                  <td className={cn(tdClass, "text-muted-foreground")}>{machine.supplier ?? "—"}</td>
                  <td className={tdClass}>
                    <span className="tabular-nums">{dateLabel(machine.purchaseDate)}</span>
                    {machine.warrantyMonths && (
                      <p className="text-xs text-muted-foreground">Garanti {monthsLabel(machine.warrantyMonths)}</p>
                    )}
                  </td>
                  <td className={tdClass}>
                    <DueDate value={machine.warrantyEndDate} status={status} labels={WARRANTY_LABELS} />
                  </td>
                  <td className={tdClass}>
                    <FileCell
                      kind="machines"
                      id={machine.id}
                      file={machine.contract}
                      canManage={canManage}
                      notify={notify}
                      onUploaded={() => void reload()}
                    />
                  </td>
                  {canManage && (
                    <td className={cn(tdClass, "whitespace-nowrap text-right")}>
                      <button
                        type="button"
                        className={iconButtonClass}
                        aria-label="Düzenle"
                        title="Düzenle"
                        onClick={() => setEditing(machine)}
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        className={iconButtonClass}
                        aria-label={machine.isActive ? "Pasife al" : "Aktif yap"}
                        title={machine.isActive ? "Pasife al" : "Aktif yap"}
                        onClick={() => setToggling(machine)}
                      >
                        {machine.isActive ? <Archive className="size-4" /> : <ArchiveRestore className="size-4" />}
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <MachineDialog
          machine={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(message, uploadFailed) => {
            setEditing(null);
            notify(uploadFailed ? "error" : "success", message);
            void reload();
          }}
        />
      )}

      <ConfirmDialog
        open={toggling !== null}
        title={toggling?.isActive ? "Makine pasife alınsın mı?" : "Makine aktif yapılsın mı?"}
        confirmLabel={toggling?.isActive ? "Pasife al" : "Aktif yap"}
        isBusy={toggleBusy}
        tone="default"
        onConfirm={() => void confirmToggle()}
        onCancel={() => setToggling(null)}
      >
        {toggling?.isActive
          ? `${toggling.name} bakım ve kalibrasyon takibinden çıkar ve uyarılarda görünmez. Kayıtları silinmez; istediğinizde yeniden aktif yapabilirsiniz.`
          : `${toggling?.name ?? ""} yeniden bakım ve kalibrasyon takibine alınır.`}
      </ConfirmDialog>
    </section>
  );
}
