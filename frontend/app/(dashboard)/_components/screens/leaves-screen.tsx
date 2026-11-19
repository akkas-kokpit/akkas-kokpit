"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  BellRing,
  Check,
  ChevronDown,
  Clock3,
  FileWarning,
  Hourglass,
  Paperclip,
  X,
} from "lucide-react";

import { LeaveDialog } from "@/app/(dashboard)/_components/leave-dialog";
import { LeaveFiles } from "@/app/(dashboard)/_components/leave-files";
import { ExcuseBalanceList, LeaveLedger } from "./people/person-card/leave-section";
import { Button } from "@/components/ui/button";
import {
  cancelLeave,
  fetchMyLeaves,
  LEAVES_CHANGED_EVENT,
  LEAVES_SEEN_EVENT,
  annualDeductionNote,
  leaveStatusText,
  leaveDateRange,
  leaveDuration,
  leaveTypeLabel,
  leaveTypeFullLabel,
  missingDocument,
  requestLeave,
  uploadLeaveAttachment,
  type LeaveListItem,
  type LeaveStatus,
  type MyLeaves,
} from "@/lib/my-teams";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";

/* ---------- Yardımcılar ---------- */

const STATUS_STYLES: Record<LeaveStatus, string> = {
  PENDING: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  MANAGER_APPROVED: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  APPROVED: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  REJECTED: "bg-destructive/10 text-destructive",
  CANCELLED: "bg-secondary text-muted-foreground",
};

type ListFilter = "all" | "waiting" | "approved" | "closed";

const LIST_FILTERS: { value: ListFilter; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "waiting", label: "Bekleyen" },
  { value: "approved", label: "Onaylanan" },
  { value: "closed", label: "Reddedilen / iptal" },
];

function isWaiting(status: LeaveStatus) {
  return status === "PENDING" || status === "MANAGER_APPROVED";
}

function matchesFilter(leave: LeaveListItem, filter: ListFilter) {
  if (filter === "waiting") return isWaiting(leave.status);
  if (filter === "approved") return leave.status === "APPROVED";
  if (filter === "closed")
    return leave.status === "REJECTED" || leave.status === "CANCELLED";
  return true;
}

function dateParts(date: string) {
  const value = new Date(`${date}T12:00:00`);
  return {
    day: value.getDate(),
    month: value.toLocaleDateString("tr-TR", { month: "short" }),
    weekday: value.toLocaleDateString("tr-TR", { weekday: "short" }),
  };
}

/* ---------- Sayfa ---------- */

/**
 * İzinler sayfası.
 * - Herkes: özet kartları, kendi izinleri (onay adımlarıyla), izin talebi
 * - Yönetici / son onay yetkisi olan: ayrıca onay bekleyenler ve ekip izinleri
 */
