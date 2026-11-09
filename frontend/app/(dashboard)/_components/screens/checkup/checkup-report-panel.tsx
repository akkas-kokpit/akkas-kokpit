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
  CircleAlert,
  CircleCheck,
  Clock,
  FileDown,
  FileText,
  FileUp,
  RefreshCw,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  approveCheckupReport,
  downloadCheckupReportPdf,
  downloadCheckupReportWord,
  fetchCheckupReport,
  generateCheckupReport,
  uploadCheckupReport,
  type CheckupReport,
  type CheckupReportFile,
} from "@/lib/checkup-reports";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../../_lib/permissions";
import { ConfirmDialog } from "../../confirm-dialog";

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
  return file.kind === "GENERATED" ? "Sistem oluşturdu" : "Düzeltilip yüklendi";
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const STATUS = {
  NONE: {
    label: "Oluşturulmadı",
    icon: FileText,
    className: "bg-secondary text-muted-foreground",
  },
  DRAFT: {
    label: "Onay bekliyor",
    icon: Clock,
    className: "bg-amber-50 text-amber-800",
  },
  APPROVED: {
    label: "Onaylandı",
    icon: CircleCheck,
    className: "bg-emerald-50 text-emerald-700",
  },
} as const;

type Busy = "generate" | "upload" | "approve" | "download" | null;

/**
 * Firma analiz raporu: Word taslağı oluştur → indir, kontrol et, düzelt →
 * düzeltilmiş Word'ü yükle → onayla (PDF'e çevrilir).
 */
