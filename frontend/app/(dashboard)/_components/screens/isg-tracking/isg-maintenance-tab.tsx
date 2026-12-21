"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Gauge, Pencil, Search, Trash2, Wrench } from "lucide-react";

import {
  CALIBRATION_RESULT_LABELS,
  MAINTENANCE_TYPE_LABELS,
  calibrationState,
  deleteIsgCalibration,
  deleteIsgMaintenance,
  dueStatus,
  nextMaintenanceDate,
  todayString,
  type DueStatus,
  type IsgCalibration,
  type IsgMachine,
  type IsgMaintenance,
} from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { buttonClass, inputClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { CalibrationDialog, MaintenanceDialog } from "./isg-tracking-dialogs";
import {
  DUE_ROW_CLASS,
  DueDate,
  EmptyRow,
  FileCell,
  StatusBadge,
  dateLabel,
  iconButtonClass,
  readableError,
  tdClass,
  thClass,
  worstStatus,
  type NotifyFn,
} from "./isg-tracking-ui";
import { machineSubtitle, matchesMachineSearch } from "./isg-machines-tab";
import { FilterChips } from "./isg-trainings-tab";

export type MaintenanceFilter = "all" | "MAINTENANCE_DUE" | "CALIBRATION_DUE";

const FILTERS: { value: MaintenanceFilter; label: string }[] = [
  { value: "all", label: "Bütün aktif makineler" },
  { value: "MAINTENANCE_DUE", label: "Bakımı gelen / geçen" },
  { value: "CALIBRATION_DUE", label: "Kalibrasyon bekleyen" },
];

const MAINTENANCE_LABELS: Partial<Record<DueStatus, string>> = {
  OK: "Zamanı var",
  SOON: "Yaklaşıyor",
  OVERDUE: "Gecikti",
};

type DialogState =
  | { kind: "maintenance"; machine: IsgMachine; record: IsgMaintenance | null }
  | { kind: "calibration"; machine: IsgMachine; record: IsgCalibration | null };

type DeleteState =
  | { kind: "maintenance"; machine: IsgMachine; record: IsgMaintenance }
  | { kind: "calibration"; machine: IsgMachine; record: IsgCalibration };

function isDue(status: DueStatus): boolean {
  return status === "OVERDUE" || status === "SOON";
}

/** Makinenin geçmişi: bakım ve kalibrasyon kayıtları ayrı listelerde */
function MachineHistory({
  machine,
  canManage,
  notify,
  reload,
  onEdit,
  onDelete,
}: {
  machine: IsgMachine;
  canManage: boolean;
  notify: NotifyFn;
  reload: () => Promise<void>;
  onEdit: (state: DialogState) => void;
  onDelete: (state: DeleteState) => void;
}) {
  const subTh = "px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
  const subTd = "px-2 py-1.5 align-top";

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="rounded-lg border border-border bg-card">
        <p className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-sm font-semibold">
          <Wrench className="size-4 text-muted-foreground" aria-hidden /> Bakım kayıtları
        </p>
        {machine.maintenances.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted-foreground">Bakım kaydı yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={subTh}>Tarih</th>
                  <th className={subTh}>Tip</th>
                  <th className={subTh}>Sonraki</th>
                  <th className={subTh}>Yapan</th>
                  <th className={subTh}>Belge</th>
                  {canManage && <th className={subTh}><span className="sr-only">İşlemler</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {machine.maintenances.map((m) => (
                  <tr key={m.id}>
                    <td className={cn(subTd, "tabular-nums")}>{dateLabel(m.maintenanceDate)}</td>
                    <td className={subTd}>
                      {MAINTENANCE_TYPE_LABELS[m.type]}
                      {m.note && <p className="line-clamp-2 text-xs text-muted-foreground" title={m.note}>{m.note}</p>}
                    </td>
                    <td className={cn(subTd, "tabular-nums")}>{dateLabel(m.nextDate)}</td>
                    <td className={cn(subTd, "text-muted-foreground")}>{m.performedBy ?? "—"}</td>
                    <td className={subTd}>
                      <FileCell
                        kind="maintenances"
                        id={m.id}
                        file={m.file}
                        canManage={canManage}
                        notify={notify}
                        onUploaded={() => void reload()}
                      />
                    </td>
                    {canManage && (
                      <td className={cn(subTd, "whitespace-nowrap text-right")}>
                        <button
                          type="button"
                          className={iconButtonClass}
                          aria-label="Bakım kaydını düzenle"
                          onClick={() => onEdit({ kind: "maintenance", machine, record: m })}
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          className={iconButtonClass}
                          aria-label="Bakım kaydını kaldır"
                          onClick={() => onDelete({ kind: "maintenance", machine, record: m })}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-border bg-card">
        <p className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-sm font-semibold">
          <Gauge className="size-4 text-muted-foreground" aria-hidden /> Kalibrasyon kayıtları
        </p>
        {machine.calibrations.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted-foreground">Kalibrasyon kaydı yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={subTh}>Tarih</th>
                  <th className={subTh}>Sonuç</th>
                  <th className={subTh}>Sonraki</th>
                  <th className={subTh}>Yapan</th>
                  <th className={subTh}>Sertifika</th>
                  {canManage && <th className={subTh}><span className="sr-only">İşlemler</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {machine.calibrations.map((c) => (
                  <tr key={c.id}>
                    <td className={cn(subTd, "tabular-nums")}>{dateLabel(c.calibrationDate)}</td>
                    <td className={subTd}>
                      <StatusBadge status={c.result === "PASSED" ? "OK" : "OVERDUE"}>
                        {CALIBRATION_RESULT_LABELS[c.result]}
                      </StatusBadge>
                      {c.certificateNo && <p className="text-xs text-muted-foreground">No: {c.certificateNo}</p>}
                    </td>
                    <td className={cn(subTd, "tabular-nums")}>{dateLabel(c.nextDate)}</td>
                    <td className={cn(subTd, "text-muted-foreground")}>{c.performedBy ?? "—"}</td>
                    <td className={subTd}>
                      <FileCell
                        kind="calibrations"
                        id={c.id}
                        file={c.file}
                        canManage={canManage}
                        notify={notify}
                        onUploaded={() => void reload()}
                      />
                    </td>
                    {canManage && (
                      <td className={cn(subTd, "whitespace-nowrap text-right")}>
                        <button
                          type="button"
                          className={iconButtonClass}
                          aria-label="Kalibrasyon kaydını düzenle"
                          onClick={() => onEdit({ kind: "calibration", machine, record: c })}
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          className={iconButtonClass}
                          aria-label="Kalibrasyon kaydını kaldır"
                          onClick={() => onDelete({ kind: "calibration", machine, record: c })}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function MaintenanceTab({
  machines,
  canManage,
  filter,
  onFilterChange,
  notify,
  reload,
}: {
  machines: IsgMachine[];
  canManage: boolean;
  filter: MaintenanceFilter;
  onFilterChange: (filter: MaintenanceFilter) => void;
  notify: NotifyFn;
  reload: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [deleting, setDeleting] = useState<DeleteState | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const today = todayString();

  // Pasif makineler takip edilmez (Makineler sekmesinde "Pasif" filtresinde görünür)
  const items = useMemo(
    () =>
      machines
        .filter((m) => m.isActive)
        .map((machine) => {
          const next = nextMaintenanceDate(machine);
          return {
            machine,
            next,
            maintenanceStatus: dueStatus(next, today),
            calibration: calibrationState(machine, today),
          };
        }),
    [machines, today],
  );

  const counts = useMemo(() => {
    const result: Record<MaintenanceFilter, number> = { all: items.length, MAINTENANCE_DUE: 0, CALIBRATION_DUE: 0 };
    for (const item of items) {
      if (isDue(item.maintenanceStatus)) result.MAINTENANCE_DUE += 1;
      if (isDue(item.calibration.status)) result.CALIBRATION_DUE += 1;
    }
    return result;
  }, [items]);

  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("tr");
    return items.filter((item) => {
      if (filter === "MAINTENANCE_DUE" && !isDue(item.maintenanceStatus)) return false;
      if (filter === "CALIBRATION_DUE" && !isDue(item.calibration.status)) return false;
      return matchesMachineSearch(item.machine, query);
    });
  }, [items, filter, search]);

  function toggle(id: number) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      if (deleting.kind === "maintenance") await deleteIsgMaintenance(deleting.record.id);
      else await deleteIsgCalibration(deleting.record.id);
      notify("success", deleting.kind === "maintenance" ? "Bakım kaydı kaldırıldı." : "Kalibrasyon kaydı kaldırıldı.");
      setDeleting(null);
      await reload();
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setDeleteBusy(false);
    }
  }

  function onSaved(message: string, uploadFailed: boolean) {
    if (dialog) setExpanded((current) => new Set(current).add(dialog.machine.id));
    setDialog(null);
    notify(uploadFailed ? "error" : "success", message);
    void reload();
  }

  const colSpan = canManage ? 5 : 4;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <FilterChips value={filter} options={FILTERS} counts={counts} onChange={onFilterChange} />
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
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b border-border bg-secondary/40">
            <tr>
              <th className={thClass}>Makine</th>
              <th className={thClass}>Son bakım</th>
              <th className={thClass}>Sonraki bakım</th>
              <th className={thClass}>Kalibrasyon</th>
              {canManage && <th className={thClass}><span className="sr-only">İşlemler</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <EmptyRow colSpan={colSpan}>
                {items.length === 0
                  ? "Takip edilen aktif makine yok. Önce Makineler sekmesinden makine ekleyin."
                  : "Bu filtreye uyan makine yok."}
              </EmptyRow>
            ) : (
              rows.map(({ machine, next, maintenanceStatus, calibration }) => {
                const isOpen = expanded.has(machine.id);
                const last = machine.maintenances[0];
                const historyCount = machine.maintenances.length + machine.calibrations.length;
                return (
                  <Fragment key={machine.id}>
                    <tr className={DUE_ROW_CLASS[worstStatus(maintenanceStatus, calibration.status)]}>
                      <td className={tdClass}>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => toggle(machine.id)}
                          className="flex items-start gap-1.5 text-left"
                        >
                          {isOpen ? (
                            <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                          ) : (
                            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                          )}
                          <span>
                            <span className="font-medium">{machine.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {[machineSubtitle(machine), machine.location].filter(Boolean).join(" · ") || " "}
                            </span>
                            <span className="block text-xs text-primary">
                              {isOpen ? "Geçmişi gizle" : `Geçmiş (${historyCount})`}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className={tdClass}>
                        {last ? (
                          <>
                            <span className="tabular-nums">{dateLabel(last.maintenanceDate)}</span>
                            <p className="text-xs text-muted-foreground">{MAINTENANCE_TYPE_LABELS[last.type]}</p>
                          </>
                        ) : (
                          <span className="text-muted-foreground">Kayıt yok</span>
                        )}
                      </td>
                      <td className={tdClass}>
                        <DueDate value={next} status={maintenanceStatus} labels={MAINTENANCE_LABELS} />
                      </td>
                      <td className={tdClass}>
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={calibration.status}>{calibration.label}</StatusBadge>
                          {calibration.nextDate && (
                            <span className="text-xs text-muted-foreground">
                              Sonraki: {dateLabel(calibration.nextDate)}
                            </span>
                          )}
                        </div>
                      </td>
                      {canManage && (
                        <td className={cn(tdClass, "whitespace-nowrap text-right")}>
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              className={buttonClass}
                              onClick={() => setDialog({ kind: "maintenance", machine, record: null })}
                            >
                              <Wrench className="size-3.5" aria-hidden />
                              Bakım ekle
                            </button>
                            <button
                              type="button"
                              className={buttonClass}
                              onClick={() => setDialog({ kind: "calibration", machine, record: null })}
                            >
                              <Gauge className="size-3.5" aria-hidden />
                              Kalibrasyon ekle
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                    {isOpen && (
                      <tr className="bg-secondary/30">
                        <td colSpan={colSpan} className="px-3 py-3">
                          <MachineHistory
                            machine={machine}
                            canManage={canManage}
                            notify={notify}
                            reload={reload}
                            onEdit={setDialog}
                            onDelete={setDeleting}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {dialog?.kind === "maintenance" && (
        <MaintenanceDialog
          machine={dialog.machine}
          maintenance={dialog.record}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
      {dialog?.kind === "calibration" && (
        <CalibrationDialog
          machine={dialog.machine}
          calibration={dialog.record}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={deleting?.kind === "calibration" ? "Kalibrasyon kaydı kaldırılsın mı?" : "Bakım kaydı kaldırılsın mı?"}
        confirmLabel="Kaldır"
        isBusy={deleteBusy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      >
        {deleting && (
          <>
            {deleting.machine.name} –{" "}
            {dateLabel(
              deleting.kind === "maintenance" ? deleting.record.maintenanceDate : deleting.record.calibrationDate,
            )}{" "}
            tarihli kayıt listeden kalkar. Kayıt ve belgesi silinmez, sistemde saklanır.
          </>
        )}
      </ConfirmDialog>
    </section>
  );
}
