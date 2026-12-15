"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlarmClock,
  Building2,
  Info,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Hourglass,
  Search,
  Settings2,
  Star,
  Target,
  TrendingUp,
  UserRound,
  Users,
} from "lucide-react";

import { ActivityCharts } from "@/app/(dashboard)/_components/performance/activity-charts";
import {
  DepartmentResults,
  RateDepartmentsTab,
} from "@/app/(dashboard)/_components/performance/department-tabs";
import { DepartmentKpiTab } from "@/app/(dashboard)/_components/performance/department-kpi-tab";
import { EmployeePanel } from "@/app/(dashboard)/_components/performance/employee-panel";
import { GoalsCard } from "@/app/(dashboard)/_components/performance/goals-card";
import { PersonalKpiCard } from "@/app/(dashboard)/_components/performance/personal-kpi-card";
import {
  downloadPersonExcel,
  downloadTeamExcel,
} from "@/app/(dashboard)/_components/performance/performance-excel";
import { ManagementTab } from "@/app/(dashboard)/_components/performance/management-tab";
import { ReviewFormPanel } from "@/app/(dashboard)/_components/performance/review-form-panel";
import {
  BandChip,
  BANDS_LEGEND,
  ComponentRow,
  DownloadButton,
  Progress,
  ScoreBar,
  ScoreRing,
  TrendChart,
  WorkBreakdown,
  cardClass,
} from "@/app/(dashboard)/_components/performance/score-ui";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";
import { useSessionUser } from "@/components/auth/route-guard";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  PERIOD_STATUS_LABELS,
  REVIEW_TYPE_LABELS,
  fetchEmployeeDetail,
  fetchPerformanceDashboard,
  formatScore,
  type Dashboard,
  type EmployeeDetail,
  type ReviewTask,
  type ReviewType,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

type Section = "employee" | "manager";
type Tab = "me" | "tasks" | "rate" | "team" | "evaluate" | "kpis" | "departments" | "manage";
type OpenForm = { id: number; kind: "review" | "department" };

const STATUS_CHIP: Record<string, string> = {
  OPEN: "bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
  CLOSED: "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  LOCKED: "bg-muted text-muted-foreground",
};

const PAGE_TEXT: Record<Section, { title: string; subtitle: string }> = {
  employee: {
    title: "Performansım",
    subtitle: "Dönem karnem, çalışma grafiklerim ve değerlendirmelerim",
  },
  manager: {
    title: "Performans Yönetimi",
    subtitle: "Ekibimin karneleri, dönem değerlendirmesi ve departman sonuçları",
  },
};

/**
 * Performans ekranı. Menüde iki ayrı sayfa:
 * - Performansım (mode="employee", herkes): kendi karnesi, ortak KPI puanları,
 *   haftalık/aylık grafikler, kendisine gelen formlar, departmanları puanlama
 * - Performans Yönetimi (mode="manager", kpi:view): ekibinin karneleri, aylık
 *   yönetici değerlendirmesi, departman sonuçları ve dönem/ayar yönetimi
 * Kurallar: backend/src/services/performance.service.ts
 */