export function CheckupReportPanel({
  checkupId,
  isDirty,
}: {
  /** Firma henüz kaydedilmediyse null */
  checkupId: number | null;
  /** Formda kaydedilmemiş değişiklik var mı (rapor kayıtlı bilgilerden oluşur) */
  isDirty: boolean;
}) {
  const user = useSessionUser();
  const canWrite = hasPermission(user, "checkup:manage");
  const canApprove = hasPermission(user, "checkup:approve");

  const [report, setReport] = useState<CheckupReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  // Diyaloglar
  const [isRegenerateOpen, setIsRegenerateOpen] = useState(false);
  const [isApproveOpen, setIsApproveOpen] = useState(false);
  /** Firma adı geçmeyen dosya: kullanıcı "yine de yükle" derse kullanılır */
  const [mismatchFile, setMismatchFile] = useState<{ file: File; message: string } | null>(
    null,
  );

  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async (id: number) => {
    setIsLoading(true);
    try {
      setReport(await fetchCheckupReport(id));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Rapor bilgisi alınamadı."));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (checkupId !== null) void load(checkupId);
  }, [checkupId, load]);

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

  if (checkupId === null) {
    return (
      <PanelFrame status={null}>
        <p className="text-sm text-muted-foreground">
          Rapor, firma bilgileri kaydedildikten sonra oluşturulabilir.
        </p>
      </PanelFrame>
    );
  }

  const id = checkupId;
  const files = report?.files ?? [];
  const latest = files[0] ?? null;
  const approval = report?.approval ?? null;
  const status = report?.status ?? "NONE";

  function handleGenerate() {
    setIsRegenerateOpen(false);
    void run("generate", async () => {
      setReport(await generateCheckupReport(id));
      setNotice("Rapor oluşturuldu. Word dosyasını indirip kontrol edebilirsiniz.");
    });
  }

  function upload(file: File, force: boolean) {
    setMismatchFile(null);
    void run("upload", async () => {
      try {
        setReport(await uploadCheckupReport(id, file, force));
        setNotice("Düzeltilmiş Word dosyası yüklendi.");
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
        setReport(await approveCheckupReport(id, latest.id));
        setNotice("Rapor onaylandı ve PDF'e çevrildi.");
      } catch (err) {
        // Bu arada başkası yeni sürüm yüklediyse ekranı güncelle
        if (err instanceof ApiError && err.code === "REPORT_VERSION_CHANGED") {
          await load(id);
        }
        throw err;
      }
    });
  }

  const isBusy = busy !== null;

  return (
    <PanelFrame status={report ? status : null}>
      {isLoading && !report ? (
        <p className="text-sm text-muted-foreground">Rapor bilgisi yükleniyor...</p>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Geçerli sürüm */}
          {latest ? (
            <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-background px-3 py-2.5">
              <span className="text-xs text-subtle">Son sürüm</span>
              <span className="break-all text-sm font-medium">{latest.fileName}</span>
              <span className="text-xs text-muted-foreground">
                {fileOrigin(latest)} · {formatDateTime(latest.createdAt)} ·{" "}
                {personName(latest.createdBy)}
              </span>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Rapor; kapak, sabit analiz raporu ve formdaki bilgilere göre otomatik
              oluşan sonuçlardan oluşur. Önce Word olarak oluşturulur, kontrol
              edilip onaylandıktan sonra PDF olur.
            </p>
          )}

          {/* Onay bilgisi */}
          {approval && (
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600" aria-hidden />
              <span>
                {status === "APPROVED" ? "Onaylayan" : "Son onaylı rapor"}:{" "}
                {personName(approval.approvedBy)} · {formatDateTime(approval.approvedAt)}
                {status === "DRAFT" &&
                  ". Yeni sürüm onaylanana kadar bu PDF geçerli kalır."}
              </span>
            </p>
          )}

          {/* Yapılacaklar */}
          {status === "DRAFT" && (
            <ol className="list-decimal space-y-0.5 pl-5 text-xs text-muted-foreground">
              <li>Word&apos;ü indirip kontrol edin, gerekirse düzeltin.</li>
              <li>Marka durum raporunu sondaki sarı satırın yerine ekleyin.</li>
              <li>Düzeltilmiş Word&apos;ü yükleyin ve onaylayın.</li>
            </ol>
          )}

          {isDirty && canWrite && (
            <p className="text-xs text-amber-700">
              Formda kaydedilmemiş değişiklikler var. Rapor kayıtlı bilgilerden
              oluşturulur; önce kaydedin.
            </p>
          )}

          {/* Butonlar */}
          <div className="flex flex-wrap gap-2">
            {canWrite && (
              <Button
                type="button"
                variant={latest ? "outline" : "default"}
                disabled={isBusy || isDirty}
                onClick={() => (latest ? setIsRegenerateOpen(true) : handleGenerate())}
                className="h-9 gap-1.5"
              >
                {latest ? <RefreshCw aria-hidden /> : <FileText aria-hidden />}
                {busy === "generate"
                  ? "Oluşturuluyor..."
                  : latest
                    ? "Yeniden oluştur"
                    : "Rapor oluştur"}
              </Button>
            )}

            {latest && (
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() =>
                  void run("download", () => downloadCheckupReportWord(id, latest))
                }
                className="h-9 gap-1.5"
              >
                <FileDown aria-hidden />
                Word&apos;ü indir
              </Button>
            )}

            {latest && canWrite && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => fileInput.current?.click()}
                  className="h-9 gap-1.5"
                >
                  <FileUp aria-hidden />
                  {busy === "upload" ? "Yükleniyor..." : "Düzeltilmiş Word'ü yükle"}
                </Button>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </>
            )}

            {status === "DRAFT" && canApprove && (
              <Button
                type="button"
                disabled={isBusy}
                onClick={() => setIsApproveOpen(true)}
                className="h-9 gap-1.5"
              >
                <CircleCheck aria-hidden />
                {busy === "approve" ? "PDF hazırlanıyor..." : "Onayla"}
              </Button>
            )}

            {approval && (
              <Button
                type="button"
                variant={status === "APPROVED" ? "default" : "outline"}
                disabled={isBusy}
                onClick={() => void run("download", () => downloadCheckupReportPdf(id))}
                className="h-9 gap-1.5"
              >
                <FileDown aria-hidden />
                Onaylı raporu indir (PDF)
              </Button>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="flex items-start gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}
          {notice && !error && (
            <p role="status" className="text-sm text-emerald-700">
              {notice}
            </p>
          )}

          {/* Önceki sürümler */}
          {files.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => setShowHistory((value) => !value)}
                className="self-start text-xs font-medium text-primary hover:underline"
                aria-expanded={showHistory}
              >
                {showHistory ? "Önceki sürümleri gizle" : `Önceki sürümler (${files.length - 1})`}
              </button>
              {showHistory && (
                <ul className="flex flex-col divide-y divide-secondary rounded-lg border border-border">
                  {files.slice(1).map((file) => (
                    <li
                      key={file.id}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-sm" title={file.fileName}>
                          {file.fileName}
                        </span>
                        <span className="text-xs text-subtle">
                          {fileOrigin(file)} · {formatDateTime(file.createdAt)} ·{" "}
                          {personName(file.createdBy)}
                          {approval?.sourceFileId === file.id && " · Onaylanan sürüm"}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() =>
                          void run("download", () => downloadCheckupReportWord(id, file))
                        }
                        aria-label={`${file.fileName} indir`}
                      >
                        <FileDown aria-hidden />
                        İndir
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={isRegenerateOpen}
        tone="default"
        title="Raporu yeniden oluştur"
        confirmLabel="Yeniden oluştur"
        onConfirm={handleGenerate}
        onCancel={() => setIsRegenerateOpen(false)}
      >
        Formdaki güncel bilgilerle yeni bir Word taslağı oluşturulacak. Word&apos;de
        yaptığınız düzeltmeler ve eklediğiniz marka durum raporu yeni taslağa
        aktarılmaz. Eski sürümler &quot;Önceki sürümler&quot; listesinde kalır.
      </ConfirmDialog>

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
            tarihli son sürüm ({fileOrigin(latest).toLocaleLowerCase("tr-TR")})
            PDF&apos;e çevrilecek. Word&apos;de düzeltme yaptıysanız önce
            düzeltilmiş dosyayı yüklediğinizden emin olun.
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
    </PanelFrame>
  );
}

function PanelFrame({
  status,
  children,
}: {
  status: keyof typeof STATUS | null;
  children: ReactNode;
}) {
  const badge = status ? STATUS[status] : null;
  const Icon = badge?.icon;

  return (
    <section
      id="rapor"
      className="flex scroll-mt-28 flex-col gap-3 rounded-xl border border-border bg-card p-3 md:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Firma Analiz Raporu</h2>
        {badge && Icon && (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium",
              badge.className,
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {badge.label}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}
