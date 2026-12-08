"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, ChevronRight, Clock, EyeOff, Star } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  fetchDepartmentResults,
  fetchDepartmentsToRate,
  formatScore,
  startDepartmentRating,
  type DepartmentResult,
  type DepartmentToRate,
  type Period,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

import { BandChip, FivePointBar, ScoreBar, cardClass } from "./score-ui";

type Notify = (kind: "success" | "error", title: string) => void;

/** Çalışan: kendi departmanı dışındaki departmanları puanlar */
export function RateDepartmentsTab({
  period,
  reloadKey,
  onOpen,
  notify,
}: {
  period: Period;
  reloadKey: number;
  onOpen: (ratingId: number) => void;
  notify: Notify;
}) {
  const [list, setList] = useState<DepartmentToRate[] | null>(null);
  const [own, setOwn] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetchDepartmentsToRate(period.id)
      .then((result) => {
        if (!active) return;
        setList(result.departments);
        setOwn(result.ownDepartment);
      })
      .catch((reason) => notify("error", reason instanceof ApiError ? reason.message : "Liste alınamadı."));
    return () => {
      active = false;
    };
  }, [period.id, reloadKey, notify]);

  const open = async (item: DepartmentToRate) => {
    if (item.ratingId) {
      onOpen(item.ratingId);
      return;
    }
    setBusy(item.teamId);
    try {
      onOpen(await startDepartmentRating(period.id, item.teamId));
    } catch (reason) {
      notify("error", reason instanceof ApiError ? reason.message : "Form açılamadı.");
    } finally {
      setBusy(null);
    }
  };

  const done = list?.filter((item) => item.status === "SUBMITTED").length ?? 0;
  const isOpen = period.status === "OPEN";

  return (
    <div className="space-y-3">
      <div className={cardClass}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Departmanları puanla</h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <EyeOff className="h-3.5 w-3.5" />
              Puanlarınız isimsizdir; departmanlar yalnızca ortalamayı görür.
              {own && ` Kendi departmanınız (${own}) listede yer almaz.`}
            </p>
          </div>
          {list && list.length > 0 && (
            <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">
              {done}/{list.length} puanlandı
            </span>
          )}
        </div>

        {!isOpen && (
          <p className="mb-3 rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
            Bu dönem kapandı; yeni puan verilemez.
          </p>
        )}

        {list === null ? (
          <p className="text-sm text-muted-foreground">Yükleniyor…</p>
        ) : list.length === 0 ? (
          <p className="text-sm text-muted-foreground">Puanlanacak başka departman yok.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((item) => {
              const submitted = item.status === "SUBMITTED";
              const draft = item.status === "PENDING";
              const disabled = (!isOpen && !item.ratingId) || busy !== null;
              return (
                <li key={item.teamId}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => open(item)}
                    className="flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/40 disabled:opacity-60"
                  >
                    <div
                      className={cn(
                        "rounded-lg p-2.5",
                        submitted
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
                      )}
                    >
                      {submitted ? <CheckCircle2 className="h-5 w-5" /> : <Building2 className="h-5 w-5" />}
                    </div>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {submitted ? "Puan verildi" : draft ? "Taslak kaydedildi" : `${item.members} kişi`}
                      </span>
                    </span>
                    {!submitted && isOpen && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-300">
                        {draft ? <Clock className="h-3.5 w-3.5" /> : <Star className="h-3.5 w-3.5" />}
                        {draft ? "Devam et" : "Puanla"}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <DepartmentResults period={period} reloadKey={reloadKey} mode="mine" />
    </div>
  );
}

/**
 * Departmanların diğer departmanlardan aldığı puanlar.
 * mode="mine": çalışan kendi departmanının sonucunu görür (dönem kapanınca).
 * mode="all": yönetici kendi departman(lar)ını, tüm personeli gören herkesi.
 */
export function DepartmentResults({
  period,
  reloadKey,
  mode,
}: {
  period: Period;
  reloadKey: number;
  mode: "mine" | "all";
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchDepartmentResults>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);

  const load = useCallback(() => {
    fetchDepartmentResults(period.id)
      .then(setData)
      .catch((reason) => setError(reason instanceof ApiError ? reason.message : "Sonuçlar alınamadı."));
  }, [period.id]);

  useEffect(load, [load, reloadKey]);

  if (!data) {
    return mode === "all" ? (
      <div className={cn(cardClass, "text-sm text-muted-foreground")}>{error ?? "Yükleniyor…"}</div>
    ) : null;
  }

  const rows = mode === "mine" ? data.departments.filter((item) => item.isMine) : data.departments;

  if (mode === "mine") {
    if (!rows.length) {
      return period.status === "OPEN" ? (
        <p className="px-1 text-xs text-muted-foreground">
          Departmanınızın diğer departmanlardan aldığı puan dönem kapanınca burada görünür.
        </p>
      ) : null;
    }
  }

  return (
    <div className={cardClass}>
      <div className="mb-4">
        <h2 className="text-base font-semibold">
          {mode === "mine" ? "Departmanımın aldığı puan" : "Departmanların diğer departmanlardan aldığı puanlar"}
        </h2>
        <p className="text-xs text-muted-foreground">
          Puan, en az {data.minCount} değerlendirme gelince gösterilir. Yorumlar isimsizdir.
          {data.previousPeriod && ` Değişim ${data.previousPeriod} ile karşılaştırılır.`}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Görebileceğiniz departman sonucu yok.</p>
      ) : (
        <ul className="divide-y">
          {rows.map((item) => (
            <ResultRow
              key={item.teamId}
              item={item}
              minCount={data.minCount}
              expanded={expanded === item.teamId || (mode === "mine" && rows.length === 1)}
              onToggle={() => setExpanded(expanded === item.teamId ? null : item.teamId)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ResultRow({
  item,
  minCount,
  expanded,
  onToggle,
}: {
  item: DepartmentResult;
  minCount: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="py-3">
      <button type="button" className="w-full text-left" onClick={onToggle} disabled={!item.visible}>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium">
            {item.name}
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">· {item.count} değerlendirme</span>
          </span>
          <span className="flex items-center gap-2">
            {item.change !== null && (
              <span
                className={cn(
                  "text-xs font-medium",
                  item.change >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400",
                )}
              >
                {item.change >= 0 ? "▲" : "▼"} {formatScore(Math.abs(item.change))}
              </span>
            )}
            <BandChip score={item.score} />
            <span className="w-9 text-right font-semibold tabular-nums">{formatScore(item.score)}</span>
          </span>
        </div>
        <ScoreBar score={item.score} />
        {!item.visible && (
          <p className="mt-1 text-[11px] text-muted-foreground">
            Gizlilik için en az {minCount} değerlendirme gerekir.
          </p>
        )}
      </button>
      {expanded && item.visible && (
        <div className="mt-3 grid gap-4 rounded-lg bg-muted/30 p-3 md:grid-cols-2">
          <div className="space-y-2">
            {item.competencies.map((competency) => (
              <div key={competency.competencyId}>
                <p className="text-xs">{competency.name}</p>
                <FivePointBar value={competency.average} tone="peer" />
              </div>
            ))}
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Yorumlar</p>
            {item.comments.length === 0 ? (
              <p className="text-xs text-muted-foreground">Yorum yazılmadı.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {item.comments.map((text, index) => (
                  <li key={index} className="rounded-md border bg-background px-2.5 py-1.5">
                    {text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function RateDepartmentsButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="outline" onClick={onClick}>
      <Star /> Departmanları puanla
    </Button>
  );
}
