"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import {
  Check,
  CircleAlert,
  CircleCheck,
  FileDown,
  FileText,
  FileUp,
  Lock,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  approveCheckupReport,
  downloadCheckupReportDraft,
  downloadCheckupReportPdf,
  downloadCheckupReportWord,
  fetchCheckupReport,
  uploadCheckupReport,
  reportBadgeOf,
  type CheckupReport,
  type CheckupReportBadge,
  type CheckupReportFile,
} from "@/lib/checkup-reports";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../../_lib/permissions";
import { ConfirmDialog } from "../../confirm-dialog";
import { CheckupCoverLogo } from "./checkup-cover-logo";

// ===============================================================
// Biçimlendirme
// ===============================================================

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDateTime(value: string): string {
  return dateTimeFormatter.format(new Date(value));
}

function personName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`;
}

function fileOrigin(file: CheckupReportFile): string {
  return file.kind === "GENERATED" ? "Sistem oluşturdu" : "Hazırlanıp yüklendi";
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Sekmedeki ve listedeki durum etiketi */
export const REPORT_STATUS = {
  NONE: { label: "Hazırlanıyor", className: "bg-secondary text-muted-foreground" },
  DRAFT: { label: "Onay bekliyor", className: "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300" },
  APPROVED: { label: "Onaylandı", className: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300" },
  OUTDATED: { label: "Güncelleme gerekli", className: "bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300" },
} as const satisfies Record<CheckupReportBadge, { label: string; className: string }>;

export function ReportStatusBadge({
  status,
  className,
}: {
  status: CheckupReportBadge;
  className?: string;
}) {
  const badge = REPORT_STATUS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        badge.className,
        className,
      )}
    >
      {badge.label}
    </span>
  );
}

// ===============================================================
// Adım kartı
// ===============================================================

type StepState = "done" | "active" | "waiting";

function Step({
  number,
  title,
  state,
  children,
}: {
  number: number;
  title: string;
  state: StepState;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={`${number}. adım: ${title}`}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border p-3.5",
        state === "active"
          ? "border-primary ring-1 ring-primary"
          : "border-border",
      )}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
            state === "done" && "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300",
            state === "active" && "bg-primary text-primary-foreground",
            state === "waiting" && "border border-border text-muted-foreground",
          )}
          aria-hidden
        >
          {state === "done" ? <Check className="size-3.5" /> : number}
        </span>
        <h3
          className={cn(
            "text-sm font-semibold",
            state === "waiting" && "text-muted-foreground",
          )}
        >
          {title}
        </h3>
        <span className="sr-only">
          {state === "done" ? "Tamamlandı" : state === "active" ? "Sıradaki adım" : "Bekliyor"}
        </span>
      </div>
      {children}
    </section>
  );
}

function StepText({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <p
      className={cn(
        "text-[13px] leading-relaxed",
        muted ? "text-subtle" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

// ===============================================================
// Panel
// ===============================================================

type Busy = "draft" | "upload" | "approve" | "download" | null;

/**
 * Firma analiz raporu:
 * 1) Raporu hazırla: Word'ü indir (kapak + sabit metin + sonuçlar hazır gelir),
 *    kontrol et, sondaki marka durum bölümünü doldur, tekrar yükle.
 * 2) Onay: yönetici onaylar, rapor PDF olur.
 * Firma sayfasındaki "Analiz raporu" sekmesinde gösterilir.
 */
export function CheckupReportPanel({
  checkupId,
  isDirty,
  onStatusChange,
  onGoToForm,
}: {
  checkupId: number;
  /** Formda kaydedilmemiş değişiklik var mı (Word, kayıtlı bilgilerden hazırlanır) */
  isDirty: boolean;
  /** Sekmedeki durum etiketi için */
  onStatusChange?: (badge: CheckupReportBadge) => void;
  /** "Firma bilgileri" sekmesine geç */
  onGoToForm?: () => void;
}) {
  const user = useSessionUser();
  const canUpload = hasPermission(user, "checkup:report-upload");
  const canApprove = hasPermission(user, "checkup:approve");

  const [report, setReport] = useState<CheckupReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [isApproveOpen, setIsApproveOpen] = useState(false);
  /** Firma adı geçmeyen dosya: kullanıcı "yine de yükle" derse kullanılır */
  const [mismatchFile, setMismatchFile] = useState<{ file: File; message: string } | null>(
    null,
  );

  const fileInput = useRef<HTMLInputElement>(null);

  const applyReport = useCallback(
    (next: CheckupReport) => {
      setReport(next);
      onStatusChange?.(reportBadgeOf(next));
    },
    [onStatusChange],
  );

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      applyReport(await fetchCheckupReport(checkupId));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Rapor bilgisi alınamadı."));
    } finally {
      setIsLoading(false);
    }
  }, [checkupId, applyReport]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  /** Ortak işlem sarmalayıcısı: hata ve "meşgul" durumunu yönetir */
  async function run(kind: Busy, action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, "İşlem tamamlanamadı."));
    } finally {
      setBusy(null);
    }
  }

  const files = report?.files ?? [];
  const latest = files[0] ?? null;
  const approval = report?.approval ?? null;
  const status = report?.status ?? "NONE";
  const isBusy = busy !== null;

  // Adımların durumu. Bilgiler değiştiyse sıradaki iş raporu yeniden hazırlamak.
  const isOutdated = Boolean(report?.isOutdated && latest);
  const step1: StepState = latest && !isOutdated ? "done" : "active";
  const step2: StepState =
    status === "APPROVED" && !isOutdated
      ? "done"
      : latest && !isOutdated
        ? "active"
        : "waiting";

  function upload(file: File, force: boolean) {
    setMismatchFile(null);
    void run("upload", async () => {
      try {
        applyReport(await uploadCheckupReport(checkupId, file, force));
        setNotice("Rapor yüklendi.");
      } catch (err) {
        if (err instanceof ApiError && err.code === "REPORT_COMPANY_MISMATCH") {
          setMismatchFile({ file, message: err.message });
          return;
        }
        throw err;
      }
    });
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // aynı dosya tekrar seçilebilsin
    if (file) upload(file, false);
  }

  function handleApprove() {
    if (!latest) return;
    setIsApproveOpen(false);
    void run("approve", async () => {
      try {
        applyReport(await approveCheckupReport(checkupId, latest.id));
        setNotice("Rapor onaylandı ve PDF hazırlandı.");
      } catch (err) {
        // Bu arada başkası yeni sürüm yüklediyse ekranı güncelle
        if (err instanceof ApiError && err.code === "REPORT_VERSION_CHANGED") {
          await load();
        }
        throw err;
      }
    });
  }

  const downloadDraft = () =>
    void run("draft", async () => {
      const brand = await downloadCheckupReportDraft(checkupId);
      if (brand === "carried") {
        setNotice(
          "Güncel bilgilerle yeni Word indirildi. Marka durum bölümü son yüklenen sürümden aktarıldı; kontrol edip yükleyin.",
        );
      } else if (brand === "missing") {
        setError(
          "Güncel bilgilerle yeni Word indirildi, ancak marka durum bölümü son sürümden aktarılamadı. Bölümü son yüklenen sürümden kopyalayın.",
        );
      }
    });
  const downloadWord = (file: CheckupReportFile) =>
    void run("download", () => downloadCheckupReportWord(checkupId, file));
  const downloadPdf = () => void run("download", () => downloadCheckupReportPdf(checkupId));

  if (isLoading && !report) {
    return (
      <p className="rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        Rapor bilgisi yükleniyor...
      </p>
    );
  }

  const uploadButton = canUpload && (
    <>
      <Button
        type="button"
        variant={step1 === "active" ? "default" : "outline"}
        size="sm"
        disabled={isBusy}
        onClick={() => fileInput.current?.click()}
        className="h-9 gap-1.5"
      >
        <FileUp aria-hidden />
        {busy === "upload"
          ? "Yükleniyor..."
          : latest
            ? "Yeniden yükle"
            : "Hazırlanan raporu yükle"}
      </Button>
      <input
        ref={fileInput}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={handleFileChange}
      />
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      {isDirty && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-300">
          <span className="flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            Firma bilgilerinde kaydedilmemiş değişiklikler var. Word raporu kayıtlı
            bilgilerden hazırlanır.
          </span>
          {onGoToForm && (
            <Button type="button" variant="outline" size="sm" onClick={onGoToForm}>
              Firma bilgilerine dön
            </Button>
          )}
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-sm text-red-700 dark:text-red-300"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {notice && !error && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-300"
        >
          <CircleCheck className="size-4 shrink-0" aria-hidden />
          {notice}
        </p>
      )}

      {/* Firma bilgileri son yüklemeden sonra değişti */}
      {isOutdated && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 px-4 py-3">
          <div className="flex items-start gap-2.5 text-sm text-orange-900 dark:text-orange-300">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Firma bilgileri son rapor yüklendikten sonra değişti. Raporu güncel
              bilgilerle yeniden hazırlayın; marka durum bölümü son sürümden aktarılır.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={isBusy}
            onClick={downloadDraft}
            className="h-9 gap-1.5"
          >
            <FileText aria-hidden />
            {busy === "draft" ? "Hazırlanıyor..." : "Güncel bilgilerle yeniden hazırla"}
          </Button>
        </div>
      )}

      {/* Onaylandı: PDF en üstte */}
      {status === "APPROVED" && approval && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3">
          <div className="flex items-center gap-3">
            <CircleCheck className="size-6 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden />
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">Rapor onaylandı</span>
              <span className="text-xs text-emerald-700 dark:text-emerald-300">
                {personName(approval.approvedBy)} · {formatDateTime(approval.approvedAt)}
              </span>
            </div>
          </div>
          <Button
            type="button"
            disabled={isBusy}
            onClick={downloadPdf}
            className="h-10 gap-1.5"
          >
            <FileDown aria-hidden />
            PDF&apos;i indir
          </Button>
        </div>
      )}

      {/* Kapaktaki firma logosu: Word indirilmeden önce yüklenir */}
      <CheckupCoverLogo
        checkupId={checkupId}
        logo={report?.coverLogo ?? null}
        canEdit={canUpload || canApprove}
        disabled={isBusy}
        onChange={(next, message) => {
          applyReport(next);
          setError(null);
          setNotice(message);
        }}
        onError={(message) => {
          setNotice(null);
          setError(message);
        }}
      />

      {/* Adımlar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-3 md:grid-cols-2 md:p-4">
        {/* 1. Marka ekle ve yükle */}
        <Step number={1} title="Raporu hazırla" state={step1}>
          {latest ? (
            <StepText>
              Yüklendi: {formatDateTime(latest.createdAt)} · {personName(latest.createdBy)}
            </StepText>
          ) : (
            <StepText>
              Word raporunu indirin, kontrol edip marka durum bölümünü doldurun ve
              yükleyin.
            </StepText>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
            {latest ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => downloadWord(latest)}
                className="h-9 gap-1.5"
              >
                <FileDown aria-hidden />
                Yükleneni indir
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={downloadDraft}
                className="h-9 gap-1.5"
              >
                <FileText aria-hidden />
                {busy === "draft" ? "Hazırlanıyor..." : "Word raporunu indir"}
              </Button>
            )}
            {uploadButton}
            {!latest && !canUpload && (
              <span className="flex items-center gap-1.5 text-xs text-subtle">
                <Lock className="size-3.5" aria-hidden />
                Yükleme yetkiniz yok
              </span>
            )}
          </div>
          {latest && (
            <button
              type="button"
              onClick={downloadDraft}
              disabled={isBusy}
              className="self-start text-xs text-primary hover:underline disabled:opacity-50"
            >
              {busy === "draft"
                ? "Hazırlanıyor..."
                : "Güncel bilgilerle yeniden hazırla (marka bölümü aktarılır)"}
            </button>
          )}
        </Step>

        {/* 2. Onay */}
        <Step number={2} title="Onay" state={step2}>
          {status === "APPROVED" && approval ? (
            <StepText>
              Onaylandı: {formatDateTime(approval.approvedAt)} ·{" "}
              {personName(approval.approvedBy)}. Değişiklik gerekirse yeni sürüm yükleyip
              tekrar onaya gönderebilirsiniz.
            </StepText>
          ) : (
            <>
              <StepText muted={step2 === "waiting"}>
                {!latest
                  ? "Rapor yüklenince onaylanabilir."
                  : isOutdated
                    ? "Firma bilgileri değiştiği için bu sürüm onaylanamaz. Raporu yeniden hazırlayıp yükleyin."
                    : canApprove
                    ? "Onaylanınca rapor PDF olur."
                    : "Yönetici onayı bekleniyor. Onaylanınca PDF burada indirilebilir."}
              </StepText>
              {approval && (
                <StepText muted>
                  Önceki onaylı rapor ({formatDateTime(approval.approvedAt)}) yeni sürüm
                  onaylanana kadar geçerli.
                </StepText>
              )}
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                {latest && canApprove && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBusy || isOutdated}
                    onClick={() => setIsApproveOpen(true)}
                    className="h-9 gap-1.5"
                  >
                    <CircleCheck aria-hidden />
                    {busy === "approve" ? "PDF hazırlanıyor..." : "Onayla"}
                  </Button>
                )}
                {latest && !canApprove && (
                  <span className="flex items-center gap-1.5 text-xs text-subtle">
                    <Lock className="size-3.5" aria-hidden />
                    Onay yetkiniz yok
                  </span>
                )}
                {approval && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={downloadPdf}
                    className="h-9 gap-1.5"
                  >
                    <FileDown aria-hidden />
                    Önceki PDF
                  </Button>
                )}
              </div>
            </>
          )}
        </Step>
      </div>

      {/* Sürüm geçmişi */}
      {files.length > 0 && (
        <section className="rounded-xl border border-border bg-card">
          <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">
            Sürüm geçmişi
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-subtle">
                  <th scope="col" className="w-12 px-4 py-2.5 font-medium">#</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Sürüm</th>
                  <th scope="col" className="w-[150px] px-4 py-2.5 font-medium">Tarih</th>
                  <th scope="col" className="w-[160px] px-4 py-2.5 font-medium">Kişi</th>
                  <th scope="col" className="w-[90px] px-4 py-2.5 font-medium">
                    <span className="sr-only">İndir</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {files.map((file, index) => (
                  <tr key={file.id} className="border-t border-secondary">
                    <td className="px-4 py-2.5 tabular-nums text-muted-foreground">
                      {files.length - index}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{fileOrigin(file)}</span>
                        {index === 0 && (
                          <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            Güncel
                          </span>
                        )}
                        {approval?.sourceFileId === file.id && (
                          <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            Onaylanan
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                      {formatDateTime(file.createdAt)}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {personName(file.createdBy)}
                    </td>
                    <td className="px-4 py-1.5 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => downloadWord(file)}
                        aria-label={`${files.length - index}. sürümü indir`}
                        className="gap-1"
                      >
                        <FileDown aria-hidden />
                        İndir
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={isApproveOpen && latest !== null}
        tone="default"
        title="Raporu onayla"
        confirmLabel="Onayla ve PDF oluştur"
        onConfirm={handleApprove}
        onCancel={() => setIsApproveOpen(false)}
      >
        {latest && (
          <>
            <strong className="font-semibold text-foreground">
              {formatDateTime(latest.createdAt)}
            </strong>{" "}
            tarihinde {personName(latest.createdBy)} tarafından yüklenen son sürüm
            PDF&apos;e çevrilecek.
            {isOutdated && (
              <span className="mt-2 block font-medium text-orange-800 dark:text-orange-300">
                Dikkat: firma bilgileri bu sürüm yüklendikten sonra değişti. Değişiklikler
                bu raporda yer almıyor.
              </span>
            )}
          </>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={mismatchFile !== null}
        tone="default"
        title="Dosya bu firmaya ait olmayabilir"
        confirmLabel="Yine de yükle"
        onConfirm={() => mismatchFile && upload(mismatchFile.file, true)}
        onCancel={() => setMismatchFile(null)}
      >
        {mismatchFile?.message} Doğru dosyayı seçtiğinizden eminseniz yine de
        yükleyebilirsiniz.
      </ConfirmDialog>
    </div>
  );
}
