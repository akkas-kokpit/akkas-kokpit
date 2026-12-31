"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Flag,
  Lock,
  Plus,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  formatDayLong,
  formatTime,
  relativeDayLabel,
} from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import {
  ATTACHMENT_MAX_COUNT,
  deleteMyDraft,
  deleteReportAttachment,
  entriesToHtml,
  fetchMyRecentReports,
  fetchMyReport,
  fetchRecipientOptions,
  htmlToPlainText,
  saveMyReport,
  stripAutoSections,
  submitMyReport,
  attachReportImageFromUrl,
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
import { useConfirm } from "../use-confirm";

const TITLE_MAX = 120;

/** Yeni raporun varsayılan başlığı: "30/11/2026 Rapor" */
function defaultTitle(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year} Rapor`;
}

/** Yazmayı bıraktıktan bu kadar sonra taslak kendiliğinden kaydedilir */
const AUTOSAVE_DELAY_MS = 2000;

type AutosaveState = "idle" | "saving" | "saved" | "error";

/**
 * Rapora otomatik eklenecek içerik (günün işleri, müşteri görüşmeleri,
 * teklifler, hukuki dosyalar, Teşvik notları) sunucudan hazır gelir (day.autoHtml). Editöre
 * yazılmaz; gönderimde sunucu raporun sonuna ekler, bu yüzden değiştirilemez.
 */
function hasAutoContent(day: MyReportDay): boolean {
  return htmlToPlainText(day.autoHtml ?? "").trim().length > 0;
}

const fieldClass =
  "w-full rounded-xl border border-input bg-background px-4 py-3 text-base leading-relaxed outline-none placeholder:text-subtle focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 sm:text-[15px] md:text-[13px] lg:rounded-lg lg:px-3 lg:py-1.5";

export function MyReportScreen() {
  const [confirmDialog, ask] = useConfirm();
  const [day, setDay] = useState<MyReportDay | null>(null);
  /** Telefonda "raporun sonuna eklenecek" bölümü kapalı başlar (masaüstünde hep açık) */
  const [isAutoOpen, setIsAutoOpen] = useState(false);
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
  /** Taslak silinince Silinenler listesi yenilensin */
  const [trashVersion, setTrashVersion] = useState(0);
  /** "Sil"e basıldı: sayfa içinde "Silinsin mi?" onayı gösterilir */
  const [confirmDelete, setConfirmDelete] = useState(false);
  const closeReport = useCallback(() => setOpenReport(null), []);
  const requestRef = useRef(0);
  /** Gönder'e basıldıktan sonra eksik alanların altında uyarı gösterilir */
  const [showErrors, setShowErrors] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  /* ---------- Otomatik taslak ---------- */
  const [autosave, setAutosave] = useState<AutosaveState>("idle");
  /** Her değişiklikte artar; kayıt bitince arada yeni değişiklik olmuş mu anlaşılır */
  const editVersionRef = useRef(0);
  /** Devam eden kayıt (gönderim, bitmesini bekler) */
  const savingRef = useRef<Promise<string | null> | null>(null);
  /**
   * Otomatik kaydın açtığı taslağın id'si, ekran yenilenmeden de hemen
   * bilinsin: hemen ardından gelen kayıt / dosya / gönderim aynı taslağı
   * kullanır, ikinci bir taslak ya da rapor açılmaz. slot: hangi açılışa ait.
   */
  const createdDraftRef = useRef<{ slot: number; id: number } | null>(null);
  /** Açık raporun taslak id'si (yeni açılan taslak dahil) */
  const currentDraftId = useCallback(
    (draft: DailyReport | null | undefined): number | undefined => {
      if (draft) return draft.id;
      const created = createdDraftRef.current;
      return created && created.slot === requestRef.current
        ? created.id
        : undefined;
    },
    [],
  );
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

  const load = useCallback(
    async (
      date?: string,
      options: { draftId?: number; fresh?: boolean } = {},
    ) => {
      const requestId = ++requestRef.current;
      setIsLoading(true);
      setConfirmDelete(false);

      try {
        const result = await fetchMyReport(date, options);

        // Kullanıcı hızlıca başka bir güne geçtiyse eski cevabı yok say.
        if (requestId !== requestRef.current) return;

        setDay(result);
        // Tarihli başlık yalnız günün ilk raporuna gelir; sonrakiler boş açılır
        setTitle(
          result.draft
            ? result.draft.title
            : result.isFirstOfDay
              ? defaultTitle(result.date)
              : "",
        );
        // Kaydedilmiş taslak varsa o gelir. Eski taslaklarda editöre yazılmış
        // otomatik bölümler çıkarılır (artık gönderimde sunucu ekliyor; kalırsa
        // raporda iki kez görünür). Temizlenen taslak otomatik kaydedilir.
        const savedBody = result.draft?.body ?? "";
        const cleanBody = result.isLocked
          ? savedBody
          : stripAutoSections(savedBody);
        setBody(cleanBody);
        setRecipients(result.draft?.recipients ?? result.suggestedRecipients);
        setIsImportant(result.draft?.isImportant ?? false);
        setIsSuggested(!result.draft && result.suggestedRecipients.length > 0);
        setIsDirty(cleanBody !== savedBody);
        setError(null);
      } catch (err) {
        if (requestId === requestRef.current) {
          setError(err instanceof Error ? err.message : "Rapor yüklenemedi.");
        }
      } finally {
        if (requestId === requestRef.current) setIsLoading(false);
      }
    },
    [],
  );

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
      // Açık olan rapor (load her açılışta artırır): kayıt sürerken başka
      // taslağa / yeni rapora geçildiyse ekrana dokunulmaz.
      const slot = requestRef.current;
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
              draftId: currentDraftId(currentDay.draft),
            },
            { keepalive },
          );

          // Bu arada başka bir taslağa / güne geçildiyse ekrana dokunma
          if (requestRef.current !== slot) return null;
          createdDraftRef.current = { slot, id: saved.id };

          setDay((existing) =>
            existing ? { ...existing, draft: saved } : existing,
          );
          // Yeni taslak açıldıysa Taslaklar listesinde hemen görünsün
          if (currentDay.draft?.id !== saved.id) void loadRecent();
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
    [loadRecent, currentDraftId],
  );

  // Yazmayı bıraktıktan 2 saniye sonra taslağı kaydet
  useEffect(() => {
    if (!isDirty || !day || day.isLocked || pending) return;
    const timer = window.setTimeout(() => {
      void saveDraftNow();
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [
    isDirty,
    title,
    body,
    recipients,
    isImportant,
    day,
    pending,
    saveDraftNow,
  ]);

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
      const fresh = await fetchMyReport(current.date, {
        draftId: current.draft?.id,
      });
      if (dayRef.current?.date !== fresh.date) return;

      setDay((existing) =>
        existing
          ? {
            ...existing,
            salesVisits: fresh.salesVisits,
            offers: fresh.offers,
            entries: fresh.entries,
            sent: fresh.sent,
            tesvikNotes: fresh.tesvikNotes,
            autoHtml: fresh.autoHtml,
          }
          : existing,
      );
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

  // Bildirimden ya da e-postadan gelindiyse (?tarih=2026-12-28&rapor=12)
  // o rapor, altındaki yazışmayla birlikte açılır
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = Number(params.get("rapor"));
    const date = params.get("tarih") ?? "";
    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;

    // Adres temizlenir: sayfa yenilenince ya da dönülünce panel yeniden açılmasın
    window.history.replaceState(window.history.state, "", window.location.pathname);

    fetchMyReport(date)
      .then((result) => {
        const found = result.sent.find((report) => report.id === id);
        if (found) setOpenReport(found);
        else setError("Rapor bulunamadı.");
      })
      .catch(() => {
        setError("Rapor açılamadı. Sayfayı yenileyip tekrar dene.");
      });
  }, []);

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
    // Süren kayıt yeni taslağı açıyorsa bitsin; dosya aynı taslağa eklensin
    if (savingRef.current) await savingRef.current;
    const current = dayRef.current ?? day;
    const slot = requestRef.current;
    const updated = await uploadReportAttachment(
      current.date,
      file,
      currentDraftId(current.draft),
    );
    if (requestRef.current !== slot) return;
    createdDraftRef.current = { slot, id: updated.id };
    setDay((current) => (current ? { ...current, draft: updated } : current));
    setJustSent(null);
    void loadRecent();
  }

  /** Yapıştırılan resim linki: sunucu indirir, dosya gibi taslağa eklenir */
  async function uploadLink(url: string) {
    if (!day) return;
    if (savingRef.current) await savingRef.current;
    const current = dayRef.current ?? day;
    const slot = requestRef.current;
    const updated = await attachReportImageFromUrl(
      current.date,
      url,
      currentDraftId(current.draft),
    );
    if (requestRef.current !== slot) return;
    createdDraftRef.current = { slot, id: updated.id };
    setDay((current) => (current ? { ...current, draft: updated } : current));
    setJustSent(null);
    void loadRecent();
  }

  const uploader = useAttachmentUploader(
    attachments.length,
    uploadFile,
    uploadLink,
  );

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
  // Geçmiş günün taslağı: silinene kadar açık; gönderilince bugünün raporu olur
  const isPastDraft = !day.isLocked && day.date < day.today;
  const relative = relativeDayLabel(day.date, day.today);
  const sentCount = day.sent.length;
  const trimmedTitle = title.trim();
  const bodyText = htmlToPlainText(body).trim();
  const isTooLong = title.length > TITLE_MAX;
  const autoContentReady = hasAutoContent(day);
  // Otomatik içerik varsa rapor metni yazmadan da gönderilebilir
  const hasBody = bodyText.length > 0 || autoContentReady;
  const hasContent = trimmedTitle.length > 0 && hasBody;
  const hasRecipients = recipients.length > 0;
  /** Seçilmese de raporu her zaman alanlar (Admin) */
  const autoRecipients = day.autoRecipients ?? [];
  // Kimse seçilmediğinde rapor yalnızca otomatik alıcılara gider; bu zaten
  // etikette yazdığı için ayrıca uyarı gösterilmez. Otomatik alıcı da yoksa
  // (ör. Erkan Bey kendi raporunu yazarken) rapor kimseye gitmeyeceği için uyarılır.
  const goesToNobody =
    hasContent && !hasRecipients && autoRecipients.length === 0;

  // Eksik alan uyarıları: Gönder'e basıldıktan sonra görünür, düzeltildikçe kaybolur.
  // Başlık çok uzunsa uyarı hemen görünür.
  const titleError = isTooLong
    ? `Başlık en fazla ${TITLE_MAX} karakter olabilir (şu an ${title.length}).`
    : showErrors && trimmedTitle.length === 0
      ? "Başlık boş olamaz."
      : null;
  const bodyError =
    showErrors && !hasBody ? "Rapor metnini yazmadan gönderemezsin." : null;

  /** İmleci ilk eksik alana götürür. */
  function focusFirstError() {
    if (trimmedTitle.length === 0 || isTooLong) {
      titleRef.current?.focus();
    } else if (!hasBody) {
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
        !(await ask({
          title: "Taslak kaydedilemedi",
          body: "Bu günden çıkarsan son değişikliklerin kaybolacak. Devam edilsin mi?",
          confirmLabel: "Devam et",
          tone: "danger",
        }))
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

    // Taslak salt okunur açılmaz: yazma alanında açılır, mail gibi
    // istenen zaman düzenlenip gönderilebilir.
    if (
      recent.some((report) => report.id === id && report.status === "DRAFT")
    ) {
      await openDraft(id);
      return;
    }

    // Başka bir günün raporu: o günü getirip içinden bul.
    try {
      const other = await fetchMyReport(date);
      if (other.draft?.id === id) {
        await openDraft(id);
        return;
      }
      const found = other.sent.find((report) => report.id === id);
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
        // Gönderimden hemen önce otomatik kayıt taslak açtıysa o taslak gider
        draftId: currentDraftId(dayRef.current?.draft ?? day.draft),
      };

      await submitMyReport(input);
      // Mail gibi: gönderilen rapor listeye geçer, form yeni rapor için boşalır.
      setShowErrors(false);
      setAutosave("idle");
      setTitle("");
      setBody("");
      setComposeKey((key) => key + 1);
      setJustSent(trimmedTitle);
      // Mail gibi: gönderince boş yeni rapor açılır (diğer taslaklar Taslaklar'da)
      await load(undefined, { fresh: true });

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

  async function handleDeleteDraft() {
    if (!day || !day.draft || pending) return;
    setConfirmDelete(false);
    // Mail gibi: taslak Silinenler'e gider, oradan geri alınabilir
    setPending("save");
    setError(null);
    try {
      if (savingRef.current) await savingRef.current;
      await deleteMyDraft(day.draft.id);
      setShowErrors(false);
      setAutosave("idle");
      setJustSent(null);
      setComposeKey((key) => key + 1);
      await load(undefined, { fresh: true });
      void loadRecent();
      setTrashVersion((version) => version + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Taslak silinemedi.");
    } finally {
      setPending(null);
    }
  }

  /** Silinenler'den geri alınan taslak açılır */
  async function handleRestored(id: number) {
    void loadRecent();
    await openDraft(id);
  }

  /** Bir taslağı açar (birden fazla taslak olabilir) */
  async function openDraft(id: number) {
    if (!day) return;
    if (day.draft?.id === id && !day.isLocked) {
      scrollPageToTop();
      return;
    }
    if (!(await leaveCurrent())) return;
    setJustSent(null);
    void load(undefined, { draftId: id });
  }

  /** Mail gibi "Yeni rapor": açık taslak kaydedilir, boş form açılır */
  async function openNew() {
    if (!day || pending) return;
    const onToday = day.date === day.today && !day.isLocked;
    // Zaten boş yeni rapordaysa yapacak bir şey yok (ekran oynamasın)
    if (onToday && !day.draft && !isDirty) {
      titleRef.current?.focus();
      return;
    }
    if (!(await leaveCurrent())) return;
    setJustSent(null);
    setConfirmDelete(false);
    // Bırakılan taslak Taslaklar'da güncel başlığıyla görünsün
    void loadRecent();

    if (onToday) {
      // Bugündeyken sunucuyu beklemeden formu boşalt: sayfa yeniden
      // yüklenmez, ekran gidip gelmez. Bugünün gönderilenleri ve otomatik
      // içeriği aynı kalır. Süren kayıt eski taslağa yazılsın, forma değil.
      requestRef.current += 1;
      setDay((current) =>
        current
          ? {
            ...current,
            draft: null,
            suggestedRecipients: [],
            isFirstOfDay: false,
          }
          : current,
      );
      setTitle("");
      setBody("");
      setRecipients([]);
      setIsImportant(false);
      setIsSuggested(false);
      setIsDirty(false);
      setAutosave("idle");
      setComposeKey((key) => key + 1);
      return;
    }

    // Başka günden: bugünün boş raporu yüklenir
    setComposeKey((key) => key + 1);
    void load(undefined, { fresh: true });
  }

  /** Başka rapora geçmeden önce yazılanı kaydeder; kaydedilemezse sorar */
  async function leaveCurrent(): Promise<boolean> {
    if (isDirty) {
      const saveError = await saveDraftNow();
      if (
        saveError &&
        !(await ask({
          title: "Taslak kaydedilemedi",
          body: "Bu rapordan çıkarsan son değişikliklerin kaybolacak. Devam edilsin mi?",
          confirmLabel: "Devam et",
          tone: "danger",
        }))
      ) {
        return false;
      }
    }
    setShowErrors(false);
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      scrollPageToTop();
    }
    return true;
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
    // Bilgisayarda tek ekran: rapor formu ve sağdaki liste kendi içinde kayar
    <div className="person-card-scale page-fit flex flex-col gap-5 lg:gap-2.5">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6 lg:shrink-0 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0">
        <div className="flex min-w-0 flex-col gap-1 lg:flex-row lg:items-baseline lg:gap-3">
          <h1 className="text-xl font-semibold tracking-tight md:text-[18px]">
            Günlük raporum
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span className="font-medium text-foreground capitalize">
              {formatDayLong(day.date)}
            </span>
            {relative && <span>{relative}</span>}
            {/* Eski taslakta "gönderilmedi" yazmaz; yalnız taslak durumu görünür */}
            {!(isPastDraft && sentCount === 0) && (
              <>
                <span aria-hidden>·</span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5",
                    sentCount > 0 && "text-emerald-600 dark:text-emerald-400",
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
              </>
            )}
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
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Mail gibi: açık taslak Taslaklar'da kalır, boş yeni rapor açılır.
              Her zaman görünür (geçmiş günden de bugüne yeni rapor açar). */}
          <Button
            type="button"
            onClick={() => void openNew()}
            disabled={pending !== null}
            className="h-11 gap-1.5 px-4 font-semibold sm:h-10"
          >
            <Plus className="size-4" aria-hidden />
            Yeni rapor
          </Button>
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-5 lg:min-h-0 lg:flex-1 lg:flex-nowrap lg:items-stretch lg:gap-2.5">
        <div
          aria-busy={isLoading}
          data-report-scroll
          className={cn(
            "flex min-w-0 flex-[999_1_560px] flex-col gap-4 transition-opacity lg:relative lg:min-h-0 lg:gap-2.5 lg:overflow-y-auto lg:p-px lg:[&>*]:shrink-0",
            isLoading && "opacity-60",
          )}
        >
          {!isToday && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void openDate(day.today)}
                className="h-11 gap-2 self-start px-4 font-semibold sm:h-10"
              >
                <ArrowLeft className="size-4" aria-hidden />
                Bugüne dön
              </Button>
              {isPastDraft && (
                <p className="text-sm text-muted-foreground">
                  Gönderdiğinde bugünün tarihiyle (
                  <span className="font-medium text-foreground">
                    {formatDayLong(day.today)}
                  </span>
                  ) gider.
                </p>
              )}
            </div>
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
                  className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300"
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
                className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5 lg:flex-[1_0_auto] lg:gap-2.5 lg:rounded-xl lg:p-4 lg:[&>*]:shrink-0"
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
                    {/* Seçilmese de her raporu alan kişiler: silinemez etiket */}
                    {autoRecipients.length > 0 && (
                      <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        {autoRecipients.map((person) => (
                          <span
                            key={person.id}
                            title="Bütün raporlar otomatik olarak bu kişiye de gider"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-secondary px-2.5 py-1 text-sm text-foreground"
                          >
                            <Lock
                              className="size-3.5 text-muted-foreground"
                              aria-hidden
                            />
                            {person.fullName}
                          </span>
                        ))}
                        <span>
                          {hasRecipients
                            ? "seçtiğin kişilerle birlikte raporunu otomatik olarak alır."
                            : "raporunu otomatik olarak alır."}
                        </span>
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

                <div className="flex flex-col gap-2 lg:flex-[1_0_auto]">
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
                    onLink={(url) => void uploader.addLink(url)}
                    toolbarEnd={
                      <AttachButton
                        onFiles={(files) => void uploader.addFiles(files)}
                        busy={uploader.uploadingCount > 0}
                        disabled={attachments.length >= ATTACHMENT_MAX_COUNT}
                      />
                    }
                  />
                  {bodyError && <FieldError>{bodyError}</FieldError>}
                  <ReportAttachments
                    attachments={attachments}
                    onDelete={handleDeleteAttachment}
                    uploadingCount={uploader.uploadingCount}
                    error={uploader.error}
                  />
                </div>

                {/* Teşvik notları gibi: gönderimde sunucu ekler, burada değiştirilemez */}
                {autoContentReady && (
                  <section
                    aria-labelledby="report-auto-label"
                    className="flex flex-col gap-2 rounded-xl border border-border bg-secondary/40 px-4 py-3.5"
                  >
                    <h3 id="report-auto-label" className="text-sm font-medium">
                      <button
                        type="button"
                        onClick={() => setIsAutoOpen((current) => !current)}
                        aria-expanded={isAutoOpen}
                        aria-controls="report-auto-content"
                        className="-my-2 flex min-h-11 w-full items-center gap-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:pointer-events-none md:min-h-0"
                      >
                        <Lock
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="flex-1">
                          Gönderdiğinde raporun sonuna eklenecek
                        </span>
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground transition-transform md:hidden",
                            isAutoOpen && "rotate-180",
                          )}
                          aria-hidden
                        />
                      </button>
                    </h3>
                    <div
                      id="report-auto-content"
                      className={cn(
                        "flex-col gap-2 md:flex",
                        isAutoOpen ? "flex" : "hidden",
                      )}
                    >
                      <p className="text-xs leading-normal text-muted-foreground">
                        Araç Planı, müşteri ziyaretleri, teklifler, hukuki
                        dosyalar ve Teşvik Akkaş kayıtlarından otomatik gelir;
                        burada değiştirilemez. Bir bilgi yanlışsa kaydın kendisini
                        düzelt, rapora düzeltilmiş hali gider.
                      </p>
                      <ReportContent
                        html={day.autoHtml ?? ""}
                        className="text-muted-foreground"
                      />
                    </div>
                  </section>
                )}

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
                      ((showErrors && (titleError || bodyError)) ||
                        goesToNobody) &&
                      "font-medium text-warning",
                    )}
                    aria-live="polite"
                  >
                    {showErrors && (titleError || bodyError)
                      ? "Göndermeden önce kırmızı ile işaretli alanları doldur."
                      : goesToNobody
                        ? "Kimseyi seçmedin. Raporun kimseye gitmeyecek."
                        : "Gönderilen rapor değiştirilemez. Gün içinde istediğin kadar rapor gönderebilirsin."}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {/* E-postadaki "Yüksek önem" gibi: alanlar raporu bayrakla görür */}
                    {/* Silme onayı sorulurken yalnız onay görünür */}
                    {!confirmDelete && (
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
                          className={cn(
                            "size-4",
                            isImportant && "fill-current",
                          )}
                          aria-hidden
                        />
                        Önemli
                      </button>
                    )}
                    {draft &&
                      (confirmDelete ? (
                        <span
                          role="group"
                          aria-label="Taslağı silme onayı"
                          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 py-1 pr-1 pl-3"
                        >
                          <span className="text-sm font-medium whitespace-nowrap text-destructive">
                            Silinsin mi?
                          </span>
                          <Button
                            type="button"
                            disabled={pending !== null}
                            onClick={() => void handleDeleteDraft()}
                            className="h-9 bg-destructive px-3 text-white hover:bg-destructive/90 sm:h-8"
                          >
                            Evet, sil
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setConfirmDelete(false)}
                            className="h-9 px-3 sm:h-8"
                          >
                            Vazgeç
                          </Button>
                        </span>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pending !== null}
                          onClick={() => setConfirmDelete(true)}
                          title="Taslağı sil"
                          className="h-11 px-3 text-muted-foreground hover:text-destructive sm:h-10"
                        >
                          <Trash2 className="size-4" aria-hidden />
                          <span className="sr-only sm:not-sr-only">Sil</span>
                        </Button>
                      ))}
                    {!confirmDelete && (
                      <Button
                        type="submit"
                        disabled={day.isLocked || pending !== null}
                        className="h-11 flex-1 px-5 font-semibold sm:h-10 sm:flex-none"
                      >
                        {pending === "submit" ? "Gönderiliyor..." : "Gönder"}
                      </Button>
                    )}
                  </div>
                </div>
              </form>
            </>
          )}
        </div>

        <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-4 lg:min-h-0 lg:max-w-[340px]">
          <RecentReports
            reports={recent}
            today={day.today}
            selected={day.date}
            onSelect={(date, id) => void openRecent(date, id)}
            selectedDraftId={day.isLocked ? null : (draft?.id ?? null)}
            trashVersion={trashVersion}
            onOpenDeleted={setOpenReport}
            onRestored={(id) => handleRestored(id)}
          />
        </aside>
      </div>

      <ReportDrawer report={openReport} onClose={closeReport} />
      {confirmDialog}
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

/** Telefonda pencereyi, tablette içerik alanını (main), bilgisayarda formu en üste kaydırır. */
function scrollPageToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
  document
    .querySelector("[data-report-scroll]")
    ?.scrollTo({ top: 0, behavior: "smooth" });
}
