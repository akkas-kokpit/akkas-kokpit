"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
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

/** Yazmayı bıraktıktan bu kadar sonra taslak kendiliğinden kaydedilir */
const AUTOSAVE_DELAY_MS = 2000;

type AutosaveState = "idle" | "saving" | "saved" | "error";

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
  const refreshRunningRef = useRef(false);
  /** Gönder'e basıldıktan sonra eksik alanların altında uyarı gösterilir */
  const [showErrors, setShowErrors] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  /* ---------- Otomatik taslak ---------- */
  const [autosave, setAutosave] = useState<AutosaveState>("idle");
  /** Her değişiklikte artar; kayıt bitince arada yeni değişiklik olmuş mu anlaşılır */
  const editVersionRef = useRef(0);
  /** Devam eden kayıt (gönderim, bitmesini bekler) */
  const savingRef = useRef<Promise<string | null> | null>(null);
  /** Kayıt fonksiyonunun her zaman en güncel değerleri okuması için */
  const latestRef = useRef({
    day: null as MyReportDay | null,
    title: "",
    body: "",
    recipients: [] as PersonItem[],
    isImportant: false,
    isDirty: false,
  });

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

  useEffect(() => {
    latestRef.current = { day, title, body, recipients, isImportant, isDirty };
  });

  /**
   * Yazılanı taslak olarak hemen kaydeder. Başarılıysa null, değilse hata
   * mesajı döner. Kaydedilecek bir şey yoksa bir şey yapmaz.
   */
  const saveDraftNow = useCallback(
    async (keepalive = false): Promise<string | null> => {
      // Önceki kayıt sürüyorsa önce o bitsin (aynı anda iki taslak oluşmasın).
      // Sekme kapanırken beklenmez, çünkü sayfa o sırada kapanmış olur.
      if (savingRef.current && !keepalive) await savingRef.current;

      const current = latestRef.current;
      const currentDay = current.day;
      if (!currentDay || currentDay.isLocked || !current.isDirty) return null;

      const trimmed = current.title.trim();
      if (trimmed.length > TITLE_MAX) {
        return `Başlık en fazla ${TITLE_MAX} karakter olabilir.`;
      }

      const text = htmlToPlainText(current.body).trim();
      // Boş bir formu taslak olarak kaydetme (ama var olan taslağı boşaltabilsin)
      if (!trimmed && !text && !currentDay.draft) return null;

      const version = editVersionRef.current;
      const date = currentDay.date;
      setAutosave("saving");

      const promise = (async () => {
        try {
          const saved = await saveMyReport(
            {
              reportDate: date,
              title: trimmed,
              body: text.length > 0 ? current.body : "",
              recipientIds: current.recipients.map((person) => person.id),
              isImportant: current.isImportant,
            },
            { keepalive },
          );

          // Bu arada başka bir güne geçildiyse ekrana dokunma
          if (dayRef.current?.date !== date) return null;

          setDay((existing) =>
            existing && existing.date === date
              ? { ...existing, draft: saved }
              : existing,
          );
          // Kayıt sürerken yeni bir şey yazılmadıysa form temiz sayılır
          if (editVersionRef.current === version) {
            setIsDirty(false);
            setIsSuggested(false);
          }
          setAutosave("saved");
          return null;
        } catch (err) {
          setAutosave("error");
          return err instanceof Error ? err.message : "Taslak kaydedilemedi.";
        }
      })();

      savingRef.current = promise;
      const result = await promise;
      if (savingRef.current === promise) savingRef.current = null;
      return result;
    },
    [],
  );

  // Yazmayı bıraktıktan 2 saniye sonra taslağı kaydet
  useEffect(() => {
    if (!isDirty || !day || day.isLocked || pending) return;
    const timer = window.setTimeout(() => {
      void saveDraftNow();
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isDirty, title, body, recipients, isImportant, day, pending, saveDraftNow]);

  // Sekme kapanırken, gizlenirken ya da başka sayfaya geçilirken bekletmeden kaydet
  useEffect(() => {
    function flushOnLeave() {
      if (latestRef.current.isDirty) void saveDraftNow(true);
    }
    function onHidden() {
      if (document.visibilityState === "hidden") flushOnLeave();
    }

    window.addEventListener("pagehide", flushOnLeave);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flushOnLeave);
      document.removeEventListener("visibilitychange", onHidden);
      // Uygulama içinde başka sayfaya geçildi
      if (latestRef.current.isDirty) void saveDraftNow();
    };
  }, [saveDraftNow]);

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
            tesvikNotes: fresh.tesvikNotes,
            sent: fresh.sent,
          }
          : existing,
      );
      setBody((text) => autoContent(fresh, text));
    } catch {
      // Yenilenemezse ekrandaki rapor olduğu gibi kalır.
    }
  }, []);

  const refreshTesvikNotes = useCallback(async () => {
    const current = dayRef.current;

    if (
      !current ||
      current.isLocked ||
      current.date !== current.today ||
      refreshRunningRef.current
    ) {
      return;
    }

    const requestId = requestRef.current;
    refreshRunningRef.current = true;

    try {
      const fresh = await fetchMyReport(current.date);

      if (
        requestRef.current !== requestId ||
        dayRef.current?.date !== fresh.date
      ) {
        return;
      }

      setDay((existing) => {
        if (
          !existing ||
          existing.isLocked ||
          existing.date !== fresh.date
        ) {
          return existing;
        }

        if (
          JSON.stringify(existing.tesvikNotes ?? []) ===
          JSON.stringify(fresh.tesvikNotes ?? [])
        ) {
          return existing;
        }

        return {
          ...existing,
          tesvikNotes: fresh.tesvikNotes ?? [],
        };
      });
    } catch {
      // Bir sonraki kontrolde tekrar denenir.
    } finally {
      refreshRunningRef.current = false;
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
    const tesvikRefreshTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshTesvikNotes();
      }
    }, 3000);

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(tesvikRefreshTimer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshVisits, refreshTesvikNotes]);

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
  const tesvikNotes = day.tesvikNotes ?? [];
  const hasTesvikNotes = tesvikNotes.length > 0;
  const hasContent =
    trimmedTitle.length > 0 &&
    (bodyText.length > 0 || hasTesvikNotes);
  const hasRecipients = recipients.length > 0;

  const canSave =
    !day.isLocked &&
    !pending &&
    !isTooLong &&
    isDirty &&
    (trimmedTitle.length > 0 || bodyText.length > 0);

  // Eksik alan uyarıları: Gönder'e basıldıktan sonra görünür, düzeltildikçe kaybolur.
  // Başlık çok uzunsa uyarı hemen görünür.
  const titleError = isTooLong
    ? `Başlık en fazla ${TITLE_MAX} karakter olabilir (şu an ${title.length}).`
    : showErrors && trimmedTitle.length === 0
      ? "Başlık boş olamaz."
      : null;
  const bodyError =
    showErrors && bodyText.length === 0 && !hasTesvikNotes
      ? "Rapor metnini yazmadan gönderemezsin."
      : null;

  /** İmleci ilk eksik alana götürür. */
  function focusFirstError() {
    if (trimmedTitle.length === 0 || isTooLong) {
      titleRef.current?.focus();
    } else if (bodyText.length === 0 && !hasTesvikNotes) {
      document.getElementById("report-body")?.focus();
    }
  }

  function markEdited() {
    editVersionRef.current += 1;
    setIsDirty(true);
    setJustSent(null);
    if (autosave === "error") setAutosave("idle");
  }

  async function openDate(date: string) {
    if (!day || date === day.date) return;

    // Başka güne geçmeden önce yazılanı taslağa kaydet
    if (isDirty) {
      const saveError = await saveDraftNow();
      if (
        saveError &&
        !window.confirm(
          "Taslak kaydedilemedi. Bu günden çıkarsan son değişikliklerin kaybolacak. Devam edilsin mi?",
        )
      ) {
        return;
      }
    }

    setShowErrors(false);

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

    if (action === "save") {
      setPending("save");
      setError(null);
      const saveError = await saveDraftNow();
      if (saveError) setError(saveError);
      else void loadRecent();
      setPending(null);
      return;
    }

    // Eksik varsa göndermeden alanların altında uyar
    if (!hasContent || isTooLong) {
      setShowErrors(true);
      focusFirstError();
      return;
    }

    setPending("submit");
    setError(null);

    // Süren otomatik kayıt varsa önce bitsin; yoksa gönderilen raporun
    // yanında fazladan bir taslak oluşabilir.
    if (savingRef.current) await savingRef.current;

    try {
      const input = {
        reportDate: day.date,
        title: trimmedTitle,
        body: bodyText.length > 0 ? body : "",
        recipientIds: recipients.map((person) => person.id),
        isImportant,
      };

      await submitMyReport(input);
      // Mail gibi: gönderilen rapor listeye geçer, form yeni rapor için boşalır.
      setShowErrors(false);
      setAutosave("idle");
      setTitle("");
      setBody("");
      setComposeKey((key) => key + 1);
      setJustSent(trimmedTitle);
      await load(day.date);

      void loadRecent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rapor kaydedilemedi.");
    } finally {
      setPending(null);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!day?.isLocked && !pending) void run("submit");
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
                  Taslak kaydedildi · {formatTime(draft.updatedAt)}
                </span>
              </>
            )}
            {!day.isLocked &&
              (autosave === "error" ? (
                <span className="inline-flex items-center gap-1 text-warning">
                  · <CircleAlert className="size-3.5" aria-hidden /> Taslak
                  kaydedilemedi, bağlantını kontrol et
                </span>
              ) : isDirty && isTooLong ? (
                <span className="text-muted-foreground">
                  · kaydedilmemiş değişiklikler var
                </span>
              ) : isDirty || autosave === "saving" ? (
                <span className="text-muted-foreground" aria-live="polite">
                  · kaydediliyor…
                </span>
              ) : null)}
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
              onClick={() => void openDate(day.today)}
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
                      ref={titleRef}
                      id="report-title"
                      value={title}
                      onChange={(event) => {
                        setTitle(event.target.value);
                        markEdited();
                      }}
                      placeholder="Örneğin: Dudullu ve İMES saha ziyaretleri"
                      spellCheck
                      lang="tr"
                      aria-invalid={titleError !== null}
                      aria-describedby={
                        titleError ? "report-title-error" : undefined
                      }
                      className={cn(
                        fieldClass,
                        titleError &&
                        "border-warning focus-visible:border-warning",
                      )}
                    />
                    {titleError && (
                      <FieldError id="report-title-error">
                        {titleError}
                      </FieldError>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <span id="report-body-label" className="text-sm font-medium">
                    Rapor
                  </span>
                  <ReportEditor
                    id="report-body"
                    labelledBy="report-body-label"
                    invalid={bodyError !== null}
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
                  {bodyError && <FieldError>{bodyError}</FieldError>}
                  {hasTesvikNotes && (
                    <section className="mt-2 rounded-xl border border-border bg-background p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold">
                          Teşvik Akkaş - Firma Notları
                        </h3>
                        <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
                          {tesvikNotes.length} firma notu
                        </span>
                      </div>

                      <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed">
                        {tesvikNotes.map((item) => (
                          <li key={item.id} className="whitespace-pre-wrap break-words">
                            <strong>{item.companyName}</strong>
                            {" firmasına ilişkin “"}
                            {item.note}
                            {"” notu düşüldü."}
                            {item.reportDate !== day.date && (
                              <span className="text-muted-foreground">
                                {" ("}
                                {item.reportDate.split("-").reverse().join(".")}
                                {")"}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>

                      <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
                        Bu notlar Teşvik Akkaş üzerinden otomatik
                        alınmaktadır. Rapor gönderildiğinde güncel
                        içerikleri rapora eklenecektir.
                      </p>
                    </section>
                  )}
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
                  <p
                    className={cn(
                      "text-xs text-subtle",
                      showErrors && (titleError || bodyError) && "text-warning",
                    )}
                    aria-live="polite"
                  >
                    {showErrors && (titleError || bodyError)
                      ? "Göndermeden önce kırmızı ile işaretli alanları doldur."
                      : hasContent && !hasRecipients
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
                      disabled={day.isLocked || pending !== null}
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

/** Alanın altındaki kırmızı uyarı */
function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p
      id={id}
      role="alert"
      className="flex items-start gap-1.5 text-[13px] leading-normal text-warning"
    >
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** Telefonda pencereyi, geniş ekranda içerik alanını (main) en üste kaydırır. */
function scrollPageToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
}