export function LeavesScreen() {
  const [cancelTarget, setCancelTarget] = useState<LeaveListItem | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancelLock = useRef(false);
  const listRef = useRef<HTMLElement>(null);

  /** Özet kartına basınca listeyi o duruma süz ve listeye kaydır (tekrar basınca kaldır) */
  function showFilter(next: ListFilter) {
    setFilter((current) => (current === next ? "all" : next));
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const [data, setData] = useState<MyLeaves | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [filter, setFilter] = useState<ListFilter>("all");

  const load = useCallback(async () => {
    try {
      setData(await fetchMyLeaves());
      setError(null);
      // Sayfa açılınca sonuçlar görüldü sayılır: menüdeki bildirim kalkar
      window.dispatchEvent(new Event(LEAVES_SEEN_EVENT));
    } catch (err) {
      setError(err instanceof Error ? err.message : "İzinler yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(LEAVES_CHANGED_EVENT, reload);
    return () => window.removeEventListener(LEAVES_CHANGED_EVENT, reload);
  }, [load]);

  /** Doktor raporunu sonradan yükle */
  async function uploadReport(leave: LeaveListItem, file: File) {
    if (file.size > 10 * 1024 * 1024) {
      setError("Dosya 10 MB'tan büyük olamaz.");
      return;
    }
    try {
      await uploadLeaveAttachment(leave.id, file);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rapor yüklenemedi.");
    }
  }

  function handleCancel(leave: LeaveListItem) {
    setCancelError(null);
    setCancelTarget(leave);
  }

  function closeCancelDialog() {
    if (cancelLock.current) return;
    setCancelTarget(null);
    setCancelError(null);
  }

  async function confirmCancel() {
    if (!cancelTarget || cancelLock.current) return;

    cancelLock.current = true;
    setIsCancelling(true);
    setCancelError(null);

    try {
      await cancelLeave(cancelTarget.id);
      setCancelTarget(null);
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : "İzin talebi iptal edilemedi.",
      );
    } finally {
      cancelLock.current = false;
      setIsCancelling(false);
    }
  }

  const leaves = data?.leaves ?? [];
  const waitingCount = leaves.filter((leave) => isWaiting(leave.status)).length;
  const nextLeave = data
    ? [...leaves]
      .filter(
        (leave) => leave.status === "APPROVED" && leave.endDate >= data.today,
      )
      .sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
    : undefined;
  const visible = leaves.filter((leave) => matchesFilter(leave, filter));

  return (
    <div className="flex flex-col gap-6">
      <ConfirmDialog
        open={cancelTarget !== null}
        title="İzin talebini iptal et"
        confirmLabel="Talebi iptal et"
        cancelLabel="Vazgeç"
        busyLabel="İptal ediliyor…"
        isBusy={isCancelling}
        onCancel={closeCancelDialog}
        onConfirm={() => void confirmCancel()}
      >
        <p>
          {cancelTarget && leaveDateRange(cancelTarget)} tarihli izin
          talebinizi iptal etmek istiyor musunuz?
        </p>

        <p className="mt-2">
          Kayıt silinmez, “İptal edildi” olarak saklanır.
        </p>

        {cancelError && (
          <p role="alert" className="mt-3 text-destructive">
            {cancelError}
          </p>
        )}
      </ConfirmDialog>
      {/* Başlık */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            İzinlerim
          </h1>
          <p className="text-sm text-muted-foreground">
            İzin talebini gönder, onay durumunu buradan takip et.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setIsDialogOpen(true)}
          disabled={!data}
          className="gap-2"
        >
          <CalendarPlus className="size-4" aria-hidden />
          İzin talep et
        </Button>
      </header>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {/* Bildirim: yeni sonuçlanan izinler */}
      {leaves.some((leave) => leave.isNew) && (
        <section
          aria-label="Yeni bildirimler"
          className="flex flex-col gap-1.5 rounded-2xl border border-teal-500/40 bg-teal-500/[0.06] px-4 py-3"
        >
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <BellRing className="size-4 text-teal-600" aria-hidden />
            Yeni bildirim
          </h2>
          <ul className="flex flex-col gap-1 text-sm">
            {leaves
              .filter((leave) => leave.isNew)
              .map((leave) => (
                <li key={leave.id} className="flex flex-wrap items-center gap-x-2">
                  {leave.status === "APPROVED" ? (
                    <Check className="size-4 text-emerald-600" aria-hidden />
                  ) : (
                    <X className="size-4 text-destructive" aria-hidden />
                  )}
                  <span>
                    <span className="font-medium">
                      {leaveDateRange(leave)} · {leaveTypeLabel(leave.type)}
                    </span>{" "}
                    {leave.status === "APPROVED"
                      ? "izin talebin onaylandı."
                      : leave.status === "REJECTED"
                        ? "izin talebin reddedildi."
                        : "iznin iptal edildi."}
                  </span>
                  {leave.decidedBy && (
                    <span className="text-xs text-muted-foreground">
                      ({leave.decidedBy.fullName})
                    </span>
                  )}
                  {leave.status === "REJECTED" && leave.decisionNote && (
                    <span className="text-xs text-destructive">
                      Neden: {leave.decisionNote}
                    </span>
                  )}
                </li>
              ))}
          </ul>
        </section>
      )}

      {/* Özet kartları */}
      <section aria-label="Özet" className="grid gap-3 sm:grid-cols-3">
        <StatCard
          active={filter === "approved"}
          onClick={() => showFilter("approved")}
          icon={CalendarCheck}
          tone="teal"
          label="Kalan yıllık izin"
          value={
            !data
              ? "…"
              : data.balance.remaining === null
                ? "—"
                : `${data.balance.remaining.toLocaleString("tr-TR")} gün`
          }
          hint={annualHint(data)}
        />
        <StatCard
          active={filter === "waiting"}
          onClick={() => showFilter("waiting")}
          icon={Hourglass}
          tone="amber"
          label="Onay bekleyen talebim"
          value={data ? String(waitingCount) : "…"}
          hint={waitingCount > 0 ? "Onay bekliyor" : "Bekleyen talep yok"}
        />
        <StatCard
          active={filter === "approved"}
          onClick={() => showFilter("approved")}
          icon={CalendarClock}
          tone="sky"
          label="Sıradaki iznim"
          value={nextLeave ? leaveDateRange(nextLeave) : "—"}
          hint={
            nextLeave
              ? `${leaveTypeLabel(nextLeave.type)} · ${leaveDuration(nextLeave)}`
              : "Planlı izin yok"
          }
        />
      </section>

      {/* Mazeret izni haklarım */}
      {data && data.excuseBalances.length > 0 && (
        <details className="group rounded-2xl border border-border bg-card p-4 sm:p-5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <span className="flex flex-col gap-0.5">
              <span className="text-base font-semibold">Mazeret izni haklarım</span>
              <span className="text-xs text-muted-foreground">
                Evlilik, vefat, babalık, evlat edinme ve engelli / süreğen hastalıklı çocuk
                izinlerinde kalan hakkın (ücretli, yıllık izinden düşmez)
              </span>
            </span>
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden
            />
          </summary>
          <div className="mt-3">
            <ExcuseBalanceList items={data.excuseBalances} />
          </div>
        </details>
      )}

      {/* Kalan iznim nasıl hesaplandı: hareket dökümü */}
      {data && data.ledger.length > 0 && (
        <details className="group rounded-2xl border border-border bg-card p-4 sm:p-5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <span className="flex flex-col gap-0.5">
              <span className="text-base font-semibold">Kalan iznim nasıl hesaplandı?</span>
              <span className="text-xs text-muted-foreground">
                Devir, yıldönümünde eklenen haklar ve düşülen izinler: ne zaman, neden, kaç gün
              </span>
            </span>
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden
            />
          </summary>
          <div className="mt-3">
            <LeaveLedger data={data} />
          </div>
        </details>
      )}

      {/* İzinlerim */}
      <section
        ref={listRef}
        className="flex scroll-mt-4 flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">İzinlerim</h2>
          <div
            role="tablist"
            aria-label="İzin durumu"
            className="flex flex-wrap gap-1 rounded-lg bg-secondary/60 p-1"
          >
            {LIST_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={filter === item.value}
                onClick={() => setFilter(item.value)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  filter === item.value
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {data && visible.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
            <CalendarPlus className="size-8 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">
              {leaves.length === 0
                ? "Henüz izin kaydın yok."
                : "Bu süzgece uyan izin yok."}
            </p>
            {leaves.length === 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsDialogOpen(true)}
                className="mt-1"
              >
                İlk izin talebini gönder
              </Button>
            )}
          </div>
        )}

        {visible.length > 0 && (
          <ul className="flex flex-col gap-2">
            {visible.map((leave) => (
              <LeaveRow
                key={leave.id}
                leave={leave}
                onCancel={() => void handleCancel(leave)}
                onUpload={(file) => void uploadReport(leave, file)}
              />
            ))}
          </ul>
        )}
      </section>


      {isDialogOpen && data && (
        <LeaveDialog
          title="İzin talep et"
          defaultDate={data.today}
          submitLabel="Talep gönder"
          info="Talebin yöneticine gider; yöneticin onaylayınca izin kesinleşir."
          advanceNotice
          annualRemaining={data.balance.available ?? data.balance.remaining}
          excuseBalances={data.excuseBalances}
          onClose={() => setIsDialogOpen(false)}
          onSubmit={async (input, file) => {
            const created = await requestLeave(input);
            setIsDialogOpen(false);
            setFilter("all");
            if (file) {
              try {
                await uploadLeaveAttachment(created.id, file);
              } catch (err) {
                setError(
                  `İzin talebin gönderildi ama belge yüklenemedi: ${
                    err instanceof Error ? err.message : "bilinmeyen hata"
                  }`,
                );
              }
            }
          }}
        />
      )}
    </div>
  );
}
/** Yıllık izin kartının alt satırı: hak / kullanılan / bekleyen */
function annualHint(data: MyLeaves | null): string {
  if (!data) return "";
  const balance = data.balance;
  if (balance.opening) {
    const days = (value: number) => value.toLocaleString("tr-TR");
    return (
      `Devir ${days(balance.opening.days)}` +
      (balance.entitled ? ` + Hak ${days(balance.entitled)}` : "") +
      ` · Kullanılan ${days(balance.used)}` +
      (balance.pending > 0 ? ` · Bekleyen ${days(balance.pending)}` : "") +
      (balance.planned > 0 ? ` · Planlanan ${days(balance.planned)}` : "")
    );
  }
  if (!balance.opening) {
    return "Kalan iznin henüz İK tarafından girilmedi";
  }
  if (!balance.startDate) {
    return "İşe başlama tarihin kişi kartına girilmemiş";
  }
  if (balance.entitled === 0) {
    const anniversary = new Date(`${balance.periodEnd}T12:00:00`);
    anniversary.setDate(anniversary.getDate() + 1);
    return `1. yılını ${anniversary.toLocaleDateString("tr-TR")} tarihinde doldurunca başlar`;
  }
  const format = (value: number) => value.toLocaleString("tr-TR");
  return (
    `Hak ${format(balance.entitled ?? 0)} · Kullanılan ${format(balance.used)}` +
    (balance.pending > 0 ? ` · Bekleyen ${format(balance.pending)}` : "") +
    (balance.planned > 0 ? ` · Planlanan ${format(balance.planned)}` : "")
  );
}

/* ---------- Parçalar ---------- */

const TONES = {
  teal: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  sky: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
} as const;

function StatCard({
  icon: Icon,
  tone,
  label,
  value,
  hint,
  active = false,
  onClick,
}: {
  icon: typeof CalendarCheck;
  tone: keyof typeof TONES;
  label: string;
  value: string;
  hint: string;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex items-start gap-3 rounded-2xl border bg-card p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        active ? "border-teal-500 ring-1 ring-teal-500/40" : "border-border",
      )}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-xl",
          TONES[tone],
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <span className="truncate text-xl font-semibold tabular-nums">{value}</span>
        <span className="truncate text-xs text-muted-foreground">{hint}</span>
      </div>
    </button>
  );
}