export function PerformanceScreen({ mode }: { mode: Section }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [periodId, setPeriodId] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const section = mode;
  const [tab, setTab] = useState<Tab>(mode === "employee" ? "me" : "team");
  const sessionUser = useSessionUser();
  const canOpenManagement = hasPermission(sessionUser, "kpi:view");
  const [openForm, setOpenForm] = useState<OpenForm | null>(null);
  const [openEmployee, setOpenEmployee] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { toasts, showToast, dismissToast } = useToasts();
  const firstLoad = useRef(true);

  const load = useCallback((id?: number) => {
    fetchPerformanceDashboard(id)
      .then((result) => {
        setData(result);
        setError(null);
        setReloadKey((key) => key + 1);
        // İlk açılışta bekleyen iş neredeyse oraya git
        if (firstLoad.current) {
          firstLoad.current = false;
          const open = result.period?.status === "OPEN";
          const pending = (types: ReviewType[]) =>
            result.tasks.some((task) => task.status === "PENDING" && types.includes(task.type));
          if (mode === "employee") {
            if (open && pending(["SELF", "PEER"])) setTab("tasks");
          } else if (!result.period && (result.flags.canManage || result.flags.canLock)) {
            setTab("manage");
          } else if (open && pending(["MANAGER"])) {
            setTab("evaluate");
          } else if (!result.team) {
            setTab(result.tasks.some((task) => task.type === "MANAGER") ? "evaluate" : "departments");
          }
        }
      })
      .catch((reason) =>
        setError(reason instanceof ApiError ? reason.message : "Performans verileri alınamadı."),
      );
  }, [mode]);

  useEffect(() => load(periodId), [load, periodId]);

  const notify = useCallback(
    (kind: "success" | "error", title: string, description?: string) =>
      showToast({ kind, title, description }),
    [showToast],
  );

  const pendingOf = (types: ReviewType[]) =>
    data?.tasks.filter((task) => task.status === "PENDING" && types.includes(task.type)).length ?? 0;
  const employeePending = pendingOf(["SELF", "PEER"]);
  const managerPending = pendingOf(["MANAGER"]);

  const tabs = useMemo(() => {
    if (!data) return [];
    type Item = { id: Tab; label: string; icon: typeof Users; badge?: number };
    if (section === "employee") {
      return [
        { id: "me", label: "Performansım", icon: UserRound },
        { id: "tasks", label: "Değerlendirmelerim", icon: ClipboardCheck, badge: employeePending },
        { id: "rate", label: "Departmanları Puanla", icon: Star },
      ] as Item[];
    }
    const list: Item[] = [];
    if (data.team) {
      list.push({ id: "team", label: data.team.scope === "ALL" ? "Personel" : "Ekibim", icon: Users });
    }
    if (data.flags.isManager || data.tasks.some((task) => task.type === "MANAGER")) {
      list.push({ id: "evaluate", label: "Dönem Değerlendirmesi", icon: ClipboardList, badge: managerPending });
    }
    list.push({ id: "kpis", label: "Departman KPI'ları", icon: Target });
    list.push({ id: "departments", label: "Departman Sonuçları", icon: Building2 });
    if (data.flags.canManage || data.flags.canLock) {
      list.push({ id: "manage", label: "Yönetim", icon: Settings2 });
    }
    return list;
  }, [data, section, employeePending, managerPending]);

  if (!data) {
    return (
      <div className="p-4 md:p-6">
        <h1 className="text-2xl font-semibold">{PAGE_TEXT[mode].title}</h1>
        <p className="mt-4 text-sm text-muted-foreground">{error ?? "Yükleniyor…"}</p>
      </div>
    );
  }

  const { period } = data;
  const managerTaskFor = (employeeId: number) =>
    data.tasks.find((task) => task.type === "MANAGER" && task.employee.id === employeeId);

  return (
    <div className="space-y-5 p-4 md:p-6">
      {/* Başlık */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{PAGE_TEXT[mode].title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{PAGE_TEXT[mode].subtitle}</p>
        </div>
        {period && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium">
              <CalendarDays className="h-3.5 w-3.5 text-teal-600" />
              <select
                className="bg-transparent outline-none"
                value={period.id}
                onChange={(event) => setPeriodId(Number(event.target.value))}
                aria-label="Dönem"
              >
                {data.periods.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", STATUS_CHIP[period.status])}>
              {PERIOD_STATUS_LABELS[period.status]}
            </span>
          </div>
        )}
      </div>

      {/* Oturma dönemi (KPI önerisi: ilk 3 ay puanlar prim / maaşa bağlanmaz) */}
      {data.settings.trialMode && (
        <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span className="font-semibold">Oturma dönemi.</span> Sistem ilk aylarda hedef ve ağırlıkları oturtmak için
            kullanılıyor; bu dönemdeki puanlar prim veya maaşa bağlanmaz.
          </span>
        </div>
      )}

      {/* Yöneticiye hatırlatma: değerlendirmesi bekleyen çalışanlar */}
      {mode === "employee" && managerPending > 0 && canOpenManagement && (
        <Link
          href="/kpi-performans"
          className="flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-sm hover:bg-teal-50 dark:border-teal-900 dark:bg-teal-950/30"
        >
          <span>
            Ekibinizden <span className="font-semibold">{managerPending} kişinin</span> bu dönemki değerlendirmesi bekliyor.
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-300">
            Performans Yönetimi <ChevronRight className="h-4 w-4" />
          </span>
        </Link>
      )}

      {/* Sekmeler */}
      <div className="-mx-1 flex gap-1 overflow-x-auto border-b px-1">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              tab === item.id
                ? "border-teal-600 text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <item.icon className="h-4 w-4" />
            {item.label}
            {item.badge ? (
              <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">{item.badge}</span>
            ) : null}
          </button>
        ))}
      </div>

      {!period && tab !== "manage" && (
        <div className={cn(cardClass, "text-sm text-muted-foreground")}>
          Henüz değerlendirme dönemi açılmadı.
          {(data.flags.canManage || data.flags.canLock) &&
            (mode === "manager"
              ? " “Yönetim” sekmesinden ilk dönemi açabilirsiniz."
              : " Performans Yönetimi → Yönetim sekmesinden ilk dönemi açabilirsiniz.")}
        </div>
      )}

      {/* Çalışan */}
      {period && tab === "me" && (
        <MyPerformance
          data={data}
          notify={notify}
          onOpenTask={(id) => setOpenForm({ id, kind: "review" })}
          onOpenDetail={() => setOpenEmployee(-1)}
        />
      )}
      {period && tab === "tasks" && (
        <Tasks
          data={data}
          types={["SELF", "PEER"]}
          empty="Bu dönemde size atanmış değerlendirme formu yok."
          onOpen={(id) => setOpenForm({ id, kind: "review" })}
        />
      )}
      {period && tab === "rate" && (
        <RateDepartmentsTab
          period={period}
          reloadKey={reloadKey}
          notify={notify}
          onOpen={(id) => setOpenForm({ id, kind: "department" })}
        />
      )}

      {/* Yönetici */}
      {period && tab === "team" && data.team && (
        <TeamTab data={data} notify={notify} onOpen={(id) => setOpenEmployee(id)} />
      )}
      {period && tab === "evaluate" && (
        <Tasks
          data={data}
          types={["MANAGER"]}
          empty="Bu dönemde değerlendirmeniz gereken çalışan yok. Dönem başında “Formları oluştur” ile açılır."
          onOpen={(id) => setOpenForm({ id, kind: "review" })}
        />
      )}
      {period && tab === "kpis" && <DepartmentKpiTab period={period} mode="manage" notify={notify} />}
      {period && tab === "departments" && (
        <div className="space-y-3">
          {data.team && data.team.departments.length > 1 && <Departments data={data} />}
          <DepartmentResults period={period} reloadKey={reloadKey} mode="all" />
        </div>
      )}
      {tab === "manage" && (
        <ManagementTab
          dashboard={data}
          notify={notify}
          onChanged={(id) => {
            if (id && id !== period?.id) setPeriodId(id);
            else load(period?.id);
          }}
        />
      )}

      {openForm !== null && (
        <ReviewFormPanel
          reviewId={openForm.id}
          kind={openForm.kind}
          onClose={() => setOpenForm(null)}
          onSaved={(message) => {
            notify("success", message);
            setOpenForm(null);
            load(period?.id);
          }}
        />
      )}
      {openEmployee !== null && period && (
        <EmployeePanel
          periodId={period.id}
          employeeId={openEmployee === -1 ? data.me!.scorecard!.userId : openEmployee}
          evaluateTask={openEmployee === -1 ? undefined : managerTaskFor(openEmployee)}
          onEvaluate={(id) => {
            setOpenEmployee(null);
            setOpenForm({ id, kind: "review" });
          }}
          onClose={() => setOpenEmployee(null)}
          onChanged={() => load(period.id)}
          notify={notify}
        />
      )}

      <Toaster toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

// ------------------------------------------------------------------
// Performansım
// ------------------------------------------------------------------

function MyPerformance({
  data,
  notify,
  onOpenTask,
  onOpenDetail,
}: {
  data: Dashboard;
  notify: (kind: "success" | "error", title: string) => void;
  onOpenTask: (id: number) => void;
  onOpenDetail: () => void;
}) {
  const { me, settings, period } = data;
  if (!me) {
    return (
      <div className={cn(cardClass, "text-sm text-muted-foreground")}>
        Bu ekranda kişisel karne yalnızca çalışan personel için oluşturulur.
      </div>
    );
  }

  const selfTask = data.tasks.find((task) => task.type === "SELF");
  const card = me.scorecard;

  if (!me.released || !card) {
    return (
      <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className={cardClass}>
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-teal-50 p-3 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300">
              <Hourglass className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">{period!.name} değerlendirmesi sürüyor</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Puanlarınız ve geri bildirimleriniz dönem kapanınca burada açılır.
              </p>
            </div>
          </div>
          {me.punctuality.score !== null && (
            <div
              className={cn(
                "mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm",
                me.punctuality.lateDays
                  ? "border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30"
                  : "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30",
              )}
            >
              <span className="flex items-center gap-2">
                <AlarmClock className="h-4 w-4 shrink-0" />
                {me.punctuality.lateDays
                  ? `Bu dönem ${me.punctuality.lateDays} gün geç kaldınız (toplam ${me.punctuality.lateMinutes} dk).`
                  : "Bu dönem hiç geç kalmadınız."}
              </span>
              <span className="text-xs">
                Şu anki dakiklik puanınız <span className="font-semibold">{formatScore(me.punctuality.score, 0)}</span>
                {settings.punctualityWeight > 0 && ` · genel puanda %${settings.punctualityWeight}`}
              </span>
            </div>
          )}
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <Progress label="Yönetici" {...me.progress.manager} />
            <Progress label="Departmanlar arası" {...me.progress.peer} />
            <Progress label="Öz değerlendirme" {...me.progress.self} />
          </div>
          {selfTask && selfTask.status === "PENDING" && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50/60 p-3 dark:border-teal-900 dark:bg-teal-950/30">
              <p className="text-sm">Öz değerlendirmenizi henüz göndermediniz.</p>
              <Button size="sm" onClick={() => onOpenTask(selfTask.id)}>
                Öz değerlendirmeyi doldur
              </Button>
            </div>
          )}
        </div>
        {me.work && (
          <div className={cardClass}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold">Bu dönemki iş hedeflerim</h2>
              <span className="text-sm font-semibold tabular-nums">{formatScore(me.work.score)}</span>
            </div>
            <WorkBreakdown work={me.work} live />
          </div>
        )}
        <div className={cn(cardClass, me.work && "lg:col-span-2")}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Önceki dönemler</h2>
            <TrendingUp className="h-5 w-5 text-teal-600" />
          </div>
          <TrendChart points={me.trend} target={settings.targetScore} />
        </div>
        <div className="lg:col-span-2">
          <PersonalKpiCard period={period!} employeeId={me.userId} mine notify={notify} />
        </div>
        <div className="lg:col-span-2">
          <GoalsCard period={period!} notify={notify} />
        </div>
        <div className="lg:col-span-2">
          <DepartmentKpiTab period={period!} mode="view" notify={notify} />
        </div>
        <div className="lg:col-span-2">
          <ActivityCharts />
        </div>
      </div>
    );
  }

  const previous = me.trend.filter((point) => point.periodId !== period!.id && point.overall !== null).at(-1);
  const delta = previous && card.overall !== null ? card.overall - previous.overall! : null;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)]">
        <div className={cn(cardClass, "flex items-center gap-5")}>
          <ScoreRing score={card.overall} target={settings.targetScore} />
          <div className="min-w-0 space-y-2">
            <p className="text-xs text-muted-foreground">Genel performans puanı · {period!.name}</p>
            <div className="flex flex-wrap items-center gap-2">
              <BandChip score={card.overall} />
              {delta !== null && (
                <span
                  className={cn(
                    "text-xs font-medium",
                    delta >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400",
                  )}
                >
                  {delta >= 0 ? "▲" : "▼"} {formatScore(Math.abs(delta))} geçen döneme göre
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Hedef puan: <span className="font-semibold text-foreground">{settings.targetScore}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={onOpenDetail}>
                Ayrıntılı karne <ChevronRight />
              </Button>
              <DownloadButton
                label="Karnemi indir"
                run={async () => downloadPersonExcel(await fetchEmployeeDetail(period!.id, card.userId))}
                onError={(message) => notify("error", message)}
              />
            </div>
          </div>
        </div>
        <div className={cardClass}>
          <h2 className="mb-4 text-base font-semibold">Puanın bileşenleri</h2>
          <div className="space-y-4">
            <ComponentRow
              label="İş hedefleri"
              hint={card.work ? "rapor · ziyaret · teklif" : undefined}
              weight={settings.kpiWeight}
              score={card.kpiScore}
              target={settings.targetScore}
            />
            <ComponentRow
              label="Ortak KPI'lar"
              hint={
                card.managerSource === "MANAGER"
                  ? "yönetici formu"
                  : card.managerSource === "SYSTEM"
                    ? "sistem puanı"
                    : undefined
              }
              weight={settings.managerWeight}
              score={card.managerScore}
              target={settings.targetScore}
            />
            <ComponentRow
              label="Departmanlar arası"
              hint={card.peerScore === null && card.peerCount > 0 ? `en az ${settings.peerMinCount} gerekir` : undefined}
              weight={settings.peerWeight}
              score={card.peerScore}
              target={settings.targetScore}
            />
            <ComponentRow label="Öz değerlendirme" weight={settings.selfWeight} score={card.selfScore} target={settings.targetScore} />
            <ComponentRow
              label="Dakiklik"
              hint={
                card.punctualityScore === null
                  ? "ÇSYS kaydı yok"
                  : card.lateDays
                    ? `${card.lateDays} gün geç`
                    : "geç kalma yok"
              }
              weight={settings.punctualityWeight}
              score={card.punctualityScore}
              target={settings.targetScore}
            />
          </div>
        </div>
      </div>
      <MyCriteria periodId={period!.id} userId={card.userId} />
      <PersonalKpiCard period={period!} employeeId={card.userId} mine notify={notify} />
      <GoalsCard period={period!} notify={notify} />
      <DepartmentKpiTab period={period!} mode="view" notify={notify} />
      {card.work && (
        <div className={cardClass}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">İş hedefleri</h2>
            <span className="text-sm font-semibold tabular-nums">{formatScore(card.work.score)}</span>
          </div>
          <WorkBreakdown work={card.work} />
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className={cardClass}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Dönemlere göre genel puan</h2>
            <TrendingUp className="h-5 w-5 text-teal-600" />
          </div>
          <TrendChart points={me.trend} target={settings.targetScore} />
        </div>
        <ActivityCharts />
      </div>
    </div>
  );
}

/** Ortak KPI'lar: kriter, ağırlık, yönetici ve öz puanı, genel puana katkı */
function MyCriteria({ periodId, userId }: { periodId: number; userId: number }) {
  const [detail, setDetail] = useState<EmployeeDetail | null>(null);

  useEffect(() => {
    let active = true;
    fetchEmployeeDetail(periodId, userId)
      .then((result) => active && setDetail(result))
      .catch(() => active && setDetail(null));
    return () => {
      active = false;
    };
  }, [periodId, userId]);

  const rows = detail?.competencies.filter((item) => item.weight > 0) ?? [];
  if (!rows.length) return null;

  // Geçerli puan: yönetici puanı, yoksa sistem puanı
  const scoreOf = (row: (typeof rows)[number]) => row.manager ?? row.system?.value ?? null;
  const scored = rows.filter((row) => scoreOf(row) !== null);
  const strongest = [...scored].sort((a, b) => scoreOf(b)! - scoreOf(a)!)[0];
  const weakest = [...scored].sort((a, b) => scoreOf(a)! - scoreOf(b)!)[0];

  return (
    <div className={cardClass}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{rows.some((row) => row.leader) ? "Yönetici KPI'larım" : "Ortak KPI'lar"}</h2>
          <p className="text-xs text-muted-foreground">
            {rows.some((row) => row.leader)
              ? "Ekip yöneticileri için 7 kriter: başarı, ekibin sonuç üretmesidir."
              : "Tüm çalışanlar için aynı 7 kriter."}{" "}
            Ölçülebilen kriterler sistemden puanlanır; yönetici formu gönderilince yöneticinin puanı geçerlidir.
          </p>
        </div>
        {strongest && weakest && strongest !== weakest && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              En güçlü: {strongest.name}
            </span>
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              Gelişim alanı: {weakest.name}
            </span>
          </div>
        )}
      </div>
      <div className="-mx-5 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-5 py-2 font-medium">Kriter</th>
              <th className="px-3 py-2 text-right font-medium">Ağırlık</th>
              <th className="px-3 py-2 text-right font-medium">Sistem</th>
              <th className="w-56 px-3 py-2 font-medium">Yönetici puanı</th>
              <th className="px-3 py-2 text-right font-medium">Öz puanım</th>
              <th className="px-5 py-2 text-right font-medium">Katkı</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.competencyId} className="border-b last:border-0">
                <td className="px-5 py-2.5">
                  <p className="font-medium">{row.name}</p>
                  <p className="text-[11px] text-muted-foreground">{row.system ? row.system.label : "Yönetici puanlar"}</p>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">%{row.weight}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatScore(row.system?.value ?? null, 0)}</td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <ScoreBar score={row.manager} className="h-1.5 flex-1" />
                    <span className="w-8 text-right font-semibold tabular-nums">{formatScore(row.manager, 0)}</span>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                  {formatScore(row.self, 0)}
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums">
                  {scoreOf(row) === null ? "—" : formatScore((scoreOf(row)! * row.weight) / 100)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------
// Değerlendirmelerim
// ------------------------------------------------------------------

const TASK_ORDER: ReviewType[] = ["MANAGER", "PEER", "SELF"];

function Tasks({
  data,
  types,
  empty,
  onOpen,
}: {
  data: Dashboard;
  types: ReviewType[];
  empty: string;
  onOpen: (id: number) => void;
}) {
  if (!data.tasks.some((task) => types.includes(task.type))) {
    return <div className={cn(cardClass, "text-sm text-muted-foreground")}>{empty}</div>;
  }
  const groups = TASK_ORDER.filter((type) => types.includes(type)).map((type) => ({
    type,
    tasks: data.tasks.filter((task) => task.type === type),
  })).filter((group) => group.tasks.length);

  return (
    <div className="space-y-4">
      {data.period?.status !== "OPEN" && (
        <p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
          Bu dönem kapandı; formlar yalnızca görüntülenebilir.
        </p>
      )}
      {groups.map((group) => (
        <div key={group.type} className={cardClass}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">{REVIEW_TYPE_LABELS[group.type]}</h2>
            <span className="text-xs text-muted-foreground">
              {group.tasks.filter((task) => task.status === "SUBMITTED").length}/{group.tasks.length} gönderildi
            </span>
          </div>
          {group.type === "MANAGER" && (
            <p className="mb-3 text-xs text-muted-foreground">
              Ekibinizdeki çalışanların bu dönemki değerlendirmesi. Çalışanın grafiklerini ve geçmişini görmek için
              “{data.team?.scope === "ALL" ? "Personel" : "Ekibim"}” sekmesinden kişiye tıklayın.
            </p>
          )}
          {group.type === "PEER" && (
            <p className="mb-3 text-xs text-muted-foreground">
              Başka departmanlardan birlikte çalıştığınız kişiler. Değerlendirmeniz isimsiz paylaşılır.
            </p>
          )}
          <ul className="divide-y">
            {group.tasks.map((task) => (
              <TaskRow key={task.id} task={task} onOpen={onOpen} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function TaskRow({ task, onOpen }: { task: ReviewTask; onOpen: (id: number) => void }) {
  const done = task.status === "SUBMITTED";
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(task.id)}
        className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-muted/40"
      >
        {done ? (
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
        ) : (
          <Clock className="h-5 w-5 shrink-0 text-amber-500" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {task.type === "SELF" ? "Kendimi değerlendir" : task.employee.name}
          </span>
          <span className="block text-xs text-muted-foreground">
            {task.employee.department ?? "Departmansız"}
          </span>
        </span>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-semibold",
            done
              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
          )}
        >
          {done ? "Gönderildi" : "Bekliyor"}
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </button>
    </li>
  );
}

// ------------------------------------------------------------------
// Ekibim / Personel
// ------------------------------------------------------------------

function TeamTab({
  data,
  notify,
  onOpen,
}: {
  data: Dashboard;
  notify: (kind: "success" | "error", title: string) => void;
  onOpen: (id: number) => void;
}) {
  const team = data.team!;
  const { settings } = data;
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");

  const rows = team.rows.filter((row) => {
    const q = query.trim().toLocaleLowerCase("tr");
    return (
      (!department || (row.department ?? "Departmansız") === department) &&
      (!q || row.name.toLocaleLowerCase("tr").includes(q))
    );
  });

  const stats = [
    {
      label: "Değerlendirilen personel",
      value: `${team.stats.scored}/${team.stats.people}`,
      hint: "Puanı oluşan kişi",
      icon: Users,
    },
    {
      label: "Ortalama genel puan",
      value: formatScore(team.stats.average),
      hint: "Puanı oluşanların ortalaması",
      icon: ClipboardList,
    },
    {
      label: "Hedefe ulaşan",
      value: team.stats.scored ? `%${Math.round((team.stats.reachedTarget / team.stats.scored) * 100)}` : "—",
      hint: `Genel puan ≥ ${settings.targetScore}`,
      icon: Target,
    },
  ];

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="grid gap-3 sm:grid-cols-3">
          {stats.map((item) => (
            <div key={item.label} className="rounded-xl border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">{item.label}</p>
                <item.icon className="h-5 w-5 text-teal-600" />
              </div>
              <p className="mt-3 text-3xl font-semibold tabular-nums">{item.value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.hint}</p>
            </div>
          ))}
        </div>
        <div className={cn(cardClass, "space-y-3")}>
          <h2 className="text-sm font-semibold">Form ilerlemesi</h2>
          <Progress label="Yönetici değerlendirmeleri" {...team.stats.manager} />
          <Progress label="Departmanlar arası" {...team.stats.peer} />
          <Progress label="Öz değerlendirmeler" {...team.stats.self} />
        </div>
      </div>

      <div className={cardClass}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Personel karneleri</h2>
            <p className="text-xs text-muted-foreground">
              Ayrıntı, geri bildirimler ve departmanlar arası değerlendirme istemek için kişiye tıklayın.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <DownloadButton
              label="Listeyi indir (Excel)"
              run={() => downloadTeamExcel(data)}
              onError={(message) => notify("error", message)}
            />
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
              <input
                className="h-8 w-44 rounded-lg border bg-background pl-8 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                placeholder="İsim ara"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {team.departments.length > 1 && (
              <select
                className="h-8 rounded-lg border bg-background px-2 text-sm"
                value={department}
                onChange={(event) => setDepartment(event.target.value)}
                aria-label="Departman"
              >
                <option value="">Tüm departmanlar</option>
                {team.departments.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-5 py-2 font-medium">Personel</th>
                <th className="px-3 py-2 text-right font-medium">İş hedefi</th>
                <th className="px-3 py-2 text-right font-medium">Yönetici</th>
                <th className="px-3 py-2 text-right font-medium">Dep. arası</th>
                <th className="px-3 py-2 text-right font-medium">Öz</th>
                <th className="px-3 py-2 text-right font-medium">Dakiklik</th>
                <th className="w-44 px-3 py-2 font-medium">Genel</th>
                <th className="px-5 py-2 font-medium">Formlar</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const pending =
                  row.progress.manager.total - row.progress.manager.submitted +
                  (row.progress.peer.total - row.progress.peer.submitted);
                return (
                  <tr
                    key={row.userId}
                    className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                    onClick={() => onOpen(row.userId)}
                  >
                    <td className="px-5 py-2.5">
                      <p className="font-medium">{row.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.department ?? "Departmansız"}
                        {row.jobTitle ? ` · ${row.jobTitle}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatScore(row.kpiScore)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatScore(row.managerScore)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatScore(row.peerScore)}
                      {row.peerCount > 0 && (
                        <span className="ml-1 text-[10px] text-muted-foreground">({row.peerCount})</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                      {formatScore(row.selfScore)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatScore(row.punctualityScore, 0)}
                      {row.lateDays > 0 && (
                        <span className="ml-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                          ({row.lateDays} gün)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <ScoreBar score={row.overall} target={settings.targetScore} className="h-1.5 flex-1" />
                        <span className="w-9 text-right font-semibold tabular-nums">{formatScore(row.overall)}</span>
                      </div>
                    </td>
                    <td className="px-5 py-2.5">
                      {pending > 0 ? (
                        <span className="text-xs text-amber-600 dark:text-amber-400">{pending} bekliyor</span>
                      ) : row.progress.manager.total ? (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">Tamam</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Form yok</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-6 text-center text-sm text-muted-foreground">
                    Kayıt bulunamadı.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------
// Departmanlar
// ------------------------------------------------------------------

function Departments({ data }: { data: Dashboard }) {
  const { settings } = data;
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className={cardClass}>
        <h2 className="mb-4 text-base font-semibold">Departman ortalamaları</h2>
        <div className="space-y-4">
          {data.team!.departments.map((item) => (
            <div key={item.name}>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                <span>
                  {item.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    · {item.scored}/{item.people} kişi
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <BandChip score={item.overall} />
                  <span className="w-9 text-right font-semibold tabular-nums">{formatScore(item.overall)}</span>
                </span>
              </div>
              <ScoreBar score={item.overall} target={settings.targetScore} />
              <p className="mt-1 text-[11px] text-muted-foreground">
                İş hedefi {formatScore(item.kpiScore)} · Yönetici {formatScore(item.managerScore)} · Departmanlar arası{" "}
                {formatScore(item.peerScore)} · Dakiklik {formatScore(item.punctualityScore, 0)}
                {item.lateDays > 0 && ` (${item.lateDays} geç gün)`}
              </p>
            </div>
          ))}
        </div>
      </div>
      <div className={cardClass}>
        <h2 className="mb-3 text-base font-semibold">Puan bantları</h2>
        <BANDS_LEGEND />
        <p className="mt-4 text-xs text-muted-foreground">
          Kırmızı çizgi hedef puanı ({settings.targetScore}) gösterir. Departmanlar arası puan, departmanın kendi
          çalışanlarına diğer departmanlardan gelen değerlendirmelerin ortalamasıdır.
        </p>
      </div>
    </div>
  );
}
