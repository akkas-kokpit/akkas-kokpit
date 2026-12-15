"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleAlert, Lock, Send, Save } from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  REVIEW_TYPE_LABELS,
  SCORE_LABELS,
  bandOf,
  fetchDepartmentRatingForm,
  fetchReviewForm,
  saveDepartmentRatingForm,
  saveReviewForm,
  type ReviewForm,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

type Answer = { score: number | null; comment: string };

const textareaClass =
  "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-70";

const INTRO: Record<ReviewForm["type"], string> = {
  DEPARTMENT:
    "Bu dönem bu departmanla çalışma deneyiminizi puanlayın. Puanlarınız isimsiz olarak departmanın ortalamasına katılır.",
  MANAGER:
    "Sistemden ölçülebilen kriterler sistem puanıyla dolu gelir; kontrol edin, gerekirse gerekçe yazarak değiştirin. Diğerlerini 100 üzerinden siz puanlayın. Gönderdiğiniz puanlar karnede sistem puanlarının yerine geçer.",
  PEER:
    "Bu kişiyle başka bir departmandan çalışıyorsunuz. Değerlendirmeniz isimsiz olarak paylaşılır.",
  SELF: "Ortak KPI'larda bu döneminizi 100 üzerinden değerlendirin. Yöneticinizin puanıyla karşılaştırılır.",
};

/**
 * Değerlendirme formu: her yetkinlik 1-5 puanlanır. 1-2 puanda açıklama
 * zorunlu. "Taslak kaydet" ile sonra devam edilebilir; "Gönder" sonrası değişmez.
 */
