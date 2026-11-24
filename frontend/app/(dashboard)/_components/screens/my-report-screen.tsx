"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ArrowLeft, CircleAlert, CircleCheck, Flag, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  formatDayLong,
  formatTime,
  relativeDayLabel,
} from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import {
  ATTACHMENT_MAX_COUNT,
  deleteReportAttachment,
  entriesToHtml,
  fetchMyRecentReports,
  fetchMyReport,
  fetchRecipientOptions,
  htmlToPlainText,
  mergeReportAutoContent,
  saveMyReport,
  submitMyReport,
  uploadReportAttachment,
  type DailyReport,
  type MyReportDay,
  type MyReportSummary,
  type PersonItem,
} from "@/lib/work-reports";

import { RecentReports } from "./my-report/recent-reports";
import { RecipientPicker } from "./my-report/recipient-picker";
import {
  AttachButton,
  ReportAttachments,
  useAttachmentUploader,
} from "./my-report/report-attachments";
import { ReportContent, ReportEditor } from "./my-report/report-editor";
import { ReportDrawer, SentReports } from "./my-report/sent-reports";

const TITLE_MAX = 120;

/** O gün en son gönderilen raporun saati */
function lastSentAt(day: MyReportDay): string | null {
  return day.sent.reduce<string | null>(
    (latest, report) =>
      report.submittedAt && (!latest || report.submittedAt > latest)
        ? report.submittedAt
        : latest,
    null,
  );
}

/**
 * Rapora otomatik eklenecek, henüz raporlanmamış içerik: o gün rapor
 * gönderildiyse yalnızca son rapordan sonra girilen kayıtlar, ziyaretler
 * ve teklifler (aynı şey iki rapora girmesin).
 */
function autoContent(day: MyReportDay, html: string): string {
  const since = lastSentAt(day);
  const entries = (day.entries ?? []).filter(
    (entry) => !since || entry.createdAt > since,
  );
  const visits = (day.salesVisits ?? []).filter(
    (visit) => !since || visit.createdAt > since,
  );
  const offers = (day.offers ?? []).filter(
    (offer) => !since || offer.createdAt > since,
  );
  return mergeReportAutoContent(html, entries, visits, offers);
}

const fieldClass =
  "w-full rounded-xl border border-input bg-background px-4 py-3 text-base leading-relaxed outline-none placeholder:text-subtle focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 sm:text-[15px]";

