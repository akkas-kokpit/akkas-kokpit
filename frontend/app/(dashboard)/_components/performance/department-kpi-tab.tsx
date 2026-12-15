"use client";

import { useCallback, useEffect, useState } from "react";
import { LayoutTemplate, Pencil, Plus, Zap } from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  KPI_SOURCE_LABELS,
  applyKpiTemplate,
  createDepartmentKpi,
  fetchDepartmentKpis,
  formatScore,
  saveDepartmentKpiResult,
  updateDepartmentKpi,
  type DepartmentKpiInput,
  type DepartmentKpiRow,
  type DepartmentKpiTeam,
  type KpiSource,
  type KpiTemplate,
  type Period,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

import { BandChip, ScoreBar, ScoreRing, cardClass } from "./score-ui";

type Notify = (kind: "success" | "error", title: string, description?: string) => void;

const inputClass =
  "h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60";

export const message = (reason: unknown, fallback: string) =>
  reason instanceof ApiError
    ? [reason.message, ...reason.fieldErrors.map((item) => item.message)].join(" ")
    : fallback;

const fmt = (value: number | null) =>
  value === null ? "—" : value.toLocaleString("tr-TR", { maximumFractionDigits: 2 });

/**
 * Departman KPI'ları (KPI önerisi, 2. katman).
 * mode="manage": Performans Yönetimi; ekip yöneticisi gerçekleşen girer,
 *   İK (kpi:manage) KPI tanımlar ve şablon uygular.
 * mode="view": Performansım; çalışan kendi departmanının KPI'larını görür.
 * Kurallar: backend/src/services/department-kpi.service.ts
 */