export function ReviewFormPanel({
  reviewId,
  kind = "review",
  onClose,
  onSaved,
}: {
  reviewId: number;
  /** review: kişi değerlendirmesi, department: departman puanlaması */
  kind?: "review" | "department";
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [form, setForm] = useState<ReviewForm | null>(null);
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const [strengths, setStrengths] = useState("");
  const [improvements, setImprovements] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState<"submit" | "discard" | null>(null);

  useEffect(() => {
    let active = true;
    (kind === "department" ? fetchDepartmentRatingForm : fetchReviewForm)(reviewId)
      .then((review) => {
        if (!active) return;
        setForm(review);
        const saved = new Map(review.answers.map((answer) => [answer.competencyId, answer]));
        // Yönetici formu sistem puanlarıyla dolu açılır (henüz puanlanmamış kriterlerde)
        const prefill = review.type === "MANAGER" && review.editable;
        setAnswers(
          Object.fromEntries(
            review.competencies.flatMap((competency) => {
              const answer = saved.get(competency.id);
              if (answer) {
                return [[competency.id, { score: answer.score, comment: answer.comment ?? "" }]];
              }
              const system = competency.systemHint
                ? review.suggestions?.[competency.systemHint]?.value
                : null;
              return prefill && typeof system === "number"
                ? [[competency.id, { score: Math.round(system), comment: "" }]]
                : [];
            }),
          ),
        );
        setStrengths(review.strengths ?? "");
        setImprovements(review.improvements ?? "");
        setComment(review.comment ?? "");
      })
      .catch((reason) =>
        setError(reason instanceof ApiError ? reason.message : "Form açılamadı."),
      );
    return () => {
      active = false;
    };
  }, [reviewId, kind]);

  const editable = form?.editable ?? false;
  const answered = useMemo(
    () => Object.values(answers).filter((answer) => answer.score !== null).length,
    [answers],
  );
  const total = form?.competencies.length ?? 0;
  const hundred = form?.scoreScale === 100;
  /** 100'lük formda ağırlıklı puan, 5'li formda ortalama */
  const average = useMemo(() => {
    if (!form) return null;
    const rows = form.competencies
      .map((competency) => ({
        score: answers[competency.id]?.score ?? null,
        weight: form.scoreScale === 100 ? competency.weight ?? 0 : 1,
      }))
      .filter((row): row is { score: number; weight: number } => row.score !== null);
    if (!rows.length) return null;
    const totalWeight = rows.reduce((sum, row) => sum + row.weight, 0);
    if (!totalWeight) return rows.reduce((sum, row) => sum + row.score, 0) / rows.length;
    return rows.reduce((sum, row) => sum + row.score * row.weight, 0) / totalWeight;
  }, [answers, form]);

  const setAnswer = (id: number, patch: Partial<Answer>) => {
    setDirty(true);
    setAnswers((current) => ({
      ...current,
      [id]: { ...(current[id] ?? { score: null, comment: "" }), ...patch },
    }));
    setFieldErrors((current) => {
      const next = { ...current };
      delete next[`answers.${id}`];
      return next;
    });
  };

  const close = () => {
    if (dirty && editable) {
      setConfirm("discard");
      return;
    }
    onClose();
  };

  const save = async (submit: boolean) => {
    if (!form) return;
    setSaving(submit ? "submit" : "draft");
    setError(null);
    setFieldErrors({});
    try {
      await (kind === "department" ? saveDepartmentRatingForm : saveReviewForm)(form.id, {
        answers: Object.entries(answers)
          .filter(([, answer]) => answer.score !== null)
          .map(([id, answer]) => ({
            competencyId: Number(id),
            score: answer.score!,
            comment: answer.comment.trim() || null,
          })),
        strengths: strengths.trim() || null,
        improvements: improvements.trim() || null,
        comment: comment.trim() || null,
        submit,
      });
      setDirty(false);
      onSaved(
        submit
          ? kind === "department"
            ? "Departman puanınız gönderildi."
            : "Değerlendirme gönderildi."
          : "Taslak kaydedildi.",
      );
    } catch (reason) {
      if (reason instanceof ApiError) {
        setError(reason.message);
        setFieldErrors(
          Object.fromEntries(
            reason.fieldErrors
              .filter((item) => item.field)
              .map((item) => [item.field!, item.message]),
          ),
        );
      } else {
        setError("Kaydedilemedi.");
      }
    } finally {
      setSaving(null);
    }
  };

  return (
    <SidePanel label="Değerlendirme formu" onClose={close} size="lg">
      <div className="flex h-full flex-col">
        <div className="border-b p-5 pr-14">
          {form ? (
            <>
              <p className="text-xs font-medium text-teal-700 dark:text-teal-300">
                {REVIEW_TYPE_LABELS[form.type]}
                {form.criteriaSet === "LEADER" && " · Yönetici KPI'ları"} · {form.period.name}
              </p>
              <h2 className="mt-1 text-lg font-semibold">{form.employee.name}</h2>
              <p className="text-xs text-muted-foreground">
                {form.type === "DEPARTMENT"
                  ? "Departman"
                  : [form.employee.jobTitle, form.employee.department].filter(Boolean).join(" · ") || "—"}
              </p>
              <p className="mt-3 text-sm text-muted-foreground">{INTRO[form.type]}</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{error ?? "Form yükleniyor…"}</p>
          )}
        </div>

        {form && (
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {!editable && (
              <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
                <Lock className="h-4 w-4 shrink-0" />
                {form.status === "SUBMITTED"
                  ? "Bu değerlendirme gönderildi; değiştirilemez."
                  : "Dönem kapandı; bu form artık doldurulamaz."}
              </div>
            )}

            {form.competencies.map((competency, index) => {
              const answer = answers[competency.id];
              const score = answer?.score ?? null;
              const system = competency.systemHint
                ? form.suggestions?.[competency.systemHint]?.value
                : null;
              const systemScore = typeof system === "number" ? Math.round(system) : null;
              const acceptedSystem = systemScore !== null && score === systemScore;
              // Yönetici sistem puanını değiştirdiyse gerekçe ister
              const changedSystem =
                form.type === "MANAGER" && systemScore !== null && score !== null && !acceptedSystem;
              const needsComment =
                changedSystem ||
                (score !== null && !acceptedSystem && (hundred ? score < 60 : score <= 2));
              const fieldError = fieldErrors[`answers.${competency.id}`];
              return (
                <fieldset
                  key={competency.id}
                  className={cn(
                    "rounded-xl border p-4",
                    fieldError && "border-red-400 dark:border-red-700",
                  )}
                >
                  <legend className="sr-only">{competency.name}</legend>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">
                        <span className="mr-1.5 text-muted-foreground">{index + 1}.</span>
                        {competency.name}
                        {hundred && competency.weight ? (
                          <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                            %{competency.weight}
                          </span>
                        ) : null}
                      </p>
                      {competency.description && (
                        <p className="mt-0.5 text-xs text-muted-foreground">{competency.description}</p>
                      )}
                    </div>
                  </div>
                  {(() => {
                    const hint = competency.systemHint ? form.suggestions?.[competency.systemHint] : undefined;
                    if (!hint) return null;
                    return (
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                        <span>
                          Sistem puanı:{" "}
                          <span className="font-semibold">
                            {hint.value === null ? "—" : hint.value.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}
                          </span>{" "}
                          · {hint.label}
                        </span>
                        {hint.value !== null && editable && !acceptedSystem && (
                          <button
                            type="button"
                            className="rounded-md border border-sky-300 bg-background px-2 py-0.5 font-medium hover:bg-sky-100 dark:border-sky-800 dark:hover:bg-sky-900"
                            onClick={() => setAnswer(competency.id, { score: Math.round(hint.value!) })}
                          >
                            Sistem puanına dön
                          </button>
                        )}
                      </div>
                    );
                  })()}
                  {hundred ? (
                    <HundredInput
                      label={competency.name}
                      value={score}
                      disabled={!editable}
                      onChange={(value) => setAnswer(competency.id, { score: value })}
                    />
                  ) : (
                  <>
                  <div className="mt-3 grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={competency.name}>
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={score === value}
                        title={SCORE_LABELS[value]}
                        disabled={!editable}
                        onClick={() => setAnswer(competency.id, { score: value })}
                        className={cn(
                          "h-9 rounded-lg border text-sm font-semibold transition-colors disabled:cursor-default",
                          score === value
                            ? value <= 2
                              ? "border-red-500 bg-red-500 text-white"
                              : value === 3
                                ? "border-amber-500 bg-amber-500 text-white"
                                : "border-teal-600 bg-teal-600 text-white"
                            : "bg-background hover:bg-muted",
                        )}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 h-4 text-xs text-muted-foreground">
                    {score !== null ? SCORE_LABELS[score] : ""}
                  </p>
                  </>
                  )}
                  {(needsComment || answer?.comment) && (
                    <textarea
                      className={cn(textareaClass, "mt-2")}
                      rows={2}
                      maxLength={1000}
                      disabled={!editable}
                      placeholder={
                        changedSystem
                          ? `Sistem puanı ${systemScore}; değiştirme gerekçesi (zorunlu)`
                          : needsComment
                            ? "Düşük puanın nedeni (zorunlu): somut bir örnek yazın"
                            : "Açıklama"
                      }
                      value={answer?.comment ?? ""}
                      onChange={(event) =>
                        setAnswer(competency.id, { comment: event.target.value })
                      }
                    />
                  )}
                  {fieldError && <p className="mt-1.5 text-xs text-red-600">{fieldError}</p>}
                </fieldset>
              );
            })}

            <div className="space-y-3 rounded-xl border p-4">
              {form.type !== "DEPARTMENT" && (
              <>
              <label className="block text-sm font-medium">
                Güçlü yönleri
                <textarea
                  className={cn(textareaClass, "mt-1.5")}
                  rows={3}
                  maxLength={3000}
                  disabled={!editable}
                  value={strengths}
                  onChange={(event) => {
                    setDirty(true);
                    setStrengths(event.target.value);
                  }}
                />
              </label>
              <label className="block text-sm font-medium">
                Gelişmesi gereken yönler
                <textarea
                  className={cn(textareaClass, "mt-1.5")}
                  rows={3}
                  maxLength={3000}
                  disabled={!editable}
                  value={improvements}
                  onChange={(event) => {
                    setDirty(true);
                    setImprovements(event.target.value);
                  }}
                />
              </label>
              </>
              )}
              {form.type === "MANAGER" && (
                <label className="block text-sm font-medium">
                  Gelecek dönem için hedef / not
                  <textarea
                    className={cn(textareaClass, "mt-1.5")}
                    rows={2}
                    maxLength={3000}
                    disabled={!editable}
                    value={comment}
                    onChange={(event) => {
                      setDirty(true);
                      setComment(event.target.value);
                    }}
                  />
                </label>
              )}
              {form.type !== "MANAGER" && (
                <label className="block text-sm font-medium">
                  {form.type === "DEPARTMENT" ? "Bu departmana iletmek istedikleriniz (isimsiz)" : "Eklemek istedikleriniz"}
                  <textarea
                    className={cn(textareaClass, "mt-1.5")}
                    rows={2}
                    maxLength={3000}
                    disabled={!editable}
                    value={comment}
                    onChange={(event) => {
                      setDirty(true);
                      setComment(event.target.value);
                    }}
                  />
                </label>
              )}
            </div>
          </div>
        )}

        {form && (
          <div className="border-t p-4">
            {error && (
              <p className="mb-3 flex items-start gap-1.5 text-sm text-red-600">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {answered}/{total} kriter puanlandı
                {average !== null &&
                  (hundred ? (
                    <>
                      {" · "}Ağırlıklı puan{" "}
                      <span className="font-semibold text-foreground">
                        {average.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}/100
                      </span>{" "}
                      ({bandOf(average).label})
                    </>
                  ) : (
                    <>
                      {" · "}Ortalama{" "}
                      <span className="font-semibold text-foreground">
                        {average.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}
                      </span>
                      {" "}({Math.round(average * 20)}/100)
                    </>
                  ))}
              </p>
              {editable ? (
                <div className="flex gap-2">
                  <Button variant="outline" disabled={saving !== null} onClick={() => save(false)}>
                    <Save /> {saving === "draft" ? "Kaydediliyor…" : "Taslak kaydet"}
                  </Button>
                  <Button
                    disabled={saving !== null || answered < total}
                    onClick={() => setConfirm("submit")}
                  >
                    <Send /> {saving === "submit" ? "Gönderiliyor…" : "Gönder"}
                  </Button>
                </div>
              ) : (
                <Button variant="outline" onClick={onClose}>
                  Kapat
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirm === "submit"}
        tone="default"
        title="Değerlendirme gönderilsin mi?"
        confirmLabel="Gönder"
        onConfirm={() => {
          setConfirm(null);
          void save(true);
        }}
        onCancel={() => setConfirm(null)}
      >
        Gönderilen değerlendirme sonradan değiştirilemez.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "discard"}
        tone="default"
        title="Kaydedilmemiş değişiklikler var"
        confirmLabel="Kaydetmeden kapat"
        onConfirm={() => {
          setConfirm(null);
          onClose();
        }}
        onCancel={() => setConfirm(null)}
      >
        Kapatırsanız son değişiklikleriniz silinir. Sonra devam etmek için “Taslak kaydet”i kullanın.
      </ConfirmDialog>
    </SidePanel>
  );
}

/** 0-100 puan: kaydırıcı + sayı kutusu, altında skaladaki karşılığı */
function HundredInput({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number | null;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const band = value === null ? null : bandOf(value);
  return (
    <div className="mt-3">
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          disabled={disabled}
          value={value ?? 0}
          onChange={(event) => onChange(Number(event.target.value))}
          aria-label={`${label} puanı`}
          className={cn("h-2 flex-1 cursor-pointer accent-teal-600 disabled:cursor-default", value === null && "opacity-40")}
        />
        <input
          type="number"
          min={0}
          max={100}
          disabled={disabled}
          value={value ?? ""}
          placeholder="—"
          onChange={(event) => {
            if (event.target.value === "") return;
            onChange(Math.max(0, Math.min(100, Math.round(Number(event.target.value)))));
          }}
          aria-label={`${label} puanı (sayı)`}
          className="h-9 w-16 rounded-lg border bg-background px-2 text-right text-sm font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        />
      </div>
      <p className="mt-1.5 flex h-5 items-center gap-2 text-xs text-muted-foreground">
        {band ? (
          <>
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", band.chip)}>{band.label}</span>
            {band.meaning}
          </>
        ) : (
          "Puan verilmedi"
        )}
      </p>
    </div>
  );
}
