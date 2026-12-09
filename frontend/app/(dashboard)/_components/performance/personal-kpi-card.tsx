"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Plus, Target } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  copyDepartmentKpis,
  createPersonalKpi,
  fetchPersonalKpis,
  savePersonalKpiResult,
  updatePersonalKpi,
  type DepartmentKpiInput,
  type PersonalKpiList,
  type Period,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

import { KpiEditor, KpiTable, emptyKpiInput, kpiInputOf, message } from "./department-kpi-tab";
import { BandChip, ScoreRing, cardClass } from "./score-ui";

type Notify = (kind: "success" | "error", title: string, description?: string) => void;

const selectClass =
  "h-9 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/**
 * Kişisel KPI'lar: kişiye özel hedefler. Ekip yöneticisi / İK tanımlar ya da
 * departman KPI'larından kopyalar; otomatik olanlar kişinin kendi kayıtlarından
 * hesaplanır. Tanımlıysa karnedeki "İş hedefleri" puanı bunlardır.
 * Kurallar: backend/src/services/personal-kpi.service.ts
 */
export function PersonalKpiCard({
  period,
  employeeId,
  mine = false,
  notify,
  onChanged,
}: {
  period: Period;
  employeeId: number;
  /** Kişi kendi KPI'larına bakıyor */
  mine?: boolean;
  notify: Notify;
  onChanged?: () => void;
}) {
  const [data, setData] = useState<PersonalKpiList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: number | null; value: DepartmentKpiInput } | null>(null);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetchPersonalKpis(period.id, employeeId)
      .then((result) => {
        setData(result);
        setError(null);
      })
      .catch((reason) => setError(message(reason, "Kişisel KPI'lar alınamadı.")));
  }, [period.id, employeeId]);

  useEffect(load, [load]);

  const changed = () => {
    load();
    onChanged?.();
  };

  if (error) return <div className={cn(cardClass, "text-sm text-red-600")}>{error}</div>;
  if (!data) return <div className={cn(cardClass, "text-sm text-muted-foreground")}>Kişisel KPI&apos;lar yükleniyor…</div>;
  if (!data.kpis.length && !data.canEdit) {
    // Çalışana boş kart gösterme: iş hedefleri zaten karnede
    return null;
  }

  const selectedTeam = teamId ?? data.departments[0]?.id ?? null;

  const copy = async () => {
    if (selectedTeam === null) return;
    setBusy(true);
    try {
      const result = await copyDepartmentKpis(employeeId, selectedTeam);
      notify(
        "success",
        `${result.copied} KPI kopyalandı.`,
        `${result.skipped ? `${result.skipped} tanesi zaten vardı. ` : ""}Hedefler departmanın hedefleri; kişiye göre düzeltin.`,
      );
      changed();
    } catch (reason) {
      notify("error", message(reason, "Kopyalanamadı."));
    } finally {
      setBusy(false);
    }
  };

  const saveDefinition = async () => {
    if (!editing) return;
    try {
      if (editing.id === null) await createPersonalKpi(employeeId, editing.value);
      else await updatePersonalKpi(editing.id, editing.value);
      setEditing(null);
      changed();
    } catch (reason) {
      notify("error", message(reason, "KPI kaydedilemedi."));
    }
  };

  return (
    <div className={cardClass}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          {data.kpis.length ? (
            <ScoreRing score={data.score} target={80} size="sm" />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Target className="h-5 w-5" />
            </span>
          )}
          <div>
            <h2 className="text-base font-semibold">{mine ? "Kişisel KPI'larım" : "Kişisel KPI'lar"}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {data.kpis.length > 0 && <BandChip score={data.score} />}
              <span>
                {data.kpis.length
                  ? `${data.measured}/${data.total} KPI ölçüldü · ${period.name}`
                  : "Tanımlı KPI yok"}
              </span>
              {data.kpis.length > 0 && data.weightTotal !== 100 && (
                <span className="font-medium text-red-600">Ağırlık toplamı %{data.weightTotal} (100 olmalı)</span>
              )}
            </div>
            <p className="mt-1 max-w-xl text-xs text-muted-foreground">
              {data.kpis.length
                ? "Karnedeki İş hedefleri puanı bu KPI'lardan hesaplanır. Otomatik olanlar kişinin kendi kayıtlarından gelir."
                : "Tanımlanmazsa İş hedefleri puanı günlük rapor, ziyaret ve teklif hedeflerinden hesaplanır."}
            </p>
          </div>
        </div>
        {data.canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {data.departments.length > 0 && (
              <>
                {data.departments.length > 1 && (
                  <select
                    className={selectClass}
                    value={selectedTeam ?? ""}
                    onChange={(event) => setTeamId(Number(event.target.value))}
                    aria-label="Departman"
                  >
                    {data.departments.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </select>
                )}
                <Button size="sm" variant="outline" disabled={busy} onClick={copy}>
                  <Copy /> Departman KPI&apos;larını kopyala
                </Button>
              </>
            )}
            <Button size="sm" variant="outline" onClick={() => setEditing({ id: null, value: emptyKpiInput })}>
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
              await updatePersonalKpi(editing.id, { isActive: false });
              setEditing(null);
              changed();
            } catch (reason) {
              notify("error", message(reason, "Pasife alınamadı."));
            }
          }}
        />
      )}

      {data.kpis.length > 0 && (
        <KpiTable
          rows={data.kpis}
          period={period}
          editable={data.canEdit}
          canDefine={data.canEdit}
          onSaveResult={async (row, patch) => {
            try {
              await savePersonalKpiResult(row.id, period.id, patch);
              changed();
            } catch (reason) {
              notify("error", message(reason, "Kaydedilemedi."));
            }
          }}
          onEdit={(row) => setEditing({ id: row.id, value: kpiInputOf(row) })}
        />
      )}
    </div>
  );
}