export function DepartmentKpiTab({
  period,
  mode,
  notify,
}: {
  period: Period;
  mode: "manage" | "view";
  notify: Notify;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchDepartmentKpis>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<number | null>(null);

  const load = useCallback(() => {
    fetchDepartmentKpis(period.id)
      .then((result) => {
        setData(result);
        setError(null);
        setTeamId((current) =>
          current && result.teams.some((team) => team.teamId === current)
            ? current
            : (result.teams[0]?.teamId ?? null),
        );
      })
      .catch((reason) => setError(message(reason, "Departman KPI'ları alınamadı.")));
  }, [period.id]);

  useEffect(load, [load]);

  if (!data) {
    return mode === "manage" ? (
      <div className={cn(cardClass, "text-sm text-muted-foreground")}>{error ?? "Yükleniyor…"}</div>
    ) : null;
  }

  const teams = mode === "view" ? data.teams.filter((team) => team.isMine) : data.teams;
  if (!teams.length) {
    return mode === "manage" ? (
      <div className={cn(cardClass, "text-sm text-muted-foreground")}>Görebileceğiniz departman yok.</div>
    ) : null;
  }
  const team = teams.find((item) => item.teamId === teamId) ?? teams[0];

  return (
    <div className="space-y-3">
      {teams.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {teams.map((item) => (
            <button
              key={item.teamId}
              type="button"
              onClick={() => setTeamId(item.teamId)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                item.teamId === team.teamId
                  ? "border-teal-600 bg-teal-600 text-white"
                  : "bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {item.name}
              {item.score !== null && <span className="ml-1.5 opacity-80">{formatScore(item.score, 0)}</span>}
            </button>
          ))}
        </div>
      )}
      <TeamKpis
        key={team.teamId}
        team={team}
        period={period}
        mode={mode}
        canDefine={mode === "manage" && data.canDefine}
        templates={data.templates}
        onChanged={load}
        notify={notify}
      />
    </div>
  );
}

function TeamKpis({
  team,
  period,
  mode,
  canDefine,
  templates,
  onChanged,
  notify,
}: {
  team: DepartmentKpiTeam;
  period: Period;
  mode: "manage" | "view";
  canDefine: boolean;
  templates: KpiTemplate[];
  onChanged: () => void;
  notify: Notify;
}) {
  const [templateKey, setTemplateKey] = useState(templates[0]?.key ?? "");
  const [confirmTemplate, setConfirmTemplate] = useState(false);
  const [editing, setEditing] = useState<{ id: number | null; value: DepartmentKpiInput } | null>(null);
  const editable = mode === "manage" && team.canEdit;

  const applyTemplate = async () => {
    try {
      await applyKpiTemplate(team.teamId, templateKey);
      notify("success", `${team.name}: şablon uygulandı.`, "Hedefleri departmanın gerçek değerlerine göre güncelleyin.");
      onChanged();
    } catch (reason) {
      notify("error", message(reason, "Şablon uygulanamadı."));
    } finally {
      setConfirmTemplate(false);
    }
  };

  const saveResult = async (row: DepartmentKpiRow, patch: { actual?: number | null; target?: number | null }) => {
    try {
      await saveDepartmentKpiResult(row.id, period.id, patch);
      onChanged();
    } catch (reason) {
      notify("error", message(reason, "Kaydedilemedi."));
    }
  };

  const saveDefinition = async () => {
    if (!editing) return;
    try {
      if (editing.id === null) await createDepartmentKpi(team.teamId, editing.value);
      else await updateDepartmentKpi(editing.id, editing.value);
      setEditing(null);
      onChanged();
    } catch (reason) {
      notify("error", message(reason, "KPI kaydedilemedi."));
    }
  };

  return (
    <div className={cardClass}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <ScoreRing score={team.score} target={80} size="sm" />
          <div>
            <h2 className="text-base font-semibold">
              {mode === "view" ? "Departmanımın KPI'ları" : "Departman KPI'ları"} · {team.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <BandChip score={team.score} />
              <span>
                {team.measured}/{team.kpis.length} KPI ölçüldü · {period.name}
              </span>
              {team.kpis.length > 0 && team.weightTotal !== 100 && (
                <span className="font-medium text-red-600">Ağırlık toplamı %{team.weightTotal} (100 olmalı)</span>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {editable
                ? "Otomatik olanlar sistem kayıtlarından gelir; diğerlerinin gerçekleşenini ay içinde girin."
                : "Hedefleri ve gerçekleşenleri departman yöneticisi girer."}
            </p>
          </div>
        </div>
        {canDefine && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              className={cn(inputClass, "h-9")}
              value={templateKey}
              onChange={(event) => setTemplateKey(event.target.value)}
              aria-label="Şablon"
            >
              {templates.map((template) => (
                <option key={template.key} value={template.key}>
                  {template.name}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" onClick={() => setConfirmTemplate(true)}>
              <LayoutTemplate /> Şablonu uygula
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setEditing({ id: null, value: emptyKpiInput })
              }
            >
              <Plus /> KPI ekle
            </Button>
          </div>
        )}
      </div>

      {editing && (
        <KpiEditor
          value={editing.value}
          isNew={editing.id === null}
          onChange={(value) => setEditing({ ...editing, value })}
          onCancel={() => setEditing(null)}
          onSave={saveDefinition}
          onDeactivate={async () => {
            if (editing.id === null) return;
            try {
              await updateDepartmentKpi(editing.id, { isActive: false });
              setEditing(null);
              onChanged();
            } catch (reason) {
              notify("error", message(reason, "Pasife alınamadı."));
            }
          }}
        />
      )}

      {team.kpis.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          Bu departmana KPI tanımlanmadı.
          {canDefine ? " Yukarıdan uygun şablonu seçip uygulayın." : ""}
        </p>
      ) : (
        <KpiTable
          rows={team.kpis}
          period={period}
          editable={editable}
          canDefine={canDefine}
          onSaveResult={saveResult}
          onEdit={(row) => setEditing({ id: row.id, value: kpiInputOf(row) })}
        />
      )}

      <ConfirmDialog
        open={confirmTemplate}
        tone="default"
        title={`${team.name} için şablon uygulansın mı?`}
        confirmLabel="Uygula"
        onConfirm={() => void applyTemplate()}
        onCancel={() => setConfirmTemplate(false)}
      >
        {templates.find((item) => item.key === templateKey)?.name} şablonundaki KPI&apos;lar bu departmana eklenir.
        Varsa mevcut KPI&apos;lar pasife alınır; geçmiş dönem sonuçları silinmez.
      </ConfirmDialog>
    </div>
  );
}

/** Hedef, gerçekleşen ve gerçekleşme tablosu (departman ve kişisel KPI'lar) */
export function KpiTable({
  rows,
  period,
  editable,
  canDefine,
  onSaveResult,
  onEdit,
}: {
  rows: DepartmentKpiRow[];
  period: Period;
  /** Hedef ve elle girilen gerçekleşen değiştirilebilir */
  editable: boolean;
  /** KPI tanımı düzenlenebilir */
  canDefine: boolean;
  onSaveResult: (row: DepartmentKpiRow, patch: { actual?: number | null; target?: number | null }) => void;
  onEdit: (row: DepartmentKpiRow) => void;
}) {
  const saveResult = onSaveResult;
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-5 py-2 font-medium">KPI</th>
            <th className="px-3 py-2 text-right font-medium">Ağırlık</th>
            <th className="px-3 py-2 text-right font-medium">Hedef</th>
            <th className="px-3 py-2 text-right font-medium">Gerçekleşen</th>
            <th className="w-48 px-3 py-2 font-medium">Gerçekleşme</th>
            {canDefine && <th className="px-5 py-2" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b last:border-0 align-top">
              <td className="px-5 py-2.5">
                <p className="font-medium">{row.name}</p>
                <p className="text-xs text-muted-foreground">
                  {row.description}
                  {row.direction === "LOWER_IS_BETTER" && " · düşük olan iyi"}
                </p>
                {row.auto && (
                  <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                    <Zap className="h-3 w-3" /> {KPI_SOURCE_LABELS[row.source]}
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">%{row.weight}</td>
              <td className="px-3 py-2.5 text-right">
                {editable ? (
                  <NumberCell
                    key={`t-${row.id}-${row.target}`}
                    value={row.target}
                    unit={row.unit}
                    label={`${row.name} hedefi`}
                    onCommit={(value) => value !== null && value > 0 && saveResult(row, { target: value })}
                  />
                ) : (
                  <span className="tabular-nums">
                    {fmt(row.target)} <span className="text-xs text-muted-foreground">{row.unit}</span>
                  </span>
                )}
                <TargetHint row={row} period={period} />
              </td>
              <td className="px-3 py-2.5 text-right">
                {editable && !row.auto ? (
                  <NumberCell
                    key={`a-${row.id}-${row.actual}`}
                    value={row.actual}
                    unit={row.unit}
                    label={`${row.name} gerçekleşen`}
                    onCommit={(value) => saveResult(row, { actual: value })}
                  />
                ) : (
                  <span className="tabular-nums">
                    {fmt(row.actual)} <span className="text-xs text-muted-foreground">{row.unit}</span>
                  </span>
                )}
                {row.enteredBy && !row.auto && (
                  <p className="mt-0.5 text-[10px] text-muted-foreground">{row.enteredBy}</p>
                )}
              </td>
              <td className="px-3 py-2.5">
                <div className="flex items-center gap-2 pt-1.5">
                  <ScoreBar score={row.achievement} className="h-1.5 flex-1" />
                  <span className="w-10 text-right font-semibold tabular-nums">
                    {row.achievement === null ? "—" : `%${formatScore(row.achievement, 0)}`}
                  </span>
                </div>
              </td>
              {canDefine && (
                <td className="px-5 py-2.5 text-right">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="KPI'yı düzenle"
                    onClick={() => onEdit(row)}
                  >
                    <Pencil />
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const kpiInputOf = (row: DepartmentKpiRow): DepartmentKpiInput => ({
  name: row.name,
  description: row.description,
  unit: row.unit,
  direction: row.direction,
  source: row.source,
  target: row.monthlyTarget,
  weight: row.weight,
  scaleTarget: row.scaleTarget,
});

export const emptyKpiInput: DepartmentKpiInput = {
  name: "",
  description: null,
  unit: "adet",
  direction: "HIGHER_IS_BETTER",
  source: "MANUAL",
  target: 1,
  weight: 10,
  scaleTarget: true,
};

/** Odak kaybında kaydeden sayı kutusu */
function NumberCell({
  value,
  unit,
  label,
  onCommit,
}: {
  value: number | null;
  unit: string;
  label: string;
  onCommit: (value: number | null) => void;
}) {
  // Değer dışarıdan değişince kutu yeniden kurulur (key: id + değer)
  const [text, setText] = useState(value === null ? "" : String(value));
  return (
    <span className="inline-flex items-center justify-end gap-1">
      <input
        className={cn(inputClass, "w-24 text-right tabular-nums")}
        inputMode="decimal"
        value={text}
        placeholder="—"
        aria-label={label}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        }}
        onBlur={() => {
          const parsed = text.trim() === "" ? null : Number(text.replace(",", "."));
          if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
            setText(value === null ? "" : String(value));
            return;
          }
          if (parsed !== value) onCommit(parsed);
        }}
      />
      <span className="w-12 text-left text-xs text-muted-foreground">{unit}</span>
    </span>
  );
}

/** Hedefin nereden geldiği: bu döneme özel mi, aylık hedeften mi oranlandı */
function TargetHint({ row, period }: { row: DepartmentKpiRow; period: Period }) {
  if (row.target !== row.defaultTarget) {
    return <p className="mt-0.5 text-[11px] text-muted-foreground">Bu döneme özel hedef</p>;
  }
  if (row.scaleTarget && period.monthFactor !== 1) {
    return (
      <p className="mt-0.5 text-[11px] text-muted-foreground">
        Aylık {fmt(row.monthlyTarget)} × {fmt(period.monthFactor)}
      </p>
    );
  }
  return null;
}

export function KpiEditor({
  value,
  isNew,
  onChange,
  onCancel,
  onSave,
  onDeactivate,
}: {
  value: DepartmentKpiInput;
  isNew: boolean;
  onChange: (value: DepartmentKpiInput) => void;
  onCancel: () => void;
  onSave: () => void;
  onDeactivate: () => void;
}) {
  return (
    <div className="mb-4 grid gap-2 rounded-lg border bg-muted/30 p-3 md:grid-cols-6">
      <input
        className={cn(inputClass, "md:col-span-2")}
        placeholder="KPI adı"
        value={value.name}
        onChange={(event) => onChange({ ...value, name: event.target.value })}
      />
      <input
        className={cn(inputClass, "md:col-span-4")}
        placeholder="Ölçüm yöntemi (ör. Satışa dönüşen teklif / toplam teklif)"
        value={value.description ?? ""}
        onChange={(event) => onChange({ ...value, description: event.target.value })}
      />
      <select
        className={cn(inputClass, "md:col-span-2")}
        value={value.source}
        onChange={(event) => onChange({ ...value, source: event.target.value as KpiSource })}
        aria-label="Kaynak"
      >
        {(Object.keys(KPI_SOURCE_LABELS) as KpiSource[]).map((key) => (
          <option key={key} value={key}>
            {KPI_SOURCE_LABELS[key]}
          </option>
        ))}
      </select>
      <select
        className={inputClass}
        value={value.direction}
        onChange={(event) => onChange({ ...value, direction: event.target.value as DepartmentKpiInput["direction"] })}
        aria-label="Yön"
      >
        <option value="HIGHER_IS_BETTER">Yüksek iyi</option>
        <option value="LOWER_IS_BETTER">Düşük iyi</option>
      </select>
      <label className="flex items-center gap-1 text-xs">
        Aylık hedef
        <input
          type="number"
          min={0}
          className={cn(inputClass, "w-full")}
          value={value.target}
          onChange={(event) => onChange({ ...value, target: Number(event.target.value) })}
        />
      </label>
      <input
        className={inputClass}
        placeholder="Birim (adet, %, TL…)"
        value={value.unit}
        onChange={(event) => onChange({ ...value, unit: event.target.value })}
      />
      <label className="flex items-center gap-1 text-xs">
        Ağırlık %
        <input
          type="number"
          min={0}
          max={100}
          className={cn(inputClass, "w-full")}
          value={value.weight}
          onChange={(event) => onChange({ ...value, weight: Number(event.target.value) })}
        />
      </label>
      <label className="flex items-start gap-2 text-xs md:col-span-6">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-teal-600"
          checked={value.scaleTarget ?? true}
          onChange={(event) => onChange({ ...value, scaleTarget: event.target.checked })}
        />
        <span>
          Hedefi dönemin uzunluğuna göre oranla
          <span className="block text-muted-foreground">
            Adet ve tutar gibi biriken hedeflerde işaretli bırakın (3 aylık dönemde 3 katı, haftalıkta yaklaşık
            dörtte biri). Oran (%), puan ve ortalama süre hedeflerinde işareti kaldırın.
          </span>
        </span>
      </label>
      <div className="flex justify-end gap-2 md:col-span-6">
        {!isNew && (
          <Button
            size="sm"
            variant="ghost"
            className="mr-auto text-red-600"
            onClick={onDeactivate}
          >
            Pasife al
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Vazgeç
        </Button>
        <Button size="sm" disabled={!value.name.trim() || !value.unit.trim() || value.target <= 0} onClick={onSave}>
          Kaydet
        </Button>
      </div>
    </div>
  );
}
