"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ArrowLeft, CircleAlert, Eye, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  formatDayLong,
  formatTime,
  relativeDayLabel,
} from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import {
  deleteReportAttachment,
  fetchMyRecentReports,
  fetchMyReport,
  fetchRecipientOptions,
  htmlToPlainText,
  personName,
  saveMyReport,
  submitMyReport,
  uploadReportAttachment,
  type MyReportDay,
  type MyReportSummary,
  type PersonItem,
} from "@/lib/work-reports";

import { LicensePlate } from "./my-entries/license-plate";
import { RecentReports } from "./my-report/recent-reports";
import { RecipientPicker } from "./my-report/recipient-picker";
import { ReportAttachments } from "./my-report/report-attachments";
import { ReportContent, ReportEditor } from "./my-report/report-editor";

const TITLE_MAX = 120;
const BODY_MAX = 10000;

const fieldClass =
  "w-full rounded-xl border border-input bg-background px-4 py-3 text-base leading-relaxed outline-none placeholder:text-subtle focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 sm:text-[15px]";

export function MyReportScreen() {
  const [day, setDay] = useState<MyReportDay | null>(null);
  const [recent, setRecent] = useState<MyReportSummary[]>([]);
  const [options, setOptions] = useState<PersonItem[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [recipients, setRecipients] = useState<PersonItem[]>([]);
  const [isSuggested, setIsSuggested] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [pending, setPending] = useState<"save" | "submit" | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      setTitle(result.report?.title ?? "");
      setBody(result.report?.body ?? "");
      setRecipients(result.report?.recipients ?? result.suggestedRecipients);
      setIsSuggested(!result.report && result.suggestedRecipients.length > 0);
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

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadRecent();
    void loadOptions();
  }, [load, loadRecent, loadOptions]);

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
      <div className="flex flex-col gap-8" aria-busy="true">
        <div className="h-[132px] rounded-2xl bg-card motion-safe:animate-pulse" />
        <div className="h-[360px] rounded-2xl bg-card motion-safe:animate-pulse" />
      </div>
    );
  }

  const report = day.report;
  const isToday = day.date === day.today;
  const relative = relativeDayLabel(day.date, day.today);
  const isSubmitted = report?.status === "SUBMITTED";
  const trimmedTitle = title.trim();
  const bodyText = htmlToPlainText(body).trim();
  const isTitleTooLong = title.length > TITLE_MAX;
  const isBodyTooLong = bodyText.length > BODY_MAX;
  const isTooLong = isTitleTooLong || isBodyTooLong;
  const hasContent = trimmedTitle.length > 0 && bodyText.length > 0;
  const hasRecipients = recipients.length > 0;

  const canSave =
    !day.isLocked &&
    !pending &&
    !isTooLong &&
    isDirty &&
    (trimmedTitle.length > 0 || bodyText.length > 0);
  const canSubmit =
    !day.isLocked &&
    !pending &&
    !isTooLong &&
    hasContent &&
    hasRecipients &&
    (isDirty || !isSubmitted);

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
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    void load(date);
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
      };
      const saved =
        action === "save"
          ? await saveMyReport(input)
          : await submitMyReport(input);

      setDay((current) => (current ? { ...current, report: saved } : current));
      setRecipients(saved.recipients);
      setIsSuggested(false);
      setIsDirty(false);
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

  async function handleUpload(file: File) {
    if (!day) return;
    const updated = await uploadReportAttachment(day.date, file);
    setDay((current) => (current ? { ...current, report: updated } : current));
    void loadRecent();
  }

  async function handleDeleteAttachment(id: number) {
    const updated = await deleteReportAttachment(id);
    setDay((current) => (current ? { ...current, report: updated } : current));
    void loadRecent();
  }

  const statusText = !report
    ? day.isLocked
      ? "Rapor yazılmamış"
      : "Henüz kaydedilmedi"
    : isSubmitted
      ? `Gönderildi · ${formatTime(report.submittedAt ?? report.updatedAt)}`
      : day.isLocked
        ? "Gönderilmedi"
        : `Taslak kaydedildi · ${formatTime(report.updatedAt)}`;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-center justify-between gap-6 rounded-2xl border border-border bg-card px-6 py-6 sm:px-8 sm:py-7">
        <div className="flex max-w-[52ch] min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">
            Günlük raporum
          </h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Bugün yaptığın işleri raporla. Gün içinde düzenleyebilirsin, gün
            bitince rapor kilitlenir.
          </p>
        </div>
        <LicensePlate
          plate={day.vehicle?.plate ?? null}
          model={day.vehicle?.brandModel}
        />
      </section>

      <div className="flex flex-wrap items-start gap-8">
        <div
          aria-busy={isLoading}
          className={cn(
            "flex min-w-0 flex-[999_1_560px] flex-col gap-5 transition-opacity",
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

          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="flex flex-wrap items-baseline gap-x-3 text-xl font-semibold tracking-tight">
              <span className="capitalize">{formatDayLong(day.date)}</span>
              {relative && (
                <span className="text-sm font-normal text-muted-foreground">
                  {relative}
                </span>
              )}
            </h2>
            <span
              className={cn(
                "text-sm",
                isSubmitted ? "text-foreground" : "text-muted-foreground",
                day.isLocked && report && !isSubmitted && "text-warning",
              )}
            >
              {statusText}
              {isDirty && report && " · kaydedilmemiş değişiklikler var"}
            </span>
          </div>

          {day.isLocked ? (
            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
              <p className="flex items-start gap-2.5 text-sm text-muted-foreground">
                <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
                Bu günün raporu kilitli. Yalnızca görüntüleyebilirsin.
              </p>

              {report ? (
                <>
                  {!isSubmitted && (
                    <p className="rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning">
                      Bu rapor taslak olarak kaldı ve gönderilmedi. Kimse bu
                      raporu göremedi.
                    </p>
                  )}
                  {isSubmitted && report.recipients.length > 0 && (
                    <p className="text-sm text-muted-foreground">
                      Gönderildiği kişiler:{" "}
                      <span className="text-foreground">
                        {report.recipients.map(personName).join(", ")}
                      </span>
                    </p>
                  )}
                  <h3 className="text-lg font-semibold">
                    {report.title || "Başlıksız"}
                  </h3>
                  <ReportContent key={report.id} html={report.body} />
                  <ReportAttachments attachments={report.attachments} />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Bu gün için rapor yazılmamış.
                </p>
              )}
            </div>
          ) : (
            <form
              key={day.date}
              onSubmit={handleSubmit}
              className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6"
            >
              <div className="flex flex-col gap-1.5">
                <RecipientPicker
                  options={options}
                  value={recipients}
                  onChange={(next) => {
                    setRecipients(next);
                    setIsSuggested(false);
                    setIsDirty(true);
                  }}
                  invalid={hasContent && !hasRecipients}
                />
                {isSuggested && (
                  <p className="text-xs text-muted-foreground">
                    Son gönderdiğin rapordaki kişiler seçildi. İstersen
                    değiştirebilirsin.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="report-title" className="text-sm font-medium">
                  Başlık
                </label>
                <input
                  id="report-title"
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Örneğin: Dudullu ve İMES saha ziyaretleri"
                  aria-invalid={isTitleTooLong}
                  className={fieldClass}
                />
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
                    setIsDirty(true);
                  }}
                  placeholder="Bugün nereye gittin, neler yaptın, nelerin takip edilmesi gerekiyor?"
                  invalid={isBodyTooLong}
                />
                <span
                  className={cn(
                    "self-end text-xs tabular-nums",
                    isBodyTooLong ? "text-warning" : "text-subtle",
                  )}
                >
                  {bodyText.length}/{BODY_MAX}
                </span>
              </div>

              <ReportAttachments
                attachments={report?.attachments ?? []}
                editable
                onUpload={handleUpload}
                onDelete={handleDeleteAttachment}
              />

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
                >
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {!isSubmitted && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!canSave}
                      onClick={() => void run("save")}
                      className="h-11 flex-1 px-5 sm:h-10 sm:flex-none"
                    >
                      {pending === "save" ? "Kaydediliyor..." : "Taslağı kaydet"}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    disabled={!canSubmit}
                    className="h-11 flex-1 px-5 font-semibold sm:h-10 sm:flex-none"
                  >
                    {pending === "submit"
                      ? "Gönderiliyor..."
                      : isSubmitted
                        ? "Güncellemeyi gönder"
                        : "Raporu gönder"}
                  </Button>
                </div>
                {hasContent && !hasRecipients && (
                  <p className="text-right text-xs text-warning">
                    Raporunu göndermek için en az bir kişi seç.
                  </p>
                )}
              </div>
            </form>
          )}
        </div>

        <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
          <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Eye className="size-4" aria-hidden />
              Raporunu kimler görür?
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Seçtiğin kişiler ve Erkan Bey. Başka kimse göremez.
            </p>
          </section>

          {isSubmitted && report && (
            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
              <h2 className="text-base font-semibold">Okunma durumu</h2>
              {report.readBy.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Henüz okunmadı.
                </p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {report.readBy.map((reader) => (
                    <li
                      key={reader.userId}
                      className="flex justify-between gap-2"
                    >
                      <span>{reader.fullName}</span>
                      <span className="text-subtle">
                        {formatTime(reader.readAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <RecentReports
            reports={recent}
            today={day.today}
            selected={day.date}
            onSelect={openDate}
          />
        </aside>
      </div>
    </div>
  );
}