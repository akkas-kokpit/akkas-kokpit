"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CalendarPlus, Lock, LockOpen, Pencil, Play, Plus, Save, Square } from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  PERIOD_STATUS_LABELS,
  PERIOD_TYPE_HINTS,
  PERIOD_TYPE_LABELS,
  TR_MONTHS,
  changePeriodStatus,
  periodLength,
  createCompetency,
  createPeriod,
  fetchPerformanceConfiguration,
  generateReviews,
  updateCompetency,
  updatePerformanceSettings,
  type AutoSource,
  type CompetencyConfig,
  type CompetencyInput,
  type Dashboard,
  type PerformanceSettings,
  type Period,
  type PeriodStatus,
  type PeriodType,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

import { cardClass } from "./score-ui";

type Notify = (kind: "success" | "error", title: string, description?: string) => void;

const message = (reason: unknown, fallback: string) =>
  reason instanceof ApiError
    ? [reason.message, ...reason.fieldErrors.map((item) => item.message)].join(" ")
    : fallback;

const inputClass =
  "h-9 rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/** Dönem, ağırlık ve yetkinlik yönetimi (kpi:manage / kpi:lock) */
export function ManagementTab({
  dashboard,
  onChanged,
  notify,
}: {
  dashboard: Dashboard;
  onChanged: (periodId?: number) => void;
  notify: Notify;
}) {
  const { flags } = dashboard;
  return (
    <div className="space-y-4">
      <PeriodsCard
        dashboard={dashboard}
        defaultType={dashboard.settings.periodType ?? "MONTHLY"}
        onChanged={onChanged}
        notify={notify}
      />
      {flags.canManage && <SettingsCard notify={notify} onChanged={() => onChanged()} />}
    </div>
  );
}

const pad = (value: number) => String(value).padStart(2, "0");
const isoDay = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
const todayIso = () => {
  const now = new Date();
  return isoDay(now.getFullYear(), now.getMonth() + 1, now.getDate());
};
const formatDay = (value: string) => value.split("-").reverse().join(".");

/** Tipe göre dönem seçimi: ay, çeyrek, yarıyıl, yıl, hafta ya da tarih aralığı */
function PeriodPicker({
  type,
  anchor,
  endDate,
  onAnchor,
  onEndDate,
}: {
  type: PeriodType;
  anchor: string;
  endDate: string;
  onAnchor: (value: string) => void;
  onEndDate: (value: string) => void;
}) {
  const [year, month] = anchor.split("-").map(Number);
  const yearInput = (
    <input
      type="number"
      className={cn(inputClass, "w-24")}
      value={year}
      min={2024}
      max={2100}
      onChange={(event) => {
        const next = Number(event.target.value);
        if (next >= 2024 && next <= 2100) onAnchor(isoDay(next, month, 1));
      }}
      aria-label="Yıl"
    />
  );
  const select = (label: string, value: number, options: [number, string][]) => (
    <select
      className={inputClass}
      value={value}
      onChange={(event) => onAnchor(isoDay(year, Number(event.target.value), 1))}
      aria-label={label}
    >
      {options.map(([optionValue, name]) => (
        <option key={optionValue} value={optionValue}>
          {name}
        </option>
      ))}
    </select>
  );

  switch (type) {
    case "WEEKLY":
      return (
        <input
          type="date"
          className={inputClass}
          value={anchor}
          onChange={(event) => event.target.value && onAnchor(event.target.value)}
          aria-label="Haftanın herhangi bir günü"
          title="Haftanın herhangi bir günü"
        />
      );
    case "MONTHLY":
      return (
        <>
          {select("Ay", month, TR_MONTHS.map((name, index) => [index + 1, name]))}
          {yearInput}
        </>
      );
    case "QUARTERLY":
      return (
        <>
          {select("Çeyrek", Math.floor((month - 1) / 3) * 3 + 1, [
            [1, "1. Çeyrek (Ocak–Mart)"],
            [4, "2. Çeyrek (Nisan–Haziran)"],
            [7, "3. Çeyrek (Temmuz–Eylül)"],
            [10, "4. Çeyrek (Ekim–Aralık)"],
          ])}
          {yearInput}
        </>
      );
    case "HALF_YEARLY":
      return (
        <>
          {select("Yarıyıl", month <= 6 ? 1 : 7, [
            [1, "1. Yarıyıl (Ocak–Haziran)"],
            [7, "2. Yarıyıl (Temmuz–Aralık)"],
          ])}
          {yearInput}
        </>
      );
    case "YEARLY":
      return yearInput;
    case "CUSTOM":
      return (
        <>
          <input
            type="date"
            className={inputClass}
            value={anchor}
            onChange={(event) => {
              const value = event.target.value;
              if (!value) return;
              onAnchor(value);
              if (endDate < value) onEndDate(value);
            }}
            aria-label="Başlangıç"
          />
          <span className="text-sm text-muted-foreground">–</span>
          <input
            type="date"
            className={inputClass}
            value={endDate}
            min={anchor}
            onChange={(event) => event.target.value && onEndDate(event.target.value)}
            aria-label="Bitiş"
          />
        </>
      );
  }
}

function PeriodsCard({
  dashboard,
  defaultType,
  onChanged,
  notify,
}: {
  dashboard: Dashboard;
  defaultType: PeriodType;
  onChanged: (periodId?: number) => void;
  notify: Notify;
}) {
  const { flags, periods } = dashboard;
  const [type, setType] = useState<PeriodType>(defaultType);
  const [anchor, setAnchor] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [customName, setCustomName] = useState("");

  // Karne ayarlarındaki varsayılan tip değişince seçimi güncelle
  const [seenDefault, setSeenDefault] = useState(defaultType);
  if (seenDefault !== defaultType) {
    setSeenDefault(defaultType);
    setType(defaultType);
  }
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ period: Period; status: PeriodStatus } | null>(null);

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    try {
      await task();
    } finally {
      setBusy(null);
    }
  };

  const create = () =>
    run("create", async () => {
      try {
        const period = await createPeriod({
          type,
          startDate: anchor,
          ...(type === "CUSTOM" ? { endDate, name: customName.trim() || undefined } : {}),
        });
        setCustomName("");
        notify(
          "success",
          `${period.name} dönemi açıldı.`,
          `${formatDay(period.startDate)} – ${formatDay(period.endDate)}. Şimdi “Formları oluştur” ile değerlendirmeleri başlatın.`,
        );
        onChanged(period.id);
      } catch (reason) {
        notify("error", message(reason, "Dönem açılamadı."));
      }
    });

  const generate = (period: Period) =>
    run(`generate-${period.id}`, async () => {
      try {
        const result = await generateReviews(period.id);
        const parts = [
          `${result.managerReviewsCreated} yönetici formu`,
          `${result.selfReviewsCreated} öz değerlendirme formu oluşturuldu.`,
        ];
        notify(
          "success",
          parts.join(", "),
          result.withoutManager.length
            ? `Yöneticisi olmayan (hiçbir ekibe üye değil): ${result.withoutManager.join(", ")}`
            : undefined,
        );
        onChanged(period.id);
      } catch (reason) {
        notify("error", message(reason, "Formlar oluşturulamadı."));
      }
    });

  const setStatus = (period: Period, status: PeriodStatus) =>
    run(`status-${period.id}`, async () => {
      try {
        await changePeriodStatus(period.id, status);
        notify("success", `${period.name}: ${PERIOD_STATUS_LABELS[status]}`);
        onChanged(period.id);
      } catch (reason) {
        notify("error", message(reason, "Durum değiştirilemedi."));
      }
    });

  const confirmText: Record<PeriodStatus, string> = {
    CLOSED:
      "Formlar artık doldurulamaz ve herkes kendi karnesini görür. Gerekirse dönemi yeniden açabilirsiniz.",
    OPEN: "Dönem yeniden açılır; bekleyen formlar doldurulabilir, kişilerin sonuçları yeniden gizlenir.",
    LOCKED: "Kilitli dönem hiçbir şekilde değiştirilemez. Bu işlem geri alınamaz.",
  };

  return (
    <div className={cardClass}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Değerlendirme dönemleri</h2>
          <p className="text-xs text-muted-foreground">
            Dönem haftalık, aylık, 3 aylık, 6 aylık, yıllık ya da özel tarih aralığı olabilir; dönemler üst üste binemez.
            Akış: Dönemi aç → Formları oluştur → Değerlendirmeler doldurulur → Dönemi kapat (sonuçlar açılır) → Kilitle.
          </p>
        </div>
        {flags.canManage && (
          <div className="flex flex-col items-end gap-1">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <select
                className={inputClass}
                value={type}
                onChange={(event) => setType(event.target.value as PeriodType)}
                aria-label="Dönem tipi"
              >
                {(Object.keys(PERIOD_TYPE_LABELS) as PeriodType[]).map((key) => (
                  <option key={key} value={key}>
                    {PERIOD_TYPE_LABELS[key]}
                  </option>
                ))}
              </select>
              <PeriodPicker
                type={type}
                anchor={anchor}
                endDate={endDate}
                onAnchor={setAnchor}
                onEndDate={setEndDate}
              />
              {type === "CUSTOM" && (
                <input
                  className={cn(inputClass, "w-44")}
                  placeholder="Ad (isteğe bağlı)"
                  maxLength={120}
                  value={customName}
                  onChange={(event) => setCustomName(event.target.value)}
                  aria-label="Dönem adı"
                />
              )}
              <Button disabled={busy !== null} onClick={create}>
                <CalendarPlus /> Dönem aç
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {PERIOD_TYPE_HINTS[type]}. Aylık hedefler dönemin uzunluğuna göre oranlanır.
            </p>
          </div>
        )}
      </div>

      {periods.length === 0 ? (
        <p className="text-sm text-muted-foreground">Henüz dönem yok.</p>
      ) : (
        <ul className="divide-y">
          {periods.map((period) => (
            <li key={period.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {period.name}
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {period.typeLabel}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDay(period.startDate)} – {formatDay(period.endDate)} · {periodLength(period)} ·{" "}
                  {PERIOD_STATUS_LABELS[period.status]}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {flags.canManage && period.status === "OPEN" && (
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => generate(period)}>
                    <Play /> Formları oluştur
                  </Button>
                )}
                {flags.canLock && period.status === "OPEN" && (
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setConfirm({ period, status: "CLOSED" })}>
                    <Square /> Dönemi kapat
                  </Button>
                )}
                {flags.canLock && period.status === "CLOSED" && (
                  <>
                    <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirm({ period, status: "OPEN" })}>
                      <LockOpen /> Yeniden aç
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setConfirm({ period, status: "LOCKED" })}>
                      <Lock /> Kilitle
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirm !== null}
        tone={confirm?.status === "LOCKED" ? "danger" : "default"}
        title={
          confirm
            ? `${confirm.period.name}: ${
                { OPEN: "yeniden açılsın mı?", CLOSED: "kapatılsın mı?", LOCKED: "kilitlensin mi?" }[confirm.status]
              }`
            : ""
        }
        confirmLabel={confirm ? { OPEN: "Yeniden aç", CLOSED: "Kapat", LOCKED: "Kilitle" }[confirm.status] : ""}
        onConfirm={() => {
          if (confirm) void setStatus(confirm.period, confirm.status);
          setConfirm(null);
        }}
        onCancel={() => setConfirm(null)}
      >
        {confirm ? confirmText[confirm.status] : null}
      </ConfirmDialog>
    </div>
  );
}

const WEIGHT_FIELDS: { key: keyof PerformanceSettings; label: string }[] = [
  { key: "kpiWeight", label: "İş hedefleri (rapor, ziyaret, teklif)" },
  { key: "managerWeight", label: "Yönetici" },
  { key: "peerWeight", label: "Departmanlar arası" },
  { key: "selfWeight", label: "Öz değerlendirme" },
  { key: "punctualityWeight", label: "Dakiklik (geç kalma)" },
];

const emptyCompetency: CompetencyInput = {
  name: "",
  description: null,
  forManager: true,
  forPeer: false,
  forSelf: true,
  forDepartment: false,
  forLeader: false,
  weight: 0,
};

function SettingsCard({ notify, onChanged }: { notify: Notify; onChanged: () => void }) {
  const [settings, setSettings] = useState<PerformanceSettings | null>(null);
  const [competencies, setCompetencies] = useState<CompetencyConfig[]>([]);
  const [autoSources, setAutoSources] = useState<AutoSource[]>([]);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ id: number | null; value: CompetencyInput } | null>(null);

  const load = useCallback(() => {
    fetchPerformanceConfiguration()
      .then((data) => {
        setSettings(data.settings);
        setCompetencies(data.competencies);
        setAutoSources(data.autoSources ?? []);
      })
      .catch((reason) => notify("error", message(reason, "Ayarlar alınamadı.")));
  }, [notify]);

  useEffect(load, [load]);

  if (!settings) return <div className={cardClass}>Ayarlar yükleniyor…</div>;

  const managerWeightTotal = competencies
    .filter((item) => item.isActive && item.forManager)
    .reduce((sum, item) => sum + item.weight, 0);
  const leaderWeightTotal = competencies
    .filter((item) => item.isActive && item.forLeader)
    .reduce((sum, item) => sum + item.weight, 0);

  const total =
    settings.kpiWeight +
    settings.managerWeight +
    settings.peerWeight +
    settings.selfWeight +
    settings.punctualityWeight;

  const saveSettings = async () => {
    setSaving(true);
    try {
      const {
        kpiWeight,
        managerWeight,
        peerWeight,
        selfWeight,
        punctualityWeight,
        latePenaltyPerDay,
        visitTargetMonthly,
        offerTargetMonthly,
        trialMode,
        targetScore,
        selfReviewEnabled,
        peerMinCount,
        periodType,
      } = settings;
      setSettings(
        await updatePerformanceSettings({
          kpiWeight,
          managerWeight,
          peerWeight,
          selfWeight,
          punctualityWeight,
          latePenaltyPerDay,
          visitTargetMonthly,
          offerTargetMonthly,
          trialMode,
          targetScore,
          selfReviewEnabled,
          peerMinCount,
          periodType,
        }),
      );
      notify("success", "Karne ayarları kaydedildi.");
      onChanged();
    } catch (reason) {
      notify("error", message(reason, "Kaydedilemedi."));
    } finally {
      setSaving(false);
    }
  };

  const saveCompetency = async () => {
    if (!editing) return;
    try {
      if (editing.id === null) await createCompetency(editing.value);
      else await updateCompetency(editing.id, editing.value);
      notify("success", "Yetkinlik kaydedildi.", "Değişiklik yeni açılan ve henüz doldurulmamış formlara yansır.");
      setEditing(null);
      load();
    } catch (reason) {
      notify("error", message(reason, "Yetkinlik kaydedilemedi."));
    }
  };

  const toggleActive = async (item: CompetencyConfig) => {
    try {
      await updateCompetency(item.id, { isActive: !item.isActive });
      load();
    } catch (reason) {
      notify("error", message(reason, "Değiştirilemedi."));
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className={cardClass}>
        <h2 className="text-base font-semibold">Karne ayarları</h2>
        <p className="mb-4 text-xs text-muted-foreground">
          Genel puan bu ağırlıklarla hesaplanır. Verisi olmayan bileşen hesaba katılmaz; kalanlar oranlanır.
        </p>
        <div className="space-y-3">
          {WEIGHT_FIELDS.map((field) => (
            <label key={field.key} className="flex items-center justify-between gap-3 text-sm">
              {field.label}
              <span className="flex items-center gap-1">
                <span className="text-muted-foreground">%</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className={cn(inputClass, "w-20 text-right")}
                  value={settings[field.key] as number}
                  onChange={(event) =>
                    setSettings({ ...settings, [field.key]: Number(event.target.value) })
                  }
                />
              </span>
            </label>
          ))}
          <p className={cn("text-right text-xs", total === 100 ? "text-muted-foreground" : "font-medium text-red-600")}>
            Toplam %{total} {total !== 100 && "(100 olmalı)"}
          </p>
          <div className="space-y-3 border-t pt-3">
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Varsayılan dönem tipi
                <span className="block text-xs text-muted-foreground">
                  “Dönem aç”ta seçili gelir; her dönemde değiştirilebilir
                </span>
              </span>
              <select
                className={inputClass}
                value={settings.periodType}
                onChange={(event) => setSettings({ ...settings, periodType: event.target.value as PeriodType })}
              >
                {(Object.keys(PERIOD_TYPE_LABELS) as PeriodType[]).map((key) => (
                  <option key={key} value={key}>
                    {PERIOD_TYPE_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="space-y-3 border-t pt-3">
            <p className="text-xs text-muted-foreground">
              İş hedefleri: günlük rapor herkese; ziyaret ve teklif yalnızca Müşteri Ziyaret Raporum / Teklifler izni
              olanlara uygulanır. Hedefler aylık girilir; dönemin uzunluğuna göre oranlanır (3 aylık dönemde 3 katı,
              haftalıkta yaklaşık dörtte biri) ve kişinin izinli günleri düşülür.
            </p>
            <label className="flex items-center justify-between gap-3 text-sm">
              Aylık müşteri ziyareti hedefi
              <input
                type="number"
                min={1}
                max={1000}
                className={cn(inputClass, "w-20 text-right")}
                value={settings.visitTargetMonthly}
                onChange={(event) => setSettings({ ...settings, visitTargetMonthly: Number(event.target.value) })}
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              Aylık teklif hedefi
              <input
                type="number"
                min={1}
                max={1000}
                className={cn(inputClass, "w-20 text-right")}
                value={settings.offerTargetMonthly}
                onChange={(event) => setSettings({ ...settings, offerTargetMonthly: Number(event.target.value) })}
              />
            </label>
          </div>
          <div className="space-y-3 border-t pt-3">
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Geç kalınan her gün için kesinti
                <span className="block text-xs text-muted-foreground">
                  Dakiklik puanı = 100 − geç gün × kesinti. ÇSYS&apos;deki geç kalma kuralı (5 dk tolerans) kullanılır.
                </span>
              </span>
              <input
                type="number"
                min={0}
                max={100}
                className={cn(inputClass, "w-20 text-right")}
                value={settings.latePenaltyPerDay}
                onChange={(event) => setSettings({ ...settings, latePenaltyPerDay: Number(event.target.value) })}
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              Hedef genel puan
              <input
                type="number"
                min={0}
                max={100}
                className={cn(inputClass, "w-20 text-right")}
                value={settings.targetScore}
                onChange={(event) => setSettings({ ...settings, targetScore: Number(event.target.value) })}
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Departmanlar arası puan için en az
                <span className="block text-xs text-muted-foreground">Gizlilik: daha az değerlendirme gelirse gösterilmez</span>
              </span>
              <input
                type="number"
                min={1}
                max={10}
                className={cn(inputClass, "w-20 text-right")}
                value={settings.peerMinCount}
                onChange={(event) => setSettings({ ...settings, peerMinCount: Number(event.target.value) })}
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Oturma dönemi
                <span className="block text-xs text-muted-foreground">
                  Ekranlarda “puanlar prim veya maaşa bağlanmaz” uyarısı görünür (ilk 3 ay önerilir)
                </span>
              </span>
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-600"
                checked={settings.trialMode}
                onChange={(event) => setSettings({ ...settings, trialMode: event.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              Dönem başında herkese öz değerlendirme aç
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-600"
                checked={settings.selfReviewEnabled}
                onChange={(event) => setSettings({ ...settings, selfReviewEnabled: event.target.checked })}
              />
            </label>
          </div>
          <div className="flex justify-end pt-1">
            <Button disabled={saving || total !== 100} onClick={saveSettings}>
              <Save /> Kaydet
            </Button>
          </div>
        </div>
      </div>

      <div className={cardClass}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Kriterler</h2>
            <p className="text-xs text-muted-foreground">
              Yönetici ve öz değerlendirmede ortak KPI&apos;lar 0-100 puanlanır ve ağırlıklarıyla toplanır.
              Departmanlar arası ve departman formlarında maddeler 1-5 puanlanır.
            </p>
            <p
              className={cn(
                "mt-1 text-xs font-medium",
                managerWeightTotal === 100 ? "text-muted-foreground" : "text-red-600",
              )}
            >
              Ortak KPI ağırlıkları toplamı: %{managerWeightTotal}
              {managerWeightTotal !== 100 && " (100 olmalı)"}
            </p>
            <p
              className={cn(
                "text-xs font-medium",
                leaderWeightTotal === 100 ? "text-muted-foreground" : "text-red-600",
              )}
            >
              Yönetici KPI ağırlıkları toplamı: %{leaderWeightTotal}
              {leaderWeightTotal !== 100 && " (100 olmalı)"} · ekip yöneticileri bunlarla değerlendirilir
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setEditing({ id: null, value: emptyCompetency })}>
            <Plus /> Ekle
          </Button>
        </div>

        {editing && (
          <div className="mb-4 space-y-2 rounded-lg border bg-muted/30 p-3">
            <input
              className={cn(inputClass, "w-full")}
              placeholder="Yetkinlik adı"
              value={editing.value.name}
              onChange={(event) => setEditing({ ...editing, value: { ...editing.value, name: event.target.value } })}
            />
            <input
              className={cn(inputClass, "w-full")}
              placeholder="Kısa açıklama (formda görünür)"
              value={editing.value.description ?? ""}
              onChange={(event) =>
                setEditing({ ...editing, value: { ...editing.value, description: event.target.value } })
              }
            />
            <div className="flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["forManager", "Yönetici formu"],
                  ["forPeer", "Departmanlar arası"],
                  ["forSelf", "Öz değerlendirme"],
                  ["forDepartment", "Departman puanlama"],
                  ["forLeader", "Yönetici KPI'sı"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-teal-600"
                    checked={editing.value[key]}
                    onChange={(event) =>
                      setEditing({ ...editing, value: { ...editing.value, [key]: event.target.checked } })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            {(editing.value.forManager || editing.value.forLeader) && (
              <label className="flex flex-wrap items-center gap-2 text-sm">
                Otomatik kaynak
                <select
                  className={cn(inputClass, "min-w-0 flex-1")}
                  value={editing.value.systemHint ?? ""}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      value: { ...editing.value, systemHint: event.target.value || null },
                    })
                  }
                >
                  <option value="">Yok: yönetici puanlar</option>
                  {autoSources
                    .filter((source) => (editing.value.forLeader ? true : source.scope === "EMPLOYEE"))
                    .map((source) => (
                      <option key={source.key} value={source.key}>
                        {source.label}
                        {source.scope === "LEADER" ? " (ekip)" : ""}
                      </option>
                    ))}
                </select>
                <span className="w-full text-xs text-muted-foreground">
                  Seçilirse kriter sistemden puanlanır; yönetici formunda bu puan dolu gelir, değiştirilirse gerekçe istenir.
                </span>
              </label>
            )}
            {(editing.value.forManager || editing.value.forSelf || editing.value.forLeader) && (
              <label className="flex items-center gap-2 text-sm">
                {editing.value.forLeader ? "Yönetici KPI ağırlığı %" : "Ortak KPI ağırlığı %"}
                <input
                  type="number"
                  min={0}
                  max={100}
                  className={cn(inputClass, "w-20 text-right")}
                  value={editing.value.weight}
                  onChange={(event) =>
                    setEditing({ ...editing, value: { ...editing.value, weight: Number(event.target.value) } })
                  }
                />
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                Vazgeç
              </Button>
              <Button size="sm" disabled={!editing.value.name.trim()} onClick={saveCompetency}>
                Kaydet
              </Button>
            </div>
          </div>
        )}

        <ul className="divide-y">
          {competencies.map((item) => (
            <li key={item.id} className={cn("flex items-center gap-3 py-2.5", !item.isActive && "opacity-50")}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {item.name}
                  {(item.forManager || item.forLeader) && item.weight > 0 && (
                    <span className="ml-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300">%{item.weight}</span>
                  )}
                </p>
                {item.description && <p className="text-xs text-muted-foreground">{item.description}</p>}
                <p className="flex flex-wrap gap-1 pt-0.5">
                  {item.forManager && <Tag>Ortak KPI · Yönetici</Tag>}
                  {item.forPeer && <Tag>Departmanlar arası</Tag>}
                  {item.forSelf && <Tag>Öz</Tag>}
                  {item.forDepartment && <Tag>Departman</Tag>}
                  {item.forLeader && <Tag>Yönetici KPI</Tag>}
                  {item.systemHint && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                      Sistem: {autoSources.find((source) => source.key === item.systemHint)?.label ?? item.systemHint}
                    </span>
                  )}
                  {!item.isActive && <Tag>Pasif</Tag>}
                </p>
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Düzenle"
                onClick={() =>
                  setEditing({
                    id: item.id,
                    value: {
                      name: item.name,
                      description: item.description,
                      forManager: item.forManager,
                      forPeer: item.forPeer,
                      forSelf: item.forSelf,
                      forDepartment: item.forDepartment,
                      forLeader: item.forLeader,
                      weight: item.weight,
                      systemHint: item.systemHint ?? null,
                    },
                  })
                }
              >
                <Pencil />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => toggleActive(item)}>
                {item.isActive ? "Pasife al" : "Etkinleştir"}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
      {children}
    </span>
  );
}