const DEDUCTION_TONES = {
  done: "text-teal-700 dark:text-teal-300",
  planned: "text-muted-foreground",
  check: "text-amber-700 dark:text-amber-300",
  returned: "text-sky-700 dark:text-sky-300",
} as const;

/** Yıllık izinden ne zaman ve neden düşüldü (ya da ne zaman düşülecek) */
function DeductionNote({ leave }: { leave: LeaveListItem }) {
  const note = annualDeductionNote(leave);
  if (!note) return null;
  return <span className={cn("mt-0.5 text-xs", DEDUCTION_TONES[note.tone])}>{note.text}</span>;
}

function LeaveRow({
  leave,
  onCancel,
  onUpload,
}: {
  leave: LeaveListItem;
  onCancel: () => void;
  /** Doktor raporunu sonradan yüklemek için */
  onUpload: (file: File) => void;
}) {
  const start = dateParts(leave.startDate);
  const muted = leave.status === "CANCELLED" || leave.status === "REJECTED";

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border p-3 sm:p-4",
        muted && "opacity-70",
      )}
    >
      {/* Tarih kutusu */}
      <div className="flex w-14 shrink-0 flex-col items-center rounded-lg bg-secondary/70 py-1.5 leading-tight">
        <span className="text-[11px] font-medium uppercase text-muted-foreground">
          {start.month}
        </span>
        <span className="text-xl font-semibold tabular-nums">{start.day}</span>
        <span className="text-[11px] text-muted-foreground">{start.weekday}</span>
      </div>

      {/* Bilgi */}
      <div className="flex min-w-[180px] flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{leaveTypeFullLabel(leave)}</span>
          {leave.isNew && (
            <span className="rounded bg-teal-500 px-1.5 text-[11px] font-semibold text-white">
              Yeni
            </span>
          )}
          <span className="rounded bg-secondary px-1.5 text-[11px] font-medium text-muted-foreground">
            {leaveDuration(leave)}
          </span>
          {leave.deductAnnual && (
            <span className="rounded bg-teal-500/10 px-1.5 text-[11px] font-medium text-teal-700 dark:text-teal-300">
              Yıllıktan düşer
            </span>
          )}
          {leave.isDoctorVisit && (
            <span className="rounded bg-sky-500/10 px-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
              Doktor randevusu
            </span>
          )}
        </div>
        <span className="text-sm tabular-nums text-muted-foreground">
          {leaveDateRange(leave)}
          {leave.note && <> · “{leave.note}”</>}
        </span>
        {leave.status === "REJECTED" && leave.decisionNote && (
          <span className="text-xs text-destructive">
            Red nedeni: {leave.decisionNote}
          </span>
        )}
        <DeductionNote leave={leave} />
        <LeaveFiles leave={leave} />
        {missingDocument(leave) && (
          <span className="mt-1 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
              <FileWarning className="size-3" aria-hidden />
              {missingDocument(leave)} bekleniyor
            </span>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-dashed border-border px-2 text-xs font-medium hover:border-ring hover:text-foreground sm:h-7">
              <Paperclip className="size-3.5" aria-hidden />
              {missingDocument(leave) === "Rapor" ? "Raporu yükle" : "Belgeyi yükle"}
              <input
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,image/*"
                className="sr-only"
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = "";
                  if (picked) onUpload(picked);
                }}
              />
            </label>
          </span>
        )}
      </div>

      {/* Onay adımları */}
      <ApprovalSteps leave={leave} />

      {/* Durum ve işlem */}
      <div className="ml-auto flex items-center gap-2">
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs font-medium",
            STATUS_STYLES[leave.status],
          )}
        >
          {leaveStatusText(leave)}
        </span>
        {isWaiting(leave.status) && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            İptal et
          </button>
        )}
      </div>
    </li>
  );
}

