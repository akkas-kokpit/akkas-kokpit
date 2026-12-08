"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Briefcase,
  Building2,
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
import { EmployeePanel } from "@/app/(dashboard)/_components/performance/employee-panel";
import { ManagementTab } from "@/app/(dashboard)/_components/performance/management-tab";
import { ReviewFormPanel } from "@/app/(dashboard)/_components/performance/review-form-panel";
import {
  BandChip,
  BANDS_LEGEND,
  ComponentRow,
  Progress,
  ScoreBar,
  ScoreRing,
  TrendChart,
  cardClass,
} from "@/app/(dashboard)/_components/performance/score-ui";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  PERIOD_STATUS_LABELS,
  REVIEW_TYPE_LABELS,
  fetchPerformanceDashboard,
  formatScore,
  type Dashboard,
  type ReviewTask,
  type ReviewType,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

type Section = "employee" | "manager";
type Tab = "me" | "tasks" | "rate" | "team" | "evaluate" | "departments" | "manage";
type OpenForm = { id: number; kind: "review" | "department" };

const STATUS_CHIP: Record<string, string> = {
  OPEN: "bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
  CLOSED: "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  LOCKED: "bg-muted text-muted-foreground",
};

/**
 * KPI ve Performans. İki bölüm:
 * - Çalışan: kendi karnesi, haftalık/aylık grafikler, kendisine gelen formlar
 *   (öz ve departmanlar arası), diğer departmanları puanlama
 * - Yönetici: ekibinin karneleri, aylık yönetici değerlendirmesi, departman
 *   sonuçları ve (yetkisi varsa) dönem/ayar yönetimi
 * Kurallar: backend/src/services/performance.service.ts
 */
export function PerformanceScreen() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [periodId, setPeriodId] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("employee");
  const [tab, setTab] = useState<Tab>("me");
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
          if (open && pending(["MANAGER"])) {
            setSection("manager");
            setTab("evaluate");
          } else if (open && pending(["SELF", "PEER"])) {
            setTab("tasks");
          } else if (!result.period && (result.flags.canManage || result.flags.canLock)) {
            setSection("manager");
            setTab("manage");
          }
        }
      })
      .catch((reason) =>
        setError(reason instanceof ApiError ? reason.message : "Performans verileri alınamadı."),
      );
  }, []);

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

  const hasManagerSection = Boolean(
    data &&
      (data.flags.isManager || data.flags.canViewAll || data.flags.canManage || data.flags.canLock),
  );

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
      list.push({ id: "evaluate", label: "Aylık Değerlendirme", icon: ClipboardList, badge: managerPending });
    }
    list.push({ id: "departments", label: "Departman Sonuçları", icon: Building2 });
    if (data.flags.canManage || data.flags.canLock) {
      list.push({ id: "manage", label: "Yönetim", icon: Settings2 });
    }
    return list;
  }, [data, section, employeePending, managerPending]);

  const switchSection = (next: Section) => {
    setSection(next);
    if (next === "employee") setTab("me");
    else if (data?.team) setTab("team");
    else if (managerPending) setTab("evaluate");
    else setTab("departments");
  };

  if (!data) {
    return (
      <div className="p-4 md:p-6">
        <h1 className="text-2xl font-semibold">KPI ve Performans</h1>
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
          <h1 className="text-2xl font-semibold">KPI ve Performans</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Aylık karne: KPI hedefleri, yönetici ve departmanlar arası değerlendirme
          </p>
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

      {/* Bölüm seçimi: Çalışan / Yönetici */}
      {hasManagerSection && (
        <div className="grid max-w-md grid-cols-2 gap-1 rounded-xl border bg-muted/40 p-1" role="tablist" aria-label="Bölüm">
          {(
            [
              ["employee", "Çalışan", UserRound, employeePending],
              ["manager", "Yönetici", Briefcase, managerPending],
            ] as const
          ).map(([value, label, Icon, badge]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={section === value}
              onClick={() => switchSection(value)}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors",
                section === value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
              {badge > 0 && (
                <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">{badge}</span>
              )}
            </button>
          ))}
        </div>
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
          {(data.flags.canManage || data.flags.canLock) && " “Yönetici → Yönetim” sekmesinden ilk dönemi açabilirsiniz."}
        </div>
      )}

      {/* Çalışan */}
      {period && tab === "me" && (
        <MyPerformance
          data={data}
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
        <TeamTab data={data} onOpen={(id) => setOpenEmployee(id)} />
      )}
      {period && tab === "evaluate" && (
        <Tasks
          data={data}
          types={["MANAGER"]}
          empty="Bu dönemde değerlendirmeniz gereken çalışan yok. Dönem başında “Formları oluştur” ile açılır."
          onOpen={(id) => setOpenForm({ id, kind: "review" })}
        />
      )}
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
  onOpenTask,
  onOpenDetail,
}: {
  data: Dashboard;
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
        <div className={cardClass}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Önceki dönemler</h2>
            <TrendingUp className="h-5 w-5 text-teal-600" />
          </div>
          <TrendChart points={me.trend} target={settings.targetScore} />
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
            <Button size="sm" variant="outline" onClick={onOpenDetail}>
              Ayrıntılı karne ve geri bildirimler <ChevronRight />
            </Button>
          </div>
        </div>
        <div className={cardClass}>
          <h2 className="mb-4 text-base font-semibold">Puanın bileşenleri</h2>
          <div className="space-y-4">
            <ComponentRow label="KPI hedefleri" weight={settings.kpiWeight} score={card.kpiScore} target={settings.targetScore} />
            <ComponentRow label="Yönetici değerlendirmesi" weight={settings.managerWeight} score={card.managerScore} target={settings.targetScore} />
            <ComponentRow
              label="Departmanlar arası"
              hint={card.peerScore === null && card.peerCount > 0 ? `en az ${settings.peerMinCount} gerekir` : undefined}
              weight={settings.peerWeight}
              score={card.peerScore}
              target={settings.targetScore}
            />
            <ComponentRow label="Öz değerlendirme" weight={settings.selfWeight} score={card.selfScore} target={settings.targetScore} />
          </div>
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className={cardClass}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Aylık genel puan</h2>
            <TrendingUp className="h-5 w-5 text-teal-600" />
          </div>
          <TrendChart points={me.trend} target={settings.targetScore} />
        </div>
        <ActivityCharts />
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
              Ekibinizdeki çalışanların bu ayki değerlendirmesi. Çalışanın grafiklerini ve geçmişini görmek için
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

function TeamTab({ data, onOpen }: { data: Dashboard; onOpen: (id: number) => void }) {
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
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-5 py-2 font-medium">Personel</th>
                <th className="px-3 py-2 text-right font-medium">KPI</th>
                <th className="px-3 py-2 text-right font-medium">Yönetici</th>
                <th className="px-3 py-2 text-right font-medium">Dep. arası</th>
                <th className="px-3 py-2 text-right font-medium">Öz</th>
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
                  <td colSpan={7} className="px-5 py-6 text-center text-sm text-muted-foreground">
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
                KPI {formatScore(item.kpiScore)} · Yönetici {formatScore(item.managerScore)} · Departmanlar arası{" "}
                {formatScore(item.peerScore)}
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
