"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  CircleAlert,
  ClipboardCheck,
  FileSpreadsheet,
  Gauge,
  GraduationCap,
  Loader2,
  ShieldCheck,
  Wrench,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import {
  downloadIsgExcel,
  dueStatus,
  fetchIsgMachines,
  fetchIsgPeople,
  fetchIsgTrainingTypes,
  fetchIsgTrainings,
  machineStatuses,
  needsAttention,
  todayString,
  type IsgExportSheet,
  type IsgMachine,
  type IsgPerson,
  type IsgTraining,
  type IsgTrainingType,
} from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import { buttonClass } from "@/app/(dashboard)/_components/assets/asset-ui";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

import { MaintenanceTab, type MaintenanceFilter } from "./isg-maintenance-tab";
import { NoticeBar, readableError, type Notice } from "./isg-tracking-ui";
import { TrainingsTab, type TrainingFilter } from "./isg-trainings-tab";

/** Makineler ayrı sekme değil; makine bilgileri Bakım ve Kalibrasyon sekmesinde */
type Tab = "trainings" | "maintenance";

const TABS: { value: Tab; label: string; icon: typeof GraduationCap }[] = [
  { value: "trainings", label: "Personel Eğitimleri", icon: GraduationCap },
  { value: "maintenance", label: "Bakım ve Kalibrasyon", icon: Wrench },
];

/** Excel: her sekme kendi listesini indirir */
const EXPORT_SHEET: Record<Tab, IsgExportSheet> = {
  trainings: "trainings",
  maintenance: "maintenance",
};

const NOTICE_DURATION = 4000;

type Data = {
  trainings: IsgTraining[];
  trainingTypes: IsgTrainingType[];
  people: IsgPerson[];
  machines: IsgMachine[];
};

/**
 * İSG Takip: personel eğitimleri ve sertifikaları; makineler (satın alma,
 * garanti, sigorta, sözleşme), bakım, periyodik kontrol ve kalibrasyon.
 * Üstteki kartlar dikkat isteyen
 * kayıtları sayar; tıklanınca ilgili sekme o filtreyle açılır.
 */
