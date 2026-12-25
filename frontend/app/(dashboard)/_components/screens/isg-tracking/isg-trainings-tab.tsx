"use client";

import { useMemo, useState } from "react";
import { ListChecks, Pencil, Plus, Search, Trash2 } from "lucide-react";

import {
  deleteIsgTraining,
  dueStatus,
  todayString,
  type DueStatus,
  type IsgPerson,
  type IsgTraining,
  type IsgTrainingType,
} from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { buttonClass, inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { TrainingDialog, TrainingTypesDialog } from "./isg-tracking-dialogs";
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

export type TrainingFilter = "all" | "OVERDUE" | "SOON" | "NO_CERTIFICATE";

const FILTERS: { value: TrainingFilter; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "OVERDUE", label: "Süresi geçen" },
  { value: "SOON", label: "30 gün içinde dolacak" },
  { value: "NO_CERTIFICATE", label: "Sertifikası yüklenmemiş" },
];

/** Önce süresi geçenler, sonra yaklaşanlar */
const STATUS_RANK: Record<DueStatus, number> = { OVERDUE: 0, SOON: 1, OK: 2, NONE: 3 };

export function FilterChips<T extends string>({
  value,
  options,
  counts,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  counts?: Partial<Record<T, number>>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const active = option.value === value;
        const count = counts?.[option.value];
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
              active
                ? "border-teal-600 bg-teal-600 text-white"
                : "border-border bg-background text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            {option.label}
            {count !== undefined && <span className="tabular-nums opacity-80">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function TrainingsTab({
  trainings,
  trainingTypes,
  people,
  canManage,
  filter,
  onFilterChange,
  notify,
  reload,
}: {
  trainings: IsgTraining[];
  trainingTypes: IsgTrainingType[];
  people: IsgPerson[];
  canManage: boolean;
  filter: TrainingFilter;
  onFilterChange: (filter: TrainingFilter) => void;
  notify: NotifyFn;
  reload: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [typeId, setTypeId] = useState("");
  /** null: kapalı, "new": yeni kayıt */
  const [editing, setEditing] = useState<IsgTraining | "new" | null>(null);
  const [typesOpen, setTypesOpen] = useState(false);
  const [deleting, setDeleting] = useState<IsgTraining | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const today = todayString();

  const withStatus = useMemo(
    () => trainings.map((t) => ({ training: t, status: dueStatus(t.validUntil, today) })),
    [trainings, today],
  );

  const counts = useMemo(() => {
    const result: Record<TrainingFilter, number> = { all: 0, OVERDUE: 0, SOON: 0, NO_CERTIFICATE: 0 };
    for (const { training, status } of withStatus) {
      result.all += 1;
      if (status === "OVERDUE") result.OVERDUE += 1;
      if (status === "SOON") result.SOON += 1;
      if (!training.certificate) result.NO_CERTIFICATE += 1;
    }
    return result;
  }, [withStatus]);

  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("tr");
    return withStatus
      .filter(({ training, status }) => {
        if (filter === "OVERDUE" && status !== "OVERDUE") return false;
        if (filter === "SOON" && status !== "SOON") return false;
        if (filter === "NO_CERTIFICATE" && training.certificate) return false;
        if (typeId && String(training.trainingType.id) !== typeId) return false;
        if (!query) return true;
        return [training.person.fullName, training.trainingType.name, training.provider ?? ""]
          .join(" ")
          .toLocaleLowerCase("tr")
          .includes(query);
      })
      .sort(
        (a, b) =>
          STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
          (a.training.validUntil ?? "").localeCompare(b.training.validUntil ?? "") ||
          a.training.person.fullName.localeCompare(b.training.person.fullName, "tr"),
      );
  }, [withStatus, filter, typeId, search]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleteIsgTraining(deleting.id);
      notify("success", "Eğitim kaydı kaldırıldı.");
      setDeleting(null);
      await reload();
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setDeleteBusy(false);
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
              className={`${inputClass} w-56 pl-8`}
              placeholder="Personel ya da eğitim ara"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {/* inputClass w-full içerdiği için genişlik sarmalayıcıdan verilir */}
          <div className="w-56">
            <select
              className={inputClass}
              value={typeId}
              aria-label="Eğitim türü"
              onChange={(e) => setTypeId(e.target.value)}
            >
              <option value="">Bütün eğitimler</option>
              {trainingTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          {canManage && (
            <>
              <button type="button" className={buttonClass} onClick={() => setTypesOpen(true)}>
                <ListChecks className="size-4" aria-hidden />
                Eğitim türleri
              </button>
              <button type="button" className={primaryButtonClass} onClick={() => setEditing("new")}>
                <Plus className="size-4" aria-hidden />
                Eğitim ekle
              </button>
            </>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-border bg-secondary/40">
            <tr>
              <th className={thClass}>Personel</th>
              <th className={thClass}>Eğitim</th>
              <th className={thClass}>Eğitim tarihi</th>
              <th className={thClass}>Geçerlilik bitişi</th>
              <th className={thClass}>Eğitimi veren</th>
              <th className={thClass}>Sertifika</th>
              {canManage && <th className={thClass}><span className="sr-only">İşlemler</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <EmptyRow colSpan={colSpan}>
                {trainings.length === 0
                  ? canManage
                    ? "Henüz eğitim kaydı yok. \"Eğitim ekle\" ile başlayın."
                    : "Henüz eğitim kaydı yok."
                  : "Bu filtreye uyan kayıt yok."}
              </EmptyRow>
            ) : (
              rows.map(({ training, status }) => (
                <tr key={training.id} className={DUE_ROW_CLASS[status]}>
                  <td className={tdClass}>
                    <span className="font-medium">{training.person.fullName}</span>
                    {!training.person.isActive && (
                      <span className="ml-1.5 text-xs text-muted-foreground">(pasif)</span>
                    )}
                  </td>
                  <td className={tdClass}>
                    {training.trainingType.name}
                    {training.note && (
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground" title={training.note}>
                        {training.note}
                      </p>
                    )}
                  </td>
                  <td className={cn(tdClass, "tabular-nums")}>{dateLabel(training.trainingDate)}</td>
                  <td className={tdClass}>
                    <DueDate value={training.validUntil} status={status} emptyText="Süresiz" />
                  </td>
                  <td className={cn(tdClass, "text-muted-foreground")}>{training.provider ?? "—"}</td>
                  <td className={tdClass}>
                    <FileCell
                      kind="trainings"
                      id={training.id}
                      file={training.certificate}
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
                        onClick={() => setEditing(training)}
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        className={iconButtonClass}
                        aria-label="Kaldır"
                        title="Kaldır"
                        onClick={() => setDeleting(training)}
                      >
                        <Trash2 className="size-4" />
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
        <TrainingDialog
          training={editing === "new" ? null : editing}
          people={people}
          trainingTypes={trainingTypes}
          onClose={() => setEditing(null)}
          onSaved={(message, uploadFailed) => {
            setEditing(null);
            notify(uploadFailed ? "error" : "success", message);
            void reload();
          }}
        />
      )}

      {typesOpen && (
        <TrainingTypesDialog trainingTypes={trainingTypes} onClose={() => setTypesOpen(false)} onChanged={reload} />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Eğitim kaydı kaldırılsın mı?"
        confirmLabel="Kaldır"
        busyLabel="Kaldırılıyor…"
        isBusy={deleteBusy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      >
        {deleting && (
          <>
            {deleting.person.fullName} – {deleting.trainingType.name} ({dateLabel(deleting.trainingDate)}) listeden
            kalkar. Kayıt ve sertifikası silinmez, sistemde saklanır.
          </>
        )}
      </ConfirmDialog>
    </section>
  );
}