export function MyReportScreen() {
  const [day, setDay] = useState<MyReportDay | null>(null);
  const [recent, setRecent] = useState<MyReportSummary[]>([]);
  const [options, setOptions] = useState<PersonItem[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [recipients, setRecipients] = useState<PersonItem[]>([]);
  /** "Önemli" işareti (e-postadaki "Yüksek önem" gibi) */
  const [isImportant, setIsImportant] = useState(false);
  const [isSuggested, setIsSuggested] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [pending, setPending] = useState<"save" | "submit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Az önce gönderilen raporun başlığı (yeşil bilgi notu için) */
  const [justSent, setJustSent] = useState<string | null>(null);
  /** Gönderimden sonra editörü sıfırlamak için artırılır */
  const [composeKey, setComposeKey] = useState(0);
  /** Sağdaki listeden açılan rapor (ayrıntı paneli için) */
  const [openReport, setOpenReport] = useState<DailyReport | null>(null);
  const closeReport = useCallback(() => setOpenReport(null), []);
  const requestRef = useRef(0);

  const loadRecent = useCallback(async () => {
    try {
      setRecent(await fetchMyRecentReports());
    } catch {
      // Liste yüklenemese de rapor yazılabilir.
    }
  }, []);

  const loadOptions = useCallback(async () => {
    try {
      setOptions(await fetchRecipientOptions());
    } catch {
      // Kişi listesi yüklenemezse seçim kutusu boş görünür, hata ekranı açılmaz.
    }
  }, []);

  const load = useCallback(async (date?: string) => {
    const requestId = ++requestRef.current;
    setIsLoading(true);

    try {
      const result = await fetchMyReport(date);

      // Kullanıcı hızlıca başka bir güne geçtiyse eski cevabı yok say.
      if (requestId !== requestRef.current) return;

      setDay(result);
      setTitle(result.draft?.title ?? "");
      // Kaydedilmiş taslak varsa o gelir. Yazılabilir bir günde, metinde henüz
      // geçmeyen müşteri ziyaretleri madde madde eklenir (değiştirilebilir).
      const savedBody = result.draft?.body ?? "";
      setBody(result.isLocked ? savedBody : autoContent(result, savedBody));
      setRecipients(result.draft?.recipients ?? result.suggestedRecipients);
      setIsImportant(result.draft?.isImportant ?? false);
      setIsSuggested(!result.draft && result.suggestedRecipients.length > 0);
      setIsDirty(false);
      setError(null);
    } catch (err) {
      if (requestId === requestRef.current) {
        setError(err instanceof Error ? err.message : "Rapor yüklenemedi.");
      }
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, []);

  // Açık olan gün (sayfa başka sayfadan dönüldüğünde durumunu koruyor)
  const dayRef = useRef<MyReportDay | null>(null);
  useEffect(() => {
    dayRef.current = day;
  }, [day]);

  /**
   * Yeni girilen günlük kayıtları ve müşteri ziyaretlerini, yazılan metni
   * bozmadan rapora ekler. Başka sayfadan / sekmeden dönüldüğünde çalışır.
   */
  const refreshVisits = useCallback(async () => {
    const current = dayRef.current;
    if (!current || current.isLocked) return;

    try {
      const fresh = await fetchMyReport(current.date);
      if (dayRef.current?.date !== fresh.date) return;

      setDay((existing) =>
        existing
          ? {
              ...existing,
              salesVisits: fresh.salesVisits,
              offers: fresh.offers,
              entries: fresh.entries,
              sent: fresh.sent,
            }
          : existing,
      );
      setBody((text) => autoContent(fresh, text));
    } catch {
      // Yenilenemezse ekrandaki rapor olduğu gibi kalır.
    }
  }, []);

  useEffect(() => {
    // İlk açılışta gün yüklenir. Başka sayfadan dönüldüğünde (durum korunuyor)
    // yazılanlar silinmez, yalnızca yeni ziyaretler eklenir.
    if (dayRef.current) {
      void refreshVisits();
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void load();
    }
    void loadRecent();
    void loadOptions();
  }, [load, loadRecent, loadOptions, refreshVisits]);

  // Başka sekmede ziyaret girip bu sekmeye dönülünce de güncellensin
  useEffect(() => {
    function onFocus() {
      void refreshVisits();
    }
    function onVisible() {
      if (document.visibilityState === "visible") void refreshVisits();
    }
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshVisits]);

  const draft = day?.draft ?? null;
  const attachments = draft?.attachments ?? [];

  async function uploadFile(file: File) {
    if (!day) return;
    const updated = await uploadReportAttachment(day.date, file);
    setDay((current) => (current ? { ...current, draft: updated } : current));
    setJustSent(null);
    void loadRecent();
  }

  const uploader = useAttachmentUploader(attachments.length, uploadFile);

  if (!day) {
    if (error) {
      return (
        <div className="flex flex-col items-start gap-4 rounded-2xl border border-warning-border bg-warning-muted p-6 text-warning">
          <p className="flex items-start gap-2.5">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </p>
          <Button variant="outline" onClick={() => void load()}>
            Tekrar dene
          </Button>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-5" aria-busy="true">
        <div className="h-[88px] rounded-2xl bg-card motion-safe:animate-pulse" />
        <div className="h-[420px] rounded-2xl bg-card motion-safe:animate-pulse" />
      </div>
    );
  }

  const isToday = day.date === day.today;
  const relative = relativeDayLabel(day.date, day.today);
  const sentCount = day.sent.length;
  const trimmedTitle = title.trim();
  const bodyText = htmlToPlainText(body).trim();
  const isTooLong = title.length > TITLE_MAX;
  const hasContent = trimmedTitle.length > 0 && bodyText.length > 0;
  const hasRecipients = recipients.length > 0;

  const canSave =
    !day.isLocked &&
    !pending &&
    !isTooLong &&
    isDirty &&
    (trimmedTitle.length > 0 || bodyText.length > 0);
  const canSubmit = !day.isLocked && !pending && !isTooLong && hasContent;

  function markEdited() {
    setIsDirty(true);
    setJustSent(null);
  }

  function openDate(date: string) {
    if (!day || date === day.date) return;

    if (
      isDirty &&
      !window.confirm(
        "Kaydedilmemiş değişikliklerin var. Bu günden çıkarsan kaybolacak. Devam edilsin mi?",
      )
    ) {
      return;
    }

    if (!window.matchMedia("(min-width: 1024px)").matches) {
      scrollPageToTop();
    }

    setJustSent(null);
    void load(date);
  }

  /** Sağdaki "Son raporların" listesinden tıklanan raporu panelde açar. */
  async function openRecent(date: string, id: number) {
    if (!day) return;

    // Bugünün taslağı zaten yazma alanında: oraya kaydır.
    if (day.draft?.id === id && !day.isLocked) {
      scrollPageToTop();
      return;
    }

    const local = day.sent.find((report) => report.id === id);
    if (local) {
      setOpenReport(local);
      return;
    }

    // Başka bir günün raporu: o günü getirip içinden bul.
    try {
      const other = await fetchMyReport(date);
      const found =
        other.sent.find((report) => report.id === id) ??
        (other.draft?.id === id ? other.draft : null);
      if (found) setOpenReport(found);
    } catch {
      setError("Rapor açılamadı. Sayfayı yenileyip tekrar dene.");
    }
  }

  async function run(action: "save" | "submit") {
    if (!day) return;

    setPending(action);
    setError(null);

    try {
      const input = {
        reportDate: day.date,
        title: trimmedTitle,
        body: bodyText.length > 0 ? body : "",
        recipientIds: recipients.map((person) => person.id),
        isImportant,
      };

      if (action === "save") {
        const saved = await saveMyReport(input);
        setDay((current) => (current ? { ...current, draft: saved } : current));
        setRecipients(saved.recipients);
        setIsSuggested(false);
        setIsDirty(false);
      } else {
        await submitMyReport(input);
        // Mail gibi: gönderilen rapor listeye geçer, form yeni rapor için boşalır.
        setTitle("");
        setBody("");
        setComposeKey((key) => key + 1);
        setJustSent(trimmedTitle);
        await load(day.date);
      }

      void loadRecent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rapor kaydedilemedi.");
    } finally {
      setPending(null);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSubmit) void run("submit");
  }

  async function handleDeleteAttachment(id: number) {
    const updated = await deleteReportAttachment(id);
    setDay((current) => (current ? { ...current, draft: updated } : current));
    void loadRecent();
  }

  const sentText =
    sentCount > 0
      ? `${sentCount} rapor gönderildi`
      : day.isLocked
        ? "Rapor gönderilmemiş"
        : "Henüz rapor gönderilmedi";

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Günlük raporum
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span className="font-medium text-foreground capitalize">
              {formatDayLong(day.date)}
            </span>
            {relative && <span>{relative}</span>}
            <span aria-hidden>·</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5",
                sentCount > 0 && "text-emerald-600",
              )}
            >
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  sentCount > 0 ? "bg-emerald-500" : "bg-subtle",
                )}
                aria-hidden
              />
              {sentText}
            </span>
            {draft && (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex items-center gap-1.5 text-warning">
                  <span
                    className="size-2 shrink-0 rounded-full bg-warning"
                    aria-hidden
                  />
                  Taslak · {formatTime(draft.updatedAt)}
                </span>
              </>
            )}
            {isDirty && (
              <span className="text-muted-foreground">
                · kaydedilmemiş değişiklikler var
              </span>
            )}
          </p>
        </div>
        {/* Araç: büyük plaka yerine küçük etiket */}
        {day.vehicle ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[13px] font-semibold text-foreground">
              {day.vehicle.plate}
            </span>
            {day.vehicle.brandModel}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Araç atanmamış</p>
        )}
      </section>

      <div className="flex flex-wrap items-start gap-5">
        <div
          aria-busy={isLoading}
          className={cn(
            "flex min-w-0 flex-[999_1_560px] flex-col gap-4 transition-opacity",
            isLoading && "opacity-60",
          )}
        >
          {!isToday && (
            <button
              type="button"
              onClick={() => openDate(day.today)}
              className="-ml-2 inline-flex h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-9"
            >
              <ArrowLeft className="size-4" aria-hidden />
              Bugüne dön
            </button>
          )}

          {day.isLocked ? (
            <>
              <p className="flex items-start gap-2.5 text-sm text-muted-foreground">
                <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
                Bu günün raporları kilitli. Yalnızca görüntüleyebilirsin.
              </p>

              {draft && (
                <div className="flex flex-col gap-3 rounded-2xl border border-warning-border bg-warning-muted p-4 sm:p-5">
                  <p className="text-[13px] leading-normal text-warning">
                    Bu taslak gönderilmeden kaldı. Kimse göremedi.
                  </p>
                  <h3 className="font-semibold">
                    {draft.title || "Başlıksız"}
                  </h3>
                  <ReportContent key={draft.id} html={draft.body} />
                  <ReportAttachments attachments={draft.attachments} />
                </div>
              )}

              {sentCount === 0 && !draft && (
                <p className="rounded-2xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
                  Bu gün rapor gönderilmemiş.
                </p>
              )}

              <SentReports reports={day.sent} title="O gün gönderdiklerin" />
            </>
          ) : (
            <>
              {justSent && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700"
                >
                  <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>
                    <span className="font-medium">“{justSent}”</span>{" "}
                    gönderildi. Sağdaki “Son raporların” listesinden
                    açabilirsin.
                  </span>
                </div>
              )}

              <form
                key={`${day.date}-${composeKey}`}
                onSubmit={handleSubmit}
                className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5"
              >
                <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <RecipientPicker
                      options={options}
                      value={recipients}
                      onChange={(next) => {
                        setRecipients(next);
                        setIsSuggested(false);
                        markEdited();
                      }}
                    />
                    {isSuggested && (
                      <p className="text-xs text-muted-foreground">
                        Ekip yöneticin ve son raporunu gönderdiğin kişiler seçildi.
                      </p>
                    )}
                  </div>

                  <div className="flex min-w-0 flex-col gap-2">
                    <label
                      htmlFor="report-title"
                      className="text-sm font-medium"
                    >
                      Başlık
                    </label>
                    <input
                      id="report-title"
                      value={title}
                      onChange={(event) => {
                        setTitle(event.target.value);
                        markEdited();
                      }}
                      placeholder="Örneğin: Dudullu ve İMES saha ziyaretleri"
                      aria-invalid={isTooLong}
                      className={fieldClass}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <span id="report-body-label" className="text-sm font-medium">
                    Rapor
                  </span>
                  <ReportEditor
                    id="report-body"
                    labelledBy="report-body-label"
                    value={body}
                    onChange={(html) => {
                      setBody(html);
                      markEdited();
                    }}
                    placeholder="Nereye gittin, neler yaptın, nelerin takip edilmesi gerekiyor?"
                    onFiles={(files) => void uploader.addFiles(files)}
                    toolbarEnd={
                      <AttachButton
                        onFiles={(files) => void uploader.addFiles(files)}
                        busy={uploader.uploadingCount > 0}
                        disabled={attachments.length >= ATTACHMENT_MAX_COUNT}
                      />
                    }
                  />
                  <ReportAttachments
                    attachments={attachments}
                    onDelete={handleDeleteAttachment}
                    uploadingCount={uploader.uploadingCount}
                    error={uploader.error}
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
                  >
                    <CircleAlert
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden
                    />
                    <span>{error}</span>
                  </div>
                )}

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-subtle">
                    {hasContent && !hasRecipients
                      ? "Kimseyi seçmedin. Raporun yalnızca Erkan Bey'e gidecek."
                      : "Gönderilen rapor değiştirilemez. Gün içinde istediğin kadar rapor gönderebilirsin."}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {/* E-postadaki "Yüksek önem" gibi: alanlar raporu bayrakla görür */}
                    <button
                      type="button"
                      aria-pressed={isImportant}
                      onClick={() => {
                        setIsImportant((value) => !value);
                        markEdited();
                      }}
                      title={
                        isImportant
                          ? "Önemli işaretini kaldır"
                          : "Raporu önemli olarak işaretle"
                      }
                      className={cn(
                        "inline-flex h-11 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-10",
                        isImportant
                          ? "border-violet-500/50 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                          : "border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Flag
                        className={cn("size-4", isImportant && "fill-current")}
                        aria-hidden
                      />
                      Önemli
                    </button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!canSave}
                      onClick={() => void run("save")}
                      className="h-11 flex-1 px-5 sm:h-10 sm:flex-none"
                    >
                      {pending === "save"
                        ? "Kaydediliyor..."
                        : "Taslağı kaydet"}
                    </Button>
                    <Button
                      type="submit"
                      disabled={!canSubmit}
                      className="h-11 flex-1 px-5 font-semibold sm:h-10 sm:flex-none"
                    >
                      {pending === "submit" ? "Gönderiliyor..." : "Gönder"}
                    </Button>
                  </div>
                </div>
              </form>
            </>
          )}
        </div>

        <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
          <RecentReports
            reports={recent}
            today={day.today}
            selected={day.date}
            onSelect={(date, id) => void openRecent(date, id)}
          />
        </aside>
      </div>

      <ReportDrawer report={openReport} onClose={closeReport} />
    </div>
  );
}

/** Telefonda pencereyi, geniş ekranda içerik alanını (main) en üste kaydırır. */
function scrollPageToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
}