export function IsgTrackingScreen() {
  const user = useSessionUser();
  const canManage = hasPermission(user, "isg-tracking:manage");

  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("trainings");
  const [trainingFilter, setTrainingFilter] = useState<TrainingFilter>("all");
  const [maintenanceFilter, setMaintenanceFilter] = useState<MaintenanceFilter>("active");
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeId = useRef(0);

  const notify = useCallback((kind: Notice["kind"], text: string) => {
    setNotice({ id: ++noticeId.current, kind, text });
  }, []);

  useEffect(() => {
    if (notice?.kind !== "success") return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_DURATION);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async () => {
    try {
      const [trainings, trainingTypes, people, machines] = await Promise.all([
        fetchIsgTrainings(),
        fetchIsgTrainingTypes(),
        fetchIsgPeople(),
        fetchIsgMachines(),
      ]);
      setData({ trainings, trainingTypes, people, machines });
      setLoadError(null);
    } catch (error) {
      setLoadError(readableError(error));
    }
  }, []);

  useEffect(() => {
    // Sayfa açılınca veriler bir kez yüklenir; sonra her kayıttan sonra yenilenir
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const stats = useMemo(() => {
    if (!data) return null;
    const today = todayString();
    let trainingOverdue = 0;
    let trainingSoon = 0;
    for (const t of data.trainings) {
      const status = dueStatus(t.validUntil, today);
      if (status === "OVERDUE") trainingOverdue += 1;
      if (status === "SOON") trainingSoon += 1;
    }

    let warrantyInsurance = 0;
    let maintenance = 0;
    let periodic = 0;
    let calibration = 0;
    for (const m of data.machines) {
      if (!m.isActive) continue;
      const s = machineStatuses(m, today);
      if (needsAttention(s.warranty) || needsAttention(s.insurance)) warrantyInsurance += 1;
      if (needsAttention(s.maintenance)) maintenance += 1;
      if (needsAttention(s.periodic.status)) periodic += 1;
      if (needsAttention(s.calibration.status)) calibration += 1;
    }

    return { trainingOverdue, trainingSoon, warrantyInsurance, maintenance, periodic, calibration };
  }, [data]);

  async function exportExcel() {
    setExporting(true);
    try {
      await downloadIsgExcel(EXPORT_SHEET[tab]);
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setExporting(false);
    }
  }

  function openTab<T>(next: Tab, setFilter: (filter: T) => void, filter: T) {
    setFilter(filter);
    setTab(next);
  }

  return (
    // Bilgisayarda (lg ve üstü) sayfa içeriği tarayıcının %75 yakınlaştırmasındaki gibi
    // görünür: yazı, kart, tablo ve pencereler birlikte küçülür. Menü ve üst çubuk etkilenmez;
    // telefonda ve tablette normal boyuttadır.
    <div className="flex flex-col gap-4 lg:[zoom:0.75]">
      <PageHeader
        title="İSG Takip"
        description="Personel eğitimleri ve sertifikaları; makinelerin garanti, sigorta, bakım, periyodik kontrol ve kalibrasyon takibi"
        actions={
          <button
            type="button"
            className={buttonClass}
            disabled={!data || exporting}
            onClick={() => void exportExcel()}
            title="Açık sekmedeki listeyi Excel olarak indirir"
          >
            {exporting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <FileSpreadsheet className="size-4" aria-hidden />
            )}
            <span className="hidden sm:inline">Excel&apos;e aktar</span>
          </button>
        }
      />

      {stats && (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatCard
            icon={CircleAlert}
            tone="rose"
            label="Süresi geçen eğitim"
            value={stats.trainingOverdue}
            hint="Yenilenmesi gereken"
            active={tab === "trainings" && trainingFilter === "OVERDUE"}
            onClick={() => openTab("trainings", setTrainingFilter, "OVERDUE" as TrainingFilter)}
          />
          <StatCard
            icon={CalendarClock}
            tone="amber"
            label="30 gün içinde dolacak eğitim"
            value={stats.trainingSoon}
            hint="Planlanması gereken"
            active={tab === "trainings" && trainingFilter === "SOON"}
            onClick={() => openTab("trainings", setTrainingFilter, "SOON" as TrainingFilter)}
          />
          <StatCard
            icon={ShieldCheck}
            tone="sky"
            label="Garanti / sigorta biten"
            value={stats.warrantyInsurance}
            hint="Bitmiş ya da 30 gün içinde bitecek"
            active={tab === "maintenance" && maintenanceFilter === "WARRANTY_INSURANCE"}
            onClick={() => openTab("maintenance", setMaintenanceFilter, "WARRANTY_INSURANCE" as MaintenanceFilter)}
          />
          <StatCard
            icon={Wrench}
            tone="violet"
            label="Bakımı gelen / geçen"
            value={stats.maintenance}
            hint="30 gün içinde ya da gecikmiş"
            active={tab === "maintenance" && maintenanceFilter === "MAINTENANCE_DUE"}
            onClick={() => openTab("maintenance", setMaintenanceFilter, "MAINTENANCE_DUE" as MaintenanceFilter)}
          />
          <StatCard
            icon={ClipboardCheck}
            tone="emerald"
            label="Periyodik kontrol bekleyen"
            value={stats.periodic}
            hint="Yapılmadı, gecikti ya da uygun değil"
            active={tab === "maintenance" && maintenanceFilter === "PERIODIC_DUE"}
            onClick={() => openTab("maintenance", setMaintenanceFilter, "PERIODIC_DUE" as MaintenanceFilter)}
          />
          <StatCard
            icon={Gauge}
            tone="teal"
            label="Kalibrasyon bekleyen"
            value={stats.calibration}
            hint="Yapılmadı, gecikti ya da uygun değil"
            active={tab === "maintenance" && maintenanceFilter === "CALIBRATION_DUE"}
            onClick={() => openTab("maintenance", setMaintenanceFilter, "CALIBRATION_DUE" as MaintenanceFilter)}
          />
        </div>
      )}

      <NoticeBar key={notice?.id} notice={notice} onClose={() => setNotice(null)} />

      <div role="tablist" aria-label="İSG Takip bölümleri" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              tab === value
                ? "border-teal-600 text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </button>
        ))}
      </div>

      {loadError && !data ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-10 text-center">
          <p className="text-sm text-destructive">{loadError}</p>
          <button type="button" className={buttonClass} onClick={() => void load()}>
            Yeniden dene
          </button>
        </div>
      ) : !data ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Yükleniyor…
        </div>
      ) : tab === "trainings" ? (
        <TrainingsTab
          trainings={data.trainings}
          trainingTypes={data.trainingTypes}
          people={data.people}
          canManage={canManage}
          filter={trainingFilter}
          onFilterChange={setTrainingFilter}
          notify={notify}
          reload={load}
        />
      ) : (
        <MaintenanceTab
          machines={data.machines}
          canManage={canManage}
          filter={maintenanceFilter}
          onFilterChange={setMaintenanceFilter}
          notify={notify}
          reload={load}
        />
      )}
    </div>
  );
}