type StepState = "done" | "current" | "upcoming" | "rejected" | "skipped";

/** Talep → Onay (yönetici; yöneticisi olmayanlarda Admin) */
function ApprovalSteps({ leave }: { leave: LeaveListItem }) {
  const { status, managerApprovedBy, decidedBy } = leave;
  const approver = decidedBy?.fullName ?? managerApprovedBy?.fullName;

  const approvalState: StepState =
    status === "APPROVED"
      ? "done"
      : status === "REJECTED"
        ? "rejected"
        : status === "CANCELLED"
          ? "skipped"
          : "current";

  const steps: { label: string; who?: string; state: StepState }[] = [
    { label: "Talep", state: "done" },
    {
      label: status === "MANAGER_APPROVED" ? "Admin onayı" : "Yönetici onayı",
      who:
        approvalState === "done" || approvalState === "rejected"
          ? approver
          : undefined,
      state: approvalState,
    },
  ];

  return (
    <ol className="flex items-center gap-1" aria-label="Onay adımları">
      {steps.map((step, index) => (
        <li key={step.label} className="flex items-center gap-1">
          {index > 0 && (
            <span
              className={cn(
                "h-px w-4 sm:w-6",
                step.state === "done" ? "bg-emerald-500" : "bg-border",
              )}
              aria-hidden
            />
          )}
          <span
            className="flex items-center gap-1.5"
            title={step.who ? `${step.label}: ${step.who}` : step.label}
          >
            <StepDot state={step.state} />
            <span className="flex flex-col leading-tight">
              <span
                className={cn(
                  "text-[11px] font-medium",
                  step.state === "upcoming" || step.state === "skipped"
                    ? "text-muted-foreground"
                    : "text-foreground",
                )}
              >
                {step.label}
              </span>
              {step.who && (
                <span className="max-w-[110px] truncate text-[10px] text-muted-foreground">
                  {step.who}
                </span>
              )}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function StepDot({ state }: { state: StepState }) {
  const base = "flex size-5 shrink-0 items-center justify-center rounded-full";

  if (state === "done") {
    return (
      <span className={cn(base, "bg-emerald-500 text-white")}>
        <Check className="size-3" aria-hidden />
      </span>
    );
  }
  if (state === "current") {
    return (
      <span className={cn(base, "bg-amber-500/20 text-amber-700 dark:text-amber-300")}>
        <Clock3 className="size-3" aria-hidden />
      </span>
    );
  }
  if (state === "rejected") {
    return (
      <span className={cn(base, "bg-destructive text-white")}>
        <X className="size-3" aria-hidden />
      </span>
    );
  }
  return (
    <span
      className={cn(
        base,
        "border border-dashed border-border",
        state === "skipped" && "opacity-50",
      )}
    />
  );
}
