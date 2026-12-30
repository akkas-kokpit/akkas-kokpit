"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Gauge,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Wrench,
} from "lucide-react";

import {
  CALIBRATION_RESULT_LABELS,
  MAINTENANCE_TYPE_LABELS,
  currentPolicy,
  deleteIsgCalibration,
  deleteIsgInsurance,
  deleteIsgMaintenance,
  deleteIsgPeriodicControl,
  machineStatuses,
  monthsLabel,
  needsAttention,
  todayString,
  updateIsgMachine,
  type CheckState,
  type DueStatus,
  type IsgCalibration,
  type IsgFileInfo,
  type IsgFileKind,
  type IsgInsurancePolicy,
  type IsgMachine,
  type IsgMaintenance,
  type IsgPeriodicControl,
  type MachineStatuses,
} from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { buttonClass, inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import {
  CalibrationDialog,
  InsuranceDialog,
  MachineDialog,
  MaintenanceDialog,
  PeriodicControlDialog,
  type SavedFn,
} from "./isg-tracking-dialogs";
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
import { FilterChips } from "./isg-trainings-tab";

/*
 * Bakım ve Kalibrasyon sekmesi: her satır bir makine. Makine bilgileri, garanti,
 * sigorta, bakım, periyodik kontrol ve kalibrasyon durumu yan yana; makine adına
 * tıklanınca makine ayrıntıları ve bütün kayıtların geçmişi açılır.
 */

export type MaintenanceFilter =
  | "active"
  | "WARRANTY_INSURANCE"
  | "MAINTENANCE_DUE"
  | "PERIODIC_DUE"
  | "CALIBRATION_DUE"
  | "inactive";

const FILTERS: { value: MaintenanceFilter; label: string }[] = [
  { value: "active", label: "Aktif makineler" },
  { value: "WARRANTY_INSURANCE", label: "Garanti / sigorta biten" },
  { value: "MAINTENANCE_DUE", label: "Bakımı gelen / geçen" },
  { value: "PERIODIC_DUE", label: "Periyodik kontrol bekleyen" },
  { value: "CALIBRATION_DUE", label: "Kalibrasyon bekleyen" },
  { value: "inactive", label: "Pasif" },
];

const WARRANTY_LABELS: Partial<Record<DueStatus, string>> = {
  OK: "Garantide",
  SOON: "Garanti bitiyor",
  OVERDUE: "Garanti bitti",
};

const INSURANCE_LABELS: Partial<Record<DueStatus, string>> = {
  OK: "Sigortalı",
  SOON: "Sigorta bitiyor",
  OVERDUE: "Sigorta bitti",
};

const MAINTENANCE_LABELS: Partial<Record<DueStatus, string>> = {
  OK: "Zamanı var",
  SOON: "Yaklaşıyor",
  OVERDUE: "Gecikti",
};

/*
 * Makine tablosu Excel gibi ızgaralı: her sütunun arasında dikey çizgi, satır
 * aralarında yatay çizgi (tbody divide-y). Yalnızca bu tablo; açılan geçmiş
 * tabloları ve Personel Eğitimleri tablosu sade kalır.
 */
const GRID_CELL = "border-r border-border last:border-r-0";
const gridThClass = cn(thClass, GRID_CELL, "border-b-2");
const gridTdClass = cn(tdClass, GRID_CELL);

/** "Toyota 8FBE18 · SN TY-458921" */
export function machineSubtitle(machine: IsgMachine): string {
  const name = [machine.brand, machine.model].filter(Boolean).join(" ");
  return [name, machine.serialNumber ? `SN ${machine.serialNumber}` : ""].filter(Boolean).join(" · ");
}

function matchesSearch(machine: IsgMachine, query: string): boolean {
  if (!query) return true;
  const policy = currentPolicy(machine);
  return [
    machine.name,
    machine.brand,
    machine.model,
    machine.serialNumber,
    machine.location,
    machine.supplier,
    policy?.insurer,
    policy?.policyNo,
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("tr")
    .includes(query);
}

function matchesFilter(machine: IsgMachine, s: MachineStatuses, filter: MaintenanceFilter): boolean {
  if (filter === "inactive") return !machine.isActive;
  if (!machine.isActive) return false;
  switch (filter) {
    case "active":
      return true;
    case "WARRANTY_INSURANCE":
      return needsAttention(s.warranty) || needsAttention(s.insurance);
    case "MAINTENANCE_DUE":
      return needsAttention(s.maintenance);
    case "PERIODIC_DUE":
      return needsAttention(s.periodic.status);
    case "CALIBRATION_DUE":
      return needsAttention(s.calibration.status);
  }
}

/** Kalibrasyon ve periyodik kontrol hücresi: durum rozeti + sonraki tarih */
function CheckCell({ state }: { state: CheckState }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusBadge status={state.status}>{state.label}</StatusBadge>
      {state.nextDate && <span className="text-xs text-muted-foreground">Sonraki: {dateLabel(state.nextDate)}</span>}
    </div>
  );
}

/* ------------------------------- Ekle menüsü ------------------------------- */

type AddKind = "maintenance" | "periodic" | "calibration" | "insurance";

const ADD_ITEMS: { kind: AddKind; label: string; icon: typeof Wrench }[] = [
  { kind: "maintenance", label: "Bakım", icon: Wrench },
  { kind: "periodic", label: "Periyodik kontrol", icon: ClipboardCheck },
  { kind: "calibration", label: "Kalibrasyon", icon: Gauge },
  { kind: "insurance", label: "Sigorta poliçesi", icon: ShieldCheck },
];

/** Satırdaki "Kayıt ekle" açılır menüsü; dışarı tıklanınca ya da Esc ile kapanır */
function AddMenu({ onPick }: { onPick: (kind: AddKind) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={buttonClass}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Plus className="size-3.5" aria-hidden />
        Kayıt ekle
        <ChevronDown className="size-3.5" aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-1 w-48 overflow-hidden rounded-md border border-border bg-popover py-1 text-sm shadow-lg"
        >
          {ADD_ITEMS.map(({ kind, label, icon: Icon }) => (
            <button
              key={kind}
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-secondary"
              onClick={() => {
                setOpen(false);
                onPick(kind);
              }}
            >
              <Icon className="size-4 text-muted-foreground" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* --------------------------------- Geçmiş --------------------------------- */

type HistoryColumn<T> = { header: string; cell: (row: T) => ReactNode };

/** Geçmişteki bir kayıt listesi (bakım, periyodik kontrol, kalibrasyon, sigorta) */
function HistoryCard<T extends { id: number; file: IsgFileInfo | null }>({
  title,
  icon: Icon,
  rows,
  columns,
  fileKind,
  fileLabel,
  emptyText,
  canManage,
  notify,
  reload,
  onEdit,
  onDelete,
}: {
  title: string;
  icon: typeof Wrench;
  rows: T[];
  columns: HistoryColumn<T>[];
  fileKind: IsgFileKind;
  fileLabel: string;
  emptyText: string;
  canManage: boolean;
  notify: NotifyFn;
  reload: () => Promise<void>;
  onEdit: (row: T) => void;
  onDelete: (row: T) => void;
}) {
  const subTh = "px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
  const subTd = "px-2 py-1.5 align-top";

  return (
    <div className="rounded-lg border border-border bg-card">
      <p className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-sm font-semibold">
        <Icon className="size-4 text-muted-foreground" aria-hidden /> {title}
      </p>
      {rows.length === 0 ? (
        <p className="px-3 py-4 text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.header} className={subTh}>
                    {c.header}
                  </th>
                ))}
                <th className={subTh}>{fileLabel}</th>
                {canManage && (
                  <th className={subTh}>
                    <span className="sr-only">İşlemler</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.id}>
                  {columns.map((c) => (
                    <td key={c.header} className={subTd}>
                      {c.cell(row)}
                    </td>
                  ))}
                  <td className={subTd}>
                    <FileCell
                      kind={fileKind}
                      id={row.id}
                      file={row.file}
                      canManage={canManage}
                      notify={notify}
                      onUploaded={() => void reload()}
                    />
                  </td>
                  {canManage && (
                    <td className={cn(subTd, "whitespace-nowrap text-right")}>
                      <button type="button" className={iconButtonClass} aria-label="Düzenle" onClick={() => onEdit(row)}>
                        <Pencil className="size-3.5" />
                      </button>
                      <button type="button" className={iconButtonClass} aria-label="Kaldır" onClick={() => onDelete(row)}>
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
  );
}

const muted = (value: string | null) => <span className="text-muted-foreground">{value ?? "—"}</span>;
const date = (value: string | null) => <span className="tabular-nums">{dateLabel(value)}</span>;

function withNote(main: ReactNode, note: string | null) {
  return (
    <>
      {main}
      {note && (
        <p className="line-clamp-2 text-xs text-muted-foreground" title={note}>
          {note}
        </p>
      )}
    </>
  );
}

function resultBadge(result: "PASSED" | "FAILED", documentNo: string | null) {
  return (
    <>
      <StatusBadge status={result === "PASSED" ? "OK" : "OVERDUE"}>{CALIBRATION_RESULT_LABELS[result]}</StatusBadge>
      {documentNo && <p className="text-xs text-muted-foreground">No: {documentNo}</p>}
    </>
  );
}

type DialogState =
  | { kind: "machine"; machine: IsgMachine | null }
  | { kind: "maintenance"; machine: IsgMachine; record: IsgMaintenance | null }
  | { kind: "periodic"; machine: IsgMachine; record: IsgPeriodicControl | null }
  | { kind: "calibration"; machine: IsgMachine; record: IsgCalibration | null }
  | { kind: "insurance"; machine: IsgMachine; record: IsgInsurancePolicy | null };

type DeleteState =
  | { kind: "maintenance"; machine: IsgMachine; id: number; date: string }
  | { kind: "periodic"; machine: IsgMachine; id: number; date: string }
  | { kind: "calibration"; machine: IsgMachine; id: number; date: string }
  | { kind: "insurance"; machine: IsgMachine; id: number; date: string };

const DELETE_TEXT: Record<DeleteState["kind"], { title: string; done: string; run: (id: number) => Promise<void> }> = {
  maintenance: { title: "Bakım kaydı", done: "Bakım kaydı kaldırıldı.", run: deleteIsgMaintenance },
  periodic: { title: "Periyodik kontrol kaydı", done: "Periyodik kontrol kaydı kaldırıldı.", run: deleteIsgPeriodicControl },
  calibration: { title: "Kalibrasyon kaydı", done: "Kalibrasyon kaydı kaldırıldı.", run: deleteIsgCalibration },
  insurance: { title: "Sigorta poliçesi", done: "Sigorta poliçesi kaldırıldı.", run: deleteIsgInsurance },
};

/** Makine ayrıntıları ve dört kayıt listesi */
function MachineDetails({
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
  const common = { canManage, notify, reload };
  const info: [string, ReactNode][] = [
    ["Marka / model", [machine.brand, machine.model].filter(Boolean).join(" ") || "—"],
    ["Seri no", machine.serialNumber ?? "—"],
    ["Konum", machine.location ?? "—"],
    ["Tedarikçi", machine.supplier ?? "—"],
    ["Satın alma", dateLabel(machine.purchaseDate)],
    [
      "Garanti",
      machine.warrantyMonths
        ? `${monthsLabel(machine.warrantyMonths)}${machine.warrantyEndDate ? ` · ${dateLabel(machine.warrantyEndDate)} bitiş` : ""}`
        : "—",
    ],
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-x-6 gap-y-2 rounded-lg border border-border bg-card px-4 py-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        {info.map(([label, value]) => (
          <div key={label}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p>{value}</p>
          </div>
        ))}
        <div>
          <p className="text-xs text-muted-foreground">Satın alma sözleşmesi</p>
          <FileCell
            kind="machines"
            id={machine.id}
            file={machine.contract}
            canManage={canManage}
            notify={notify}
            onUploaded={() => void reload()}
          />
        </div>
        {machine.note && (
          <div className="sm:col-span-2 xl:col-span-3">
            <p className="text-xs text-muted-foreground">Not</p>
            <p className="whitespace-pre-line">{machine.note}</p>
          </div>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <HistoryCard
          {...common}
          title="Bakım kayıtları"
          icon={Wrench}
          rows={machine.maintenances}
          fileKind="maintenances"
          fileLabel="Belge"
          emptyText="Bakım kaydı yok."
          columns={[
            { header: "Tarih", cell: (m) => date(m.maintenanceDate) },
            { header: "Tip", cell: (m) => withNote(MAINTENANCE_TYPE_LABELS[m.type], m.note) },
            { header: "Sonraki", cell: (m) => date(m.nextDate) },
            { header: "Yapan", cell: (m) => muted(m.performedBy) },
          ]}
          onEdit={(record) => onEdit({ kind: "maintenance", machine, record })}
          onDelete={(r) => onDelete({ kind: "maintenance", machine, id: r.id, date: r.maintenanceDate })}
        />
        <HistoryCard
          {...common}
          title="Periyodik kontrol kayıtları"
          icon={ClipboardCheck}
          rows={machine.periodicControls}
          fileKind="periodic-controls"
          fileLabel="Rapor"
          emptyText="Periyodik kontrol kaydı yok."
          columns={[
            { header: "Tarih", cell: (p) => date(p.controlDate) },
            { header: "Sonuç", cell: (p) => withNote(resultBadge(p.result, p.reportNo), p.note) },
            { header: "Sonraki", cell: (p) => date(p.nextDate) },
            { header: "Yapan", cell: (p) => muted(p.performedBy) },
          ]}
          onEdit={(record) => onEdit({ kind: "periodic", machine, record })}
          onDelete={(r) => onDelete({ kind: "periodic", machine, id: r.id, date: r.controlDate })}
        />
        <HistoryCard
          {...common}
          title="Kalibrasyon kayıtları"
          icon={Gauge}
          rows={machine.calibrations}
          fileKind="calibrations"
          fileLabel="Sertifika"
          emptyText="Kalibrasyon kaydı yok."
          columns={[
            { header: "Tarih", cell: (c) => date(c.calibrationDate) },
            { header: "Sonuç", cell: (c) => withNote(resultBadge(c.result, c.certificateNo), c.note) },
            { header: "Sonraki", cell: (c) => date(c.nextDate) },
            { header: "Yapan", cell: (c) => muted(c.performedBy) },
          ]}
          onEdit={(record) => onEdit({ kind: "calibration", machine, record })}
          onDelete={(r) => onDelete({ kind: "calibration", machine, id: r.id, date: r.calibrationDate })}
        />
        <HistoryCard
          {...common}
          title="Sigorta poliçeleri"
          icon={ShieldCheck}
          rows={machine.insurancePolicies}
          fileKind="insurances"
          fileLabel="Poliçe"
          emptyText="Sigorta poliçesi yok."
          columns={[
            { header: "Şirket", cell: (i) => withNote(i.insurer, i.note) },
            { header: "Poliçe no", cell: (i) => muted(i.policyNo) },
            { header: "Başlangıç", cell: (i) => date(i.startDate) },
            { header: "Bitiş", cell: (i) => date(i.endDate) },
          ]}
          onEdit={(record) => onEdit({ kind: "insurance", machine, record })}
          onDelete={(r) => onDelete({ kind: "insurance", machine, id: r.id, date: r.startDate })}
        />
      </div>
    </div>
  );
}

/* --------------------------------- Sekme --------------------------------- */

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
  const [toggling, setToggling] = useState<IsgMachine | null>(null);
  const [busy, setBusy] = useState(false);

  const today = todayString();

  const items = useMemo(
    () => machines.map((machine) => ({ machine, s: machineStatuses(machine, today) })),
    [machines, today],
  );

  const counts = useMemo(() => {
    const result = Object.fromEntries(FILTERS.map((f) => [f.value, 0])) as Record<MaintenanceFilter, number>;
    for (const { machine, s } of items) {
      for (const f of FILTERS) if (matchesFilter(machine, s, f.value)) result[f.value] += 1;
    }
    return result;
  }, [items]);

  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("tr");
    return items.filter(({ machine, s }) => matchesFilter(machine, s, filter) && matchesSearch(machine, query));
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
    setBusy(true);
    try {
      await DELETE_TEXT[deleting.kind].run(deleting.id);
      notify("success", DELETE_TEXT[deleting.kind].done);
      setDeleting(null);
      await reload();
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function confirmToggle() {
    if (!toggling) return;
    setBusy(true);
    try {
      await updateIsgMachine(toggling.id, { isActive: !toggling.isActive });
      notify("success", toggling.isActive ? `${toggling.name} pasife alındı.` : `${toggling.name} aktif yapıldı.`);
      setToggling(null);
      await reload();
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setBusy(false);
    }
  }

  const onSaved: SavedFn = (message, uploadFailed) => {
    // Kayıt eklenen makinenin geçmişi açık kalsın
    if (dialog && dialog.kind !== "machine") setExpanded((current) => new Set(current).add(dialog.machine.id));
    setDialog(null);
    notify(uploadFailed ? "error" : "success", message);
    void reload();
  };

  const colSpan = canManage ? 7 : 6;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <FilterChips value={filter} options={FILTERS} counts={counts} onChange={onFilterChange} />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              className={`${inputClass} pl-8`}
              placeholder="Makine, seri no, konum, sigorta ara"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {canManage && (
            <button type="button" className={primaryButtonClass} onClick={() => setDialog({ kind: "machine", machine: null })}>
              <Plus className="size-4" aria-hidden />
              Makine ekle
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[1180px] text-sm">
          <thead className="border-b border-border bg-secondary/40">
            <tr>
              <th className={gridThClass}>Makine</th>
              <th className={gridThClass}>Garanti</th>
              <th className={gridThClass}>Sigorta</th>
              <th className={gridThClass}>Sonraki bakım</th>
              <th className={gridThClass}>Periyodik kontrol</th>
              <th className={gridThClass}>Kalibrasyon</th>
              {canManage && (
                <th className={gridThClass}>
                  <span className="sr-only">İşlemler</span>
                </th>
              )}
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
              rows.map(({ machine, s }) => {
                const isOpen = expanded.has(machine.id);
                const policy = currentPolicy(machine);
                const last = machine.maintenances[0];
                const historyCount =
                  machine.maintenances.length +
                  machine.periodicControls.length +
                  machine.calibrations.length +
                  machine.insurancePolicies.length;
                const rowStatus = machine.isActive
                  ? worstStatus(s.warranty, s.insurance, s.maintenance, s.periodic.status, s.calibration.status)
                  : "NONE";

                return (
                  <Fragment key={machine.id}>
                    <tr className={cn(DUE_ROW_CLASS[rowStatus], !machine.isActive && "opacity-70")}>
                      <td className={gridTdClass}>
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
                            {!machine.isActive && <span className="ml-1.5 text-xs text-muted-foreground">(pasif)</span>}
                            {machineSubtitle(machine) && (
                              <span className="block text-xs text-muted-foreground">{machineSubtitle(machine)}</span>
                            )}
                            {(machine.location || machine.supplier) && (
                              <span className="block text-xs text-muted-foreground">
                                {[machine.location, machine.supplier].filter(Boolean).join(" · ")}
                              </span>
                            )}
                            <span className="block text-xs text-primary">
                              {isOpen ? "Ayrıntıları gizle" : `Ayrıntılar ve geçmiş (${historyCount})`}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className={gridTdClass}>
                        <DueDate value={machine.warrantyEndDate} status={s.warranty} labels={WARRANTY_LABELS} />
                      </td>
                      <td className={gridTdClass}>
                        {policy ? (
                          <>
                            <DueDate value={policy.endDate} status={s.insurance} labels={INSURANCE_LABELS} />
                            <p className="mt-0.5 text-xs text-muted-foreground">{policy.insurer}</p>
                          </>
                        ) : (
                          <span className="text-sm text-muted-foreground">Poliçe yok</span>
                        )}
                      </td>
                      <td className={gridTdClass}>
                        <DueDate value={s.nextMaintenance} status={s.maintenance} labels={MAINTENANCE_LABELS} />
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {last
                            ? `Son: ${dateLabel(last.maintenanceDate)} · ${MAINTENANCE_TYPE_LABELS[last.type]}`
                            : "Bakım kaydı yok"}
                        </p>
                      </td>
                      <td className={gridTdClass}>
                        <CheckCell state={s.periodic} />
                      </td>
                      <td className={gridTdClass}>
                        <CheckCell state={s.calibration} />
                      </td>
                      {canManage && (
                        <td className={cn(gridTdClass, "whitespace-nowrap")}>
                          <div className="flex items-center justify-end gap-1">
                            {machine.isActive && (
                              <AddMenu onPick={(kind) => setDialog({ kind, machine, record: null })} />
                            )}
                            <button
                              type="button"
                              className={iconButtonClass}
                              aria-label="Makineyi düzenle"
                              title="Makineyi düzenle"
                              onClick={() => setDialog({ kind: "machine", machine })}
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
                          </div>
                        </td>
                      )}
                    </tr>
                    {isOpen && (
                      <tr className="bg-secondary/30">
                        <td colSpan={colSpan} className="px-3 py-3">
                          <MachineDetails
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

      {dialog?.kind === "machine" && (
        <MachineDialog machine={dialog.machine} onClose={() => setDialog(null)} onSaved={onSaved} />
      )}
      {dialog?.kind === "maintenance" && (
        <MaintenanceDialog
          machine={dialog.machine}
          maintenance={dialog.record}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
      {dialog?.kind === "periodic" && (
        <PeriodicControlDialog
          machine={dialog.machine}
          periodicControl={dialog.record}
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
      {dialog?.kind === "insurance" && (
        <InsuranceDialog
          machine={dialog.machine}
          insurance={dialog.record}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? `${DELETE_TEXT[deleting.kind].title} kaldırılsın mı?` : ""}
        confirmLabel="Kaldır"
        isBusy={busy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      >
        {deleting && (
          <>
            {deleting.machine.name} – {dateLabel(deleting.date)} tarihli kayıt listeden kalkar. Kayıt ve belgesi
            silinmez, sistemde saklanır.
          </>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={toggling !== null}
        title={toggling?.isActive ? "Makine pasife alınsın mı?" : "Makine aktif yapılsın mı?"}
        confirmLabel={toggling?.isActive ? "Pasife al" : "Aktif yap"}
        isBusy={busy}
        tone="default"
        onConfirm={() => void confirmToggle()}
        onCancel={() => setToggling(null)}
      >
        {toggling?.isActive
          ? `${toggling.name} garanti, sigorta, bakım, periyodik kontrol ve kalibrasyon takibinden çıkar ve uyarılarda görünmez. Kayıtları silinmez; istediğinizde yeniden aktif yapabilirsiniz.`
          : `${toggling?.name ?? ""} yeniden takibe alınır.`}
      </ConfirmDialog>
    </section>
  );
}
