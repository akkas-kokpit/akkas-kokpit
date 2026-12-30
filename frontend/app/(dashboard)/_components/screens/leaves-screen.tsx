"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CalendarRange,
  BellRing,
  Check,
  Clock3,
  FileWarning,
  Hourglass,
  Paperclip,
  Undo2,
  X,
} from "lucide-react";

import { LeaveDialog } from "@/app/(dashboard)/_components/leave-dialog";
import { LeaveFiles } from "@/app/(dashboard)/_components/leave-files";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import {
  cancelLeave,
  fetchMyLeaves,
  LEAVES_CHANGED_EVENT,
  LEAVES_SEEN_EVENT,
  annualDeductionNote,
  leaveStatusText,
  leaveDateRange,
  leaveDuration,
  leaveTypeName,
  leaveTypeFullName,
  missingDocument,
  requestLeave,
  returnToWork,
  uploadLeaveAttachment,
  type MyLeaveItem,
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

function matchesFilter(leave: MyLeaveItem, filter: ListFilter) {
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
  const [cancelTarget, setCancelTarget] = useState<MyLeaveItem | null>(null);
  /** "İptal et": talebi ya da başlamamış onaylı izni iptal · "İşe döndüm": erken dönüş */
  const [cancelMode, setCancelMode] = useState<"cancel" | "return">("cancel");
  const [returnDate, setReturnDate] = useState("");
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
  async function uploadReport(leave: MyLeaveItem, file: File) {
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

  function handleCancel(leave: MyLeaveItem) {
    setCancelError(null);
    setCancelMode("cancel");
    setCancelTarget(leave);
  }

  /** İşe erken dönüş: varsayılan dönüş günü bugün */
  function handleReturn(leave: MyLeaveItem) {
    setCancelError(null);
    setCancelMode("return");
    setReturnDate(data?.today ?? "");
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
      if (cancelMode === "return") {
        if (!returnDate) {
          setCancelError("Dönüş tarihini seç.");
          return;
        }
        await returnToWork(cancelTarget.id, returnDate);
      } else {
        await cancelLeave(cancelTarget.id);
      }
      setCancelTarget(null);
    } catch (err) {
      setCancelError(
        err instanceof Error
          ? err.message
          : cancelMode === "return"
            ? "İşe dönüş kaydedilemedi."
            : "İzin iptal edilemedi.",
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
  // En yakın tarih en üstte: önce bugün ve sonrası (yakından uzağa),
  // ardından geçmiş izinler (yeniden eskiye)
  const visible = leaves
    .filter((leave) => matchesFilter(leave, filter))
    .sort((a, b) => {
      const today = data?.today ?? "";
      const aUpcoming = a.endDate >= today;
      const bUpcoming = b.endDate >= today;
      if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
      return aUpcoming
        ? a.startDate.localeCompare(b.startDate)
        : b.startDate.localeCompare(a.startDate);
    });

  return (
    <div className="person-card-scale page-fit flex flex-col gap-4 sm:gap-6 lg:gap-2.5 lg:overflow-y-auto lg:p-px">
      <ConfirmDialog
        open={cancelTarget !== null}
        title={
          cancelMode === "return"
            ? "İşe dönüyorum"
            : cancelTarget?.status === "APPROVED"
              ? "İznini iptal et"
              : "İzin talebini iptal et"
        }
        confirmLabel={
          cancelMode === "return"
            ? "Dönüşü kaydet"
            : cancelTarget?.status === "APPROVED"
              ? "İzni iptal et"
              : "Talebi iptal et"
        }
        cancelLabel="Vazgeç"
        busyLabel={cancelMode === "return" ? "Kaydediliyor…" : "İptal ediliyor…"}
        isBusy={isCancelling}
        onCancel={closeCancelDialog}
        onConfirm={() => void confirmCancel()}
      >
        {cancelMode === "return" && cancelTarget ? (
          <>
            <p>
              {leaveDateRange(cancelTarget)} tarihli izninden hangi gün işe dönüyorsun?
            </p>
            <label className="mt-3 flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">İşe dönüş günü</span>
              <input
                type="date"
                value={returnDate}
                min={data?.today}
                max={cancelTarget.endDate}
                onChange={(event) => setReturnDate(event.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <p className="mt-3">
              {returnDate && returnDate <= cancelTarget.startDate
                ? "İzninin hiçbir günü kullanılmamış olur; izin tamamen iptal edilir."
                : "Bu günden itibaren kalan izin günlerin iptal edilir"}
              {cancelTarget.deductAnnual && " ve yıllık iznine geri eklenir"}.
              {" "}Yöneticine ve İK'ya bildirim gider.
            </p>
          </>
        ) : (
          <>
            <p>
              {cancelTarget && leaveDateRange(cancelTarget)} tarihli{" "}
              {cancelTarget?.status === "APPROVED" ? "iznini" : "izin talebini"} iptal
              etmek istiyor musun?
            </p>

            <p className="mt-2">
              {cancelTarget?.status === "APPROVED"
                ? `Onay gerekmez; yöneticine ve İK'ya bildirim gider.${cancelTarget.deductAnnual ? " Günler yıllık iznine geri eklenir." : ""} `
                : ""}
              Kayıt silinmez, “İptal edildi” olarak saklanır.
            </p>
          </>
        )}

        {cancelError && (
          <p role="alert" className="mt-3 text-destructive">
            {cancelError}
          </p>
        )}
      </ConfirmDialog>
      {/* Başlık */}
      <PageHeader
        compact
        title="İzinlerim"
        description="İzin talebini gönder, onay durumunu buradan takip et."
        actions={
          <Button
            type="button"
            onClick={() => setIsDialogOpen(true)}
            disabled={!data}
            className="gap-2"
          >
            <CalendarPlus className="size-4" aria-hidden />
            İzin talep et
          </Button>
        }
      />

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
            <BellRing className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
            Yeni bildirim
          </h2>
          <ul className="flex flex-col gap-1 text-sm">
            {leaves
              .filter((leave) => leave.isNew)
              .map((leave) => (
                <li key={leave.id} className="flex flex-wrap items-center gap-x-2">
                  {leave.status === "APPROVED" ? (
                    <Check className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  ) : (
                    <X className="size-4 text-destructive" aria-hidden />
                  )}
                  <span>
                    <span className="font-medium">
                      {leaveDateRange(leave)} · {leaveTypeName(leave.type)}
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
      <section
        aria-label="Özet"
        className={cn("grid grid-cols-2 gap-2 sm:gap-3", data?.balance && "sm:grid-cols-3")}
      >
        {/* Kalan izin yalnızca gün bilgisi açıksa (çalışan görmez) */}
        {data?.balance && (
          // Yalnızca bilgi: tıklanınca liste süzülmez (Sıradaki iznim ile aynı
          // süzgeci açıp iki kartı birden seçili gösteriyordu)
          <StatCard
            compact
            icon={CalendarCheck}
            tone="teal"
            label="Kalan yıllık izin"
            value={
              data.balance.remaining === null
                ? "—"
                : `${data.balance.remaining.toLocaleString("tr-TR")} gün`
            }
            hint={annualHint(data)}
          />
        )}
        <StatCard
          active={filter === "waiting"}
          onClick={() => showFilter("waiting")}
          compact
          icon={Hourglass}
          tone="amber"
          label="Onay bekleyen talebim"
          value={data ? String(waitingCount) : "…"}
          hint={waitingCount > 0 ? "Onay bekliyor" : "Bekleyen talep yok"}
        />
        <StatCard
          active={filter === "approved"}
          onClick={() => showFilter("approved")}
          compact
          icon={CalendarClock}
          tone="sky"
          label="Sıradaki iznim"
          className={data?.balance ? "col-span-2 sm:col-span-1" : undefined}
          value={nextLeave ? leaveDateRange(nextLeave) : "—"}
          hint={
            nextLeave
              ? `${leaveTypeName(nextLeave.type)} · ${leaveDuration(nextLeave)}`
              : "Planlı izin yok"
          }
        />
      </section>

      {/* İzinlerim */}
      <section
        ref={listRef}
        className="flex scroll-mt-4 flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 lg:min-h-[240px] lg:gap-2 lg:p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <CalendarRange className="hidden size-4 text-muted-foreground lg:block" aria-hidden />
            İzinlerim
          </h2>
          {data && (
            <span className="hidden text-xs text-muted-foreground tabular-nums lg:block">
              {visible.length} kayıt
            </span>
          )}
          {/* Bilgisayarda süzgeçler İzin Talepleri'ndeki gibi ikinci satırda */}
          <span className="hidden basis-full lg:block" aria-hidden />
          <div
            role="tablist"
            aria-label="İzin durumu"
            className="flex flex-wrap gap-1 rounded-lg bg-secondary/60 p-1 lg:mr-auto"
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
          <LeaveTable
            leaves={visible}
            today={data?.today ?? ""}
            onCancel={(leave) => void handleCancel(leave)}
            onReturn={(leave) => void handleReturn(leave)}
            onUpload={(leave, file) => void uploadReport(leave, file)}
          />
        )}
        {visible.length > 0 && (
          <ul className="flex flex-col gap-2 lg:hidden">
            {visible.map((leave) => (
              <LeaveRow
                key={leave.id}
                leave={leave}
                today={data?.today ?? ""}
                onCancel={() => void handleCancel(leave)}
                onReturn={() => void handleReturn(leave)}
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
          showDays={data.showDays}
          annualRemaining={
            data.balance ? (data.balance.available ?? data.balance.remaining) : null
          }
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
  if (!data?.balance) return "";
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

const DEDUCTION_TONES = {
  done: "text-teal-700 dark:text-teal-300",
  planned: "text-muted-foreground",
  check: "text-amber-700 dark:text-amber-300",
  returned: "text-sky-700 dark:text-sky-300",
} as const;

/** Yıllık izinden ne zaman ve neden düşüldü (ya da ne zaman düşülecek) */
function DeductionNote({ leave }: { leave: MyLeaveItem }) {
  // Gün bilgisi gizliyse (çalışan) yıllık izinden düşüm notu gösterilmez
  if (leave.workDays === null) return null;
  const note = annualDeductionNote({ ...leave, workDays: leave.workDays });
  if (!note) return null;
  return (
    // Bilgisayarda (tabloda) tek satır; tamamı üzerine gelince görünür
    <span
      className={cn("mt-0.5 text-xs lg:mt-0 lg:line-clamp-1", DEDUCTION_TONES[note.tone])}
      title={note.text}
    >
      {note.text}
    </span>
  );
}

/**
 * Çalışanın kendi iznindeki işlem:
 * - "cancel": onay bekleyen talep ya da henüz başlamamış (veya bugünkü tek günlük) onaylı izin
 * - "return": başlamış, bitmemiş tam günlük onaylı izin → işe erken dönüş
 */
function ownLeaveAction(leave: MyLeaveItem, today: string): "cancel" | "return" | null {
  if (isWaiting(leave.status)) return "cancel";
  if (leave.status !== "APPROVED" || !today || leave.realizedAt) return null;
  if (leave.startDate > today) return "cancel";
  if (leave.endDate < today) return null;
  if (leave.startDate === today && leave.endDate === today) return "cancel";
  return leave.period === "FULL_DAY" ? "return" : null;
}

function LeaveRow({
  leave,
  today,
  onCancel,
  onReturn,
  onUpload,
}: {
  leave: MyLeaveItem;
  today: string;
  onCancel: () => void;
  /** Başlamış izinde işe erken dönüş */
  onReturn: () => void;
  /** Doktor raporunu sonradan yüklemek için */
  onUpload: (file: File) => void;
}) {
  const start = dateParts(leave.startDate);
  const muted = leave.status === "CANCELLED" || leave.status === "REJECTED";
  const action = ownLeaveAction(leave, today);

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
          <span className="font-medium">{leaveTypeFullName(leave)}</span>
          {leave.isNew && (
            <span className="rounded bg-teal-500 px-1.5 text-[11px] font-semibold text-white">
              Yeni
            </span>
          )}
          <span className="rounded bg-secondary px-1.5 text-[11px] font-medium text-muted-foreground">
            {leaveDuration(leave)}
          </span>
          {leave.deductAnnual && leave.workDays !== null && (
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
        {leave.originalEndDate && leave.status === "APPROVED" && (
          <span className="text-xs text-muted-foreground">
            İşe erken döndün · izin önceden{" "}
            {leaveDateRange({ ...leave, startDate: leave.originalEndDate, endDate: leave.originalEndDate })}{" "}
            tarihine kadardı
          </span>
        )}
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
            <UploadLabel leave={leave} onUpload={onUpload} />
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
        <RowAction action={action} onCancel={onCancel} onReturn={onReturn} />
      </div>
    </li>
  );
}

/** Beklenen belgeyi (rapor vb.) sonradan yükleme düğmesi */
function UploadLabel({
  leave,
  onUpload,
}: {
  leave: MyLeaveItem;
  onUpload: (file: File) => void;
}) {
  return (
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
  );
}

/** Satırdaki işlem: iptal et ya da işe erken dönüş */
function RowAction({
  action,
  onCancel,
  onReturn,
}: {
  action: "cancel" | "return" | null;
  onCancel: () => void;
  onReturn: () => void;
}) {
  return (
    <>
      {action === "cancel" && (
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          İptal et
        </button>
      )}
      {action === "return" && (
        <button
          type="button"
          onClick={onReturn}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <Undo2 className="size-3.5" aria-hidden />
          İşe döndüm
        </button>
      )}
    </>
  );
}

/** Bilgisayarda izin listesi: İzin Talepleri'ndeki tabloyla aynı görünüm */
function LeaveTable({
  leaves,
  today,
  onCancel,
  onReturn,
  onUpload,
}: {
  leaves: MyLeaveItem[];
  today: string;
  onCancel: (leave: MyLeaveItem) => void;
  onReturn: (leave: MyLeaveItem) => void;
  onUpload: (leave: MyLeaveItem, file: File) => void;
}) {
  return (
    <div className="relative hidden min-h-0 overflow-auto rounded-xl border border-border lg:block">
      <table className="w-full min-w-[760px] text-sm [&_td]:px-3 [&_td]:py-1 [&_th]:px-3 [&_th]:py-1.5 [&_th]:font-medium">
        <thead className="sticky top-0 z-10 bg-secondary text-left text-xs text-muted-foreground">
          <tr>
            <th>Tarih</th>
            <th>Süre</th>
            <th>Tür</th>
            <th>Açıklama</th>
            <th>Durum</th>
            <th>Onaylayan</th>
            <th aria-label="İşlem" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {leaves.map((leave) => {
            const isClosed = leave.status === "CANCELLED" || leave.status === "REJECTED";
            const isToday =
              leave.status === "APPROVED" && leave.startDate <= today && leave.endDate >= today;
            const approver = leave.decidedBy?.fullName ?? leave.managerApprovedBy?.fullName;
            return (
              <tr
                key={leave.id}
                className={cn(
                  "h-[37px] transition-colors hover:bg-secondary/30",
                  isClosed && "opacity-60",
                )}
              >
                <td className="whitespace-nowrap font-medium tabular-nums">
                  {leaveDateRange(leave)}
                  {isToday && (
                    <span className="ml-1.5 rounded-full bg-sky-500/10 px-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                      Bugün
                    </span>
                  )}
                  {leave.isNew && (
                    <span className="ml-1.5 rounded bg-teal-500 px-1.5 text-[11px] font-semibold text-white">
                      Yeni
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap text-muted-foreground tabular-nums">
                  {leaveDuration(leave)}
                </td>
                <td className="whitespace-nowrap">
                  {leaveTypeFullName(leave)}
                  {leave.deductAnnual && leave.workDays !== null && (
                    <span className="ml-1 text-[11px] text-muted-foreground">(yıllık)</span>
                  )}
                  {leave.isDoctorVisit && (
                    <span className="ml-1.5 rounded bg-sky-500/10 px-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                      Doktor randevusu
                    </span>
                  )}
                </td>
                <td className="w-full">
                  <LeaveDetails leave={leave} onUpload={(file) => onUpload(leave, file)} />
                </td>
                <td>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                      STATUS_STYLES[leave.status],
                    )}
                  >
                    {leaveStatusText(leave)}
                  </span>
                </td>
                <td className="text-xs whitespace-nowrap text-muted-foreground">
                  {leave.status === "CANCELLED"
                    ? `İptal: ${leave.decidedBy?.fullName ?? "kendin"}`
                    : isWaiting(leave.status)
                      ? leave.status === "MANAGER_APPROVED"
                        ? "Admin onayı bekleniyor"
                        : "Yönetici onayı bekleniyor"
                      : (approver ?? "—")}
                </td>
                <td className="text-right whitespace-nowrap">
                  <RowAction
                    action={ownLeaveAction(leave, today)}
                    onCancel={() => onCancel(leave)}
                    onReturn={() => onReturn(leave)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Tablodaki "Açıklama": not, red nedeni, erken dönüş, yıllık izin notu ve belgeler */
function LeaveDetails({
  leave,
  onUpload,
}: {
  leave: MyLeaveItem;
  onUpload: (file: File) => void;
}) {
  const missing = missingDocument(leave);
  return (
    <div className="flex min-w-0 flex-col items-start gap-0.5 text-xs text-muted-foreground">
      {leave.note && <span className="break-words">“{leave.note}”</span>}
      {leave.originalEndDate && leave.status === "APPROVED" && (
        <span>
          İşe erken döndün · izin önceden{" "}
          {leaveDateRange({ ...leave, startDate: leave.originalEndDate, endDate: leave.originalEndDate })}{" "}
          tarihine kadardı
        </span>
      )}
      {leave.status === "REJECTED" && leave.decisionNote && (
        <span className="break-words text-destructive">Red nedeni: {leave.decisionNote}</span>
      )}
      <DeductionNote leave={leave} />
      <LeaveFiles leave={leave} compact />
      {missing && (
        <span className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
            <FileWarning className="size-3" aria-hidden />
            {missing} bekleniyor
          </span>
          <UploadLabel leave={leave} onUpload={onUpload} />
        </span>
      )}
    </div>
  );
}

type StepState = "done" | "current" | "upcoming" | "rejected" | "skipped";

/** Talep → Onay (yönetici; yöneticisi olmayanlarda Admin) */
function ApprovalSteps({ leave }: { leave: MyLeaveItem }) {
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
