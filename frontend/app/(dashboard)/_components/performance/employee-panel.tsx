"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardCheck, Clock, EyeOff, Search, Trash2, UserPlus, X } from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  REVIEW_TYPE_SHORT,
  deleteReview,
  fetchEmployeeDetail,
  fetchPerformancePeople,
  formatScore,
  requestPeerReviews,
  type EmployeeDetail,
  type Person,
  type ReviewTask,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

import { ActivityCharts } from "./activity-charts";
import { GoalsCard } from "./goals-card";
import { PersonalKpiCard } from "./personal-kpi-card";
import { downloadPersonExcel } from "./performance-excel";
import {
  BandChip,
  ComponentRow,
  DownloadButton,
  PointBar,
  ScoreRing,
  TrendChart,
  WorkBreakdown,
} from "./score-ui";

/**
 * Kişi karnesi: bileşen puanları, yetkinlik karşılaştırması, yorumlar,
 * gelişim ve (yönetici / İK için) departmanlar arası değerlendirme istekleri.
 */
export function EmployeePanel({
  periodId,
  employeeId,
  evaluateTask,
  onEvaluate,
  onClose,
  onChanged,
  notify,
}: {
  periodId: number;
  employeeId: number;
  /** Yöneticinin bu kişi için doldurması gereken form */
  evaluateTask?: ReviewTask;
  onEvaluate?: (reviewId: number) => void;
  onClose: () => void;
  onChanged: () => void;
  notify: (kind: "success" | "error", title: string) => void;
}) {
  const [detail, setDetail] = useState<EmployeeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);

  const load = useCallback(() => {
    fetchEmployeeDetail(periodId, employeeId)
      .then(setDetail)
      .catch((reason) =>
        setError(reason instanceof ApiError ? reason.message : "Karne açılamadı."),
      );
  }, [periodId, employeeId]);

  useEffect(load, [load]);

  const remove = async (reviewId: number) => {
    try {
      await deleteReview(reviewId);
      notify("success", "İstek geri çekildi.");
      load();
      onChanged();
    } catch (reason) {
      notify("error", reason instanceof ApiError ? reason.message : "Geri çekilemedi.");
    } finally {
      setRemoving(null);
    }
  };

  const s = detail?.settings;
  const card = detail?.scorecard;

  return (
    <SidePanel label="Personel karnesi" onClose={onClose} size="lg">
      {picking && detail ? (
        <PeerPicker
          detail={detail}
          onCancel={() => setPicking(false)}
          onDone={(count) => {
            setPicking(false);
            notify("success", `${count} kişiden değerlendirme istendi.`);
            load();
            onChanged();
          }}
        />
      ) : (
      <div className="flex h-full flex-col">
        <div className="border-b p-5 pr-14">
          {detail ? (
            <>
              <p className="text-xs font-medium text-teal-700 dark:text-teal-300">
                Performans karnesi · {detail.period.name}
              </p>
              <h2 className="mt-1 text-lg font-semibold">{detail.person.name}</h2>
              <p className="text-xs text-muted-foreground">
                {[detail.person.jobTitle, detail.person.department ?? "Departmansız"]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
              {evaluateTask && onEvaluate && (
                <Button
                  size="sm"
                  variant={evaluateTask.status === "PENDING" ? "default" : "outline"}
                  onClick={() => onEvaluate(evaluateTask.id)}
                >
                  <ClipboardCheck />
                  {evaluateTask.status === "PENDING" ? "Bu dönemi değerlendir" : "Değerlendirmemi gör"}
                </Button>
              )}
                <DownloadButton
                  label="Karneyi indir (Excel)"
                  run={() => downloadPersonExcel(detail)}
                  onError={(message) => notify("error", message)}
                />
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{error ?? "Karne yükleniyor…"}</p>
          )}
        </div>

        {detail && s && card && (
          <div className="space-y-5 p-5">
            {/* Genel puan ve bileşenler */}
            <section className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex flex-col items-center gap-2">
                <ScoreRing score={card.overall} target={s.targetScore} size="sm" />
                <BandChip score={card.overall} />
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <ComponentRow
                  label="İş hedefleri"
                  hint={
                    card.kpiScore === null
                      ? "veri yok"
                      : card.personalKpi
                        ? `kişisel KPI · ${card.personalKpi.measured}/${card.personalKpi.total} ölçüldü`
                        : card.work
                        ? "rapor · ziyaret · teklif"
                        : card.kpiFinalized
                          ? "kesin"
                          : "taslak"
                  }
                  weight={s.kpiWeight}
                  score={card.kpiScore}
                  target={s.targetScore}
                />
                <ComponentRow
                  label={detail.competencies.some((item) => item.leader) ? "Yönetici KPI'ları" : "Ortak KPI'lar"}
                  hint={
                    card.managerSource === "MANAGER"
                      ? `yönetici formu ${card.progress.manager.submitted}/${card.progress.manager.total}`
                      : card.managerSource === "SYSTEM"
                        ? "sistem puanı · yönetici formu bekleniyor"
                        : "veri yok"
                  }
                  weight={s.managerWeight}
                  score={card.managerScore}
                  target={s.targetScore}
                />
                <ComponentRow
                  label="Departmanlar arası"
                  hint={
                    detail.peerVisible
                      ? `${card.peerCount} kişi`
                      : `en az ${s.peerMinCount} değerlendirme gerekir (${card.peerCount})`
                  }
                  weight={s.peerWeight}
                  score={card.peerScore}
                  target={s.targetScore}
                />
                <ComponentRow
                  label="Öz değerlendirme"
                  weight={s.selfWeight}
                  score={card.selfScore}
                  target={s.targetScore}
                />
                <ComponentRow
                  label="Dakiklik"
                  hint={
                    card.punctualityScore === null
                      ? "ÇSYS kaydı yok"
                      : card.lateDays
                        ? `${card.lateDays} gün geç · ${card.lateMinutes} dk`
                        : "geç kalma yok"
                  }
                  weight={s.punctualityWeight}
                  score={card.punctualityScore}
                  target={s.targetScore}
                />
              </div>
            </section>

            {/* Kişisel gelişim hedefi */}
            <GoalsCard period={detail.period} userId={detail.person.id} bare notify={notify} />

            {/* Kişisel KPI'lar */}
            <PersonalKpiCard period={detail.period} employeeId={detail.person.id} notify={notify} />

            {/* İş hedefleri ayrıntısı */}
            {card.work && (
              <section className="rounded-xl border p-4">
                <h3 className="mb-3 text-sm font-semibold">İş hedefleri</h3>
                <WorkBreakdown work={card.work} live={detail.period.status === "OPEN"} />
              </section>
            )}

            {/* Geç kalınan günler */}
            {detail.punctuality && detail.punctuality.lateDays > 0 && (
              <LateDaysList punctuality={detail.punctuality} penalty={s.latePenaltyPerDay} />
            )}

            {/* Haftalık / aylık iş hareketleri */}
            <ActivityCharts userId={detail.person.id} compact />

            {/* Yetkinlik karşılaştırması */}
            {detail.competencies.length > 0 && (
              <section className="rounded-xl border p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">
                    {detail.competencies.some((item) => item.leader) ? "Yönetici KPI'ları" : "Kriterler"} (0-100)
                  </h3>
                  <div className="flex gap-3 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-amber-500" /> Sistem
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-teal-600" /> Yönetici
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-sky-500" /> Departmanlar arası
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-slate-400" /> Öz
                    </span>
                  </div>
                </div>
                <div className="space-y-3">
                  {detail.competencies.map((item) => (
                    <div key={item.competencyId} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-3">
                      <div className="text-sm">
                        {item.name}
                        {item.weight > 0 && (
                          <span className="ml-1.5 text-xs text-muted-foreground">%{item.weight}</span>
                        )}
                        <p className="text-[11px] text-muted-foreground">
                          {item.system ? item.system.label : "Yönetici puanlar"}
                        </p>
                      </div>
                      <div className="space-y-1">
                        {item.system?.value != null && <PointBar value={item.system.value} tone="system" />}
                        {item.manager !== null && <PointBar value={item.manager} tone="manager" />}
                        {item.peer !== null && <PointBar value={item.peer} tone="peer" />}
                        {item.self !== null && <PointBar value={item.self} tone="self" />}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Yorumlar */}
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Geri bildirimler</h3>
              {detail.feedback.length === 0 && (
                <p className="text-sm text-muted-foreground">Henüz yazılı geri bildirim yok.</p>
              )}
              {detail.feedback.map((item, index) => (
                <div key={index} className="rounded-xl border p-4 text-sm">
                  <p className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    {item.type === "PEER" && <EyeOff className="h-3.5 w-3.5" />}
                    <span className="font-medium text-foreground">{REVIEW_TYPE_SHORT[item.type]}</span>
                    · {item.author}
                  </p>
                  {item.strengths && (
                    <p>
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">Güçlü yönler: </span>
                      {item.strengths}
                    </p>
                  )}
                  {item.improvements && (
                    <p className="mt-1">
                      <span className="font-medium text-amber-700 dark:text-amber-400">Gelişim alanları: </span>
                      {item.improvements}
                    </p>
                  )}
                  {item.comment && <p className="mt-1 text-muted-foreground">{item.comment}</p>}
                  {item.answerComments.length > 0 && (
                    <ul className="mt-2 space-y-1 border-t pt-2 text-xs">
                      {item.answerComments.map((answer) => (
                        <li key={answer.competency}>
                          <span className="font-medium">
                            {answer.competency} ({answer.score}):
                          </span>{" "}
                          {answer.comment}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </section>

            {/* KPI kalemleri */}
            {detail.kpi && detail.kpi.items.length > 0 && (
              <section className="rounded-xl border p-4">
                <h3 className="mb-2 text-sm font-semibold">KPI kalemleri</h3>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="py-1 font-medium">Kriter</th>
                      <th className="py-1 text-right font-medium">Hedef</th>
                      <th className="py-1 text-right font-medium">Gerçekleşen</th>
                      <th className="py-1 text-right font-medium">Puan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.kpi.items.map((item) => (
                      <tr key={item.code} className={cn("border-t", !item.isApplicable && "text-muted-foreground")}>
                        <td className="py-1.5">{item.name}</td>
                        <td className="py-1.5 text-right tabular-nums">{item.target}</td>
                        <td className="py-1.5 text-right tabular-nums">{item.actual ?? "—"}</td>
                        <td className="py-1.5 text-right font-medium tabular-nums">{formatScore(item.score, 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            {/* Gelişim */}
            <section className="rounded-xl border p-4">
              <h3 className="mb-2 text-sm font-semibold">Son dönemler</h3>
              <TrendChart points={detail.trend} target={s.targetScore} />
            </section>

            {/* Kimden istendi */}
            {detail.requests.length > 0 || detail.canManageRequests ? (
              <section className="rounded-xl border p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Değerlendirenler</h3>
                  {detail.canManageRequests && (
                    <Button size="sm" variant="outline" onClick={() => setPicking(true)}>
                      <UserPlus /> Başka departmandan iste
                    </Button>
                  )}
                </div>
                <ul className="divide-y text-sm">
                  {detail.requests.map((request) => (
                    <li key={request.id} className="flex items-center gap-3 py-2">
                      {request.status === "SUBMITTED" ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <Clock className="h-4 w-4 shrink-0 text-amber-500" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{request.reviewer.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {REVIEW_TYPE_SHORT[request.type]}
                          {request.reviewer.department ? ` · ${request.reviewer.department}` : ""}
                        </p>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {request.status === "SUBMITTED" ? "Gönderdi" : "Bekliyor"}
                      </span>
                      {detail.canManageRequests &&
                        request.status === "PENDING" &&
                        request.type === "PEER" && (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label="İsteği geri çek"
                            onClick={() => setRemoving(request.id)}
                          >
                            <Trash2 />
                          </Button>
                        )}
                    </li>
                  ))}
                </ul>
                {detail.requests.some((request) => request.type === "PEER") && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Departmanlar arası değerlendirmelerde kimin ne puan verdiği gösterilmez.
                  </p>
                )}
              </section>
            ) : null}
          </div>
        )}
      </div>
      )}

      <ConfirmDialog
        open={removing !== null}
        title="İstek geri çekilsin mi?"
        confirmLabel="Geri çek"
        onConfirm={() => removing !== null && void remove(removing)}
        onCancel={() => setRemoving(null)}
      >
        Kişinin listesindeki form silinir. Doldurmaya başladıysa taslağı da silinir.
      </ConfirmDialog>
    </SidePanel>
  );
}

/** Başka departmanlardan değerlendirici seçimi */
function PeerPicker({
  detail,
  onCancel,
  onDone,
}: {
  detail: EmployeeDetail;
  onCancel: () => void;
  onDone: (count: number) => void;
}) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchPerformancePeople()
      .then(setPeople)
      .catch(() => setError("Kişi listesi alınamadı."));
  }, []);

  const already = useMemo(
    () => new Set(detail.requests.filter((r) => r.type === "PEER").map((r) => r.reviewer.id)),
    [detail],
  );

  // Aynı departmandakiler ve zaten istenenler listelenmez (son kontrol backend'de)
  const candidates = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return (people ?? []).filter(
      (person) =>
        person.id !== detail.person.id &&
        !already.has(person.id) &&
        (!detail.person.department || person.department !== detail.person.department) &&
        (!q ||
          person.name.toLocaleLowerCase("tr").includes(q) ||
          (person.department ?? "").toLocaleLowerCase("tr").includes(q)),
    );
  }, [people, query, detail, already]);

  const toggle = (id: number) =>
    setSelected((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await requestPeerReviews(detail.period.id, detail.person.id, selected);
      onDone(result.created);
    } catch (reason) {
      if (reason instanceof ApiError) {
        const details = reason.fieldErrors.map((item) => item.message).join(", ");
        setError(details ? `${reason.message} ${details}` : reason.message);
      } else {
        setError("İstek gönderilemedi.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-dvh flex-col">
      <div className="flex items-center justify-between border-b p-4 pr-14">
        <div>
          <h3 className="font-semibold">Başka departmandan değerlendirme iste</h3>
          <p className="text-xs text-muted-foreground">
            {detail.person.name} ile birlikte çalışan, farklı departmanlardaki kişileri seçin.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={onCancel}>
          <X /> Vazgeç
        </Button>
      </div>
      <div className="border-b p-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            className="h-9 w-full rounded-lg border bg-background pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            placeholder="İsim ya da departman ara"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
      <ul className="flex-1 divide-y overflow-y-auto">
        {people === null && <li className="p-4 text-sm text-muted-foreground">Yükleniyor…</li>}
        {people !== null && candidates.length === 0 && (
          <li className="p-4 text-sm text-muted-foreground">Uygun kişi bulunamadı.</li>
        )}
        {candidates.map((person) => (
          <li key={person.id}>
            <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-muted/50">
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-600"
                checked={selected.includes(person.id)}
                onChange={() => toggle(person.id)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{person.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {person.department ?? "Departmansız"}
                  {person.jobTitle ? ` · ${person.jobTitle}` : ""}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="border-t p-4">
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{selected.length} kişi seçildi</span>
          <Button disabled={!selected.length || saving} onClick={submit}>
            {saving ? "Gönderiliyor…" : "Değerlendirme iste"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Dönemde geç kalınan günler (ÇSYS ilk girişi, 5 dk tolerans) */
export function LateDaysList({
  punctuality,
  penalty,
}: {
  punctuality: NonNullable<EmployeeDetail["punctuality"]>;
  penalty: number;
}) {
  return (
    <section className="rounded-xl border p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Geç kalınan günler</h3>
        <p className="text-xs text-muted-foreground">
          {punctuality.lateDays}/{punctuality.checkedDays} gün · toplam {punctuality.lateMinutes} dk · gün başına −{penalty} puan
        </p>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1 font-medium">Tarih</th>
            <th className="py-1 font-medium">Mesai başı</th>
            <th className="py-1 font-medium">İlk giriş</th>
            <th className="py-1 text-right font-medium">Gecikme</th>
          </tr>
        </thead>
        <tbody>
          {punctuality.days.map((day) => (
            <tr key={day.date} className="border-t">
              <td className="py-1.5">
                {new Date(`${day.date}T12:00:00Z`).toLocaleDateString("tr-TR", {
                  day: "numeric",
                  month: "long",
                  weekday: "short",
                })}
              </td>
              <td className="py-1.5 tabular-nums text-muted-foreground">{day.shiftStart}</td>
              <td className="py-1.5 tabular-nums">{day.clockIn}</td>
              <td
                className={cn(
                  "py-1.5 text-right font-medium tabular-nums",
                  day.minutes >= 30 ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400",
                )}
              >
                {day.minutes} dk
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
