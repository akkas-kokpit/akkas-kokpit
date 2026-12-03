"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, FileText, Trash2, Upload, Video, X } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  createTraining,
  deleteTraining,
  fetchTrainingFileUrl,
  deleteTrainingFile,
  formatDuration,
  formatFileSize,
  readVideoDuration,
  TRAINING_ACCEPT,
  TRAINING_MAX_BYTES,
  updateTraining,
  uploadTrainingFile,
  type TrainingFileKind,
  type TrainingPlace,
  type TrainingTopic,
} from "@/lib/trainings";
import { cn } from "@/lib/utils";

import { useUnsavedChangesGuard } from "../screens/checkup/checkup-hooks";
import { groupPages, OTHER_MODULE, pageByHref, TRAINING_PAGES } from "./training-pages";

/** Yeni başlık: bir Kokpit sayfasına ya da Kokpit dışı bir konuya (DİA, Outlook…) */
type PlaceKind = "page" | "category";

export type TopicPanelState =
  | { mode: "create"; place?: TrainingPlace; kind?: PlaceKind }
  | { mode: "edit"; id: number };

const fieldClass =
  "w-full rounded-lg border border-input bg-background px-3 text-sm outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

/**
 * Bir başlığı ekleme / düzenleme paneli: sayfa, başlık, açıklama,
 * video ve kılavuz yükleme, silme.
 */
export function TrainingTopicPanel({
  state,
  topic,
  categories,
  onDirtyChange,
  onClose,
  onChanged,
}: {
  state: TopicPanelState;
  topic: TrainingTopic | null;
  /** Var olan Kokpit dışı konular: konu kutusunda öneri olarak çıkar */
  categories: string[];
  /** Kaydedilmemiş değişiklik ya da süren yükleme olunca true */
  onDirtyChange?: (dirty: boolean) => void;
  onClose: () => void;
  onChanged: (topic: TrainingTopic | null, removedId?: number) => void;
}) {
  const startPlace = state.mode === "create" ? state.place : undefined;
  const [kind, setKind] = useState<PlaceKind>(
    topic
      ? topic.pageHref ? "page" : "category"
      : startPlace
        ? "category" in startPlace ? "category" : "page"
        : state.mode === "create" && state.kind === "category" ? "category" : "page",
  );
  const [pageHref, setPageHref] = useState(
    topic?.pageHref ?? (startPlace && "pageHref" in startPlace ? startPlace.pageHref : ""),
  );
  const [category, setCategory] = useState(
    topic?.category ?? (startPlace && "category" in startPlace ? startPlace.category : ""),
  );
  const [title, setTitle] = useState(topic?.title ?? "");
  const [description, setDescription] = useState(topic?.description ?? "");
  const [showInPage, setShowInPage] = useState(topic?.showInPage ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState<Record<TrainingFileKind, boolean>>({
    video: false,
    guide: false,
  });
  const [confirm, setConfirm] = useState<"close" | "delete" | null>(null);

  // Başka bir başlık seçilince form o başlıkla dolar
  const topicId = topic?.id ?? null;
  useEffect(() => {
    if (!topic) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setKind(topic.pageHref ? "page" : "category");
    setPageHref(topic.pageHref ?? "");
    setCategory(topic.category ?? "");
    setTitle(topic.title);
    setDescription(topic.description ?? "");
    setShowInPage(topic.showInPage);
    setError(null);
    setSaved(false);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicId]);

  const page = kind === "page" ? pageByHref.get(pageHref) : undefined;
  const isNew = !topic;
  const isCategory = kind === "category";
  const categoryName = category.trim().replace(/\s+/g, " ");
  const dirty = topic
    ? title.trim() !== topic.title ||
      (description.trim() || null) !== (topic.description ?? null) ||
      showInPage !== topic.showInPage ||
      (isCategory && categoryName !== (topic.category ?? ""))
    : Boolean(title.trim() || description.trim() || (isCategory && categoryName));
  const busy = uploading.video || uploading.guide;
  const unsaved = dirty || busy;

  // Ekran (başka satıra geçerken sormak için) panelin durumunu bilir
  useEffect(() => {
    onDirtyChange?.(unsaved);
  }, [unsaved, onDirtyChange]);

  // Menüden başka sayfaya geçerken ya da sekme kapanırken de sorulur
  const router = useRouter();
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  useUnsavedChangesGuard(unsaved, setLeaveHref);

  function requestClose() {
    if (unsaved) setConfirm("close");
    else onClose();
  }

  async function save() {
    setError(null);
    setSaved(false);
    if (isCategory ? !categoryName : !page) {
      setError(isCategory ? "Programın ya da konunun adını yaz." : "Sayfa seç.");
      return;
    }
    if (!title.trim()) {
      setError("Başlık yaz.");
      return;
    }

    setSaving(true);
    try {
      const input = {
        title: title.trim(),
        description: description.trim() || null,
        showInPage,
      };
      const place: TrainingPlace = isCategory
        ? { category: categoryName }
        : { pageHref: page!.href, pagePermission: page!.permission };
      const result = topic
        ? await updateTraining(topic.id, {
          ...input,
          ...(isCategory && { category: categoryName }),
        })
        : await createTraining({ ...input, ...place });
      onChanged(result);
      setSaved(true);
    } catch (caught) {
      setError(errorText(caught, "Kaydedilemedi."));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!topic) return;
    setConfirm(null);
    try {
      await deleteTraining(topic.id);
      onChanged(null, topic.id);
    } catch (caught) {
      setError(errorText(caught, "Silinemedi."));
    }
  }

  const pageGroups = groupPages(TRAINING_PAGES);

  return (
    <SidePanel
      label={isNew ? "Alt başlık ekle" : "Başlığı düzenle"}
      onClose={requestClose}
      size="lg"
      showClose={false}
    >
      <div className="flex flex-col">
        {/* Üst çubuk hep görünür: başlık, durum, Kaydet ve Kapat */}
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-card px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              {isCategory
                ? `${OTHER_MODULE.title}${categoryName ? ` › ${categoryName}` : ""}`
                : page
                  ? `${page.moduleTitle} › ${page.label}`
                  : "Yeni alt başlık"}
            </span>
            <h2 className="truncate text-base font-semibold">{isNew ? "Alt başlık ekle" : topic.title}</h2>
          </div>
          <span
            role="status"
            className={cn(
              "hidden text-[12px] sm:inline",
              unsaved ? "font-semibold text-warning" : "text-muted-foreground",
            )}
          >
            {busy ? "Yükleniyor…" : dirty ? "Kaydedilmedi" : saved ? "Kaydedildi" : ""}
          </span>
          <Button
            type="submit"
            form="training-topic-form"
            size="sm"
            className="h-9"
            disabled={saving || (!isNew && !dirty)}
          >
            {saving ? "Kaydediliyor…" : "Kaydet"}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label="Paneli kapat"
            onClick={requestClose}
          >
            <X aria-hidden />
          </Button>
        </div>

      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <form
          id="training-topic-form"
          className="flex flex-col gap-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {isNew && (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="pb-1.5 text-sm font-semibold">Neyin eğitimi?</legend>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-card p-1">
                {(
                  [
                    ["page", "Kokpit sayfası"],
                    ["category", "Diğer program"],
                  ] as const
                ).map(([value, label]) => (
                  <label
                    key={value}
                    className={cn(
                      "flex h-9 cursor-pointer items-center justify-center rounded-md text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
                      kind === value ? "bg-accent font-semibold" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <input
                      type="radio"
                      name="training-place"
                      value={value}
                      checked={kind === value}
                      onChange={() => setKind(value)}
                      className="sr-only"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {isCategory && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Program ya da konu</span>
              <input
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                list="training-categories"
                maxLength={60}
                placeholder="Örn. DİA, Outlook, Excel"
                className={cn(fieldClass, "h-10")}
                required
              />
              <datalist id="training-categories">
                {categories.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <span className="text-xs text-muted-foreground">
                Aynı programın eğitimleri aynı adın altında toplanır; var olan
                bir konuyu listeden seçebilirsin. Bu eğitimleri Eğitimler
                yetkisi olan herkes görür.
              </span>
            </label>
          )}

          {isNew && !isCategory && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Sayfa</span>
              <select
                value={pageHref}
                onChange={(event) => setPageHref(event.target.value)}
                className={cn(fieldClass, "h-10")}
                required
              >
                <option value="">Sayfa seç</option>
                {pageGroups.map((group) => (
                  <optgroup key={group.key} label={group.title}>
                    {group.pages.map((item) => (
                      <option key={item.href} value={item.href}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">Başlık</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={80}
              placeholder={
                isCategory
                  ? "Örn. Fatura kesme, Cari ekstre alma"
                  : "Örn. Bugün, Tüm firmalar, Rapor yazma"
              }
              className={cn(fieldClass, "h-10")}
              required
            />
            {!isCategory && (
              <span className="text-xs text-muted-foreground">
                Sayfadaki sekmenin adıyla aynı yazarsan &quot;Nasıl kullanılır?&quot;
                o sekmedeyken doğrudan bu videoyu açar. Sekmesi olmayan sayfalarda
                &quot;Sayfa tanıtımı&quot; gibi bir ad yeterli.
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">Kısa açıklama</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              maxLength={1000}
              placeholder={
                isCategory
                  ? "Bu eğitimde neyin anlatıldığını bir iki cümleyle yaz"
                  : "Bu sekmede ne yapıldığını bir iki cümleyle yaz"
              }
              className={cn(fieldClass, "resize-y py-2")}
            />
          </label>

          {!isCategory && (
            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={showInPage}
                onChange={(event) => setShowInPage(event.target.checked)}
                className="size-[18px] accent-primary"
              />
              Sayfadaki &quot;Nasıl kullanılır?&quot; düğmesinde göster
            </label>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

        </form>

        {topic ? (
          <>
            <FileSection
              kind="video"
              topic={topic}
              onChanged={onChanged}
              onBusyChange={(value) => setUploading((current) => ({ ...current, video: value }))}
            />
            <FileSection
              kind="guide"
              topic={topic}
              onChanged={onChanged}
              onBusyChange={(value) => setUploading((current) => ({ ...current, guide: value }))}
            />

            <div className="mt-2 flex justify-start border-t border-border pt-4">
              <Button
                variant="destructive"
                size="lg"
                className="h-10 px-3.5"
                disabled={busy}
                onClick={() => setConfirm("delete")}
              >
                <Trash2 aria-hidden />
                Başlığı sil
              </Button>
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
            Başlığı kaydedince video ve kılavuz yükleme alanları açılır.
          </p>
        )}
      </div>
      </div>

      <ConfirmDialog
        open={leaveHref !== null}
        title={busy ? "Yükleme sürüyor" : "Kaydedilmemiş değişiklik var"}
        description={
          busy
            ? "Sayfadan çıkarsan yükleme yarıda kalır."
            : "Eğitim başlığında yaptığın değişiklikler kaydedilmedi. Sayfadan çıkılsın mı?"
        }
        confirmLabel="Kaydetmeden çık"
        destructive
        onConfirm={() => {
          const href = leaveHref;
          setLeaveHref(null);
          onDirtyChange?.(false);
          if (href) router.push(href);
        }}
        onCancel={() => setLeaveHref(null)}
      />
      <ConfirmDialog
        open={confirm === "close"}
        title={busy ? "Yükleme sürüyor" : "Kaydedilmemiş değişiklik var"}
        description={
          busy
            ? "Panel kapanırsa yükleme yarıda kalır."
            : "Başlıkta yaptığın değişiklikler kaydedilmedi. Yine de kapatılsın mı?"
        }
        confirmLabel="Kaydetmeden kapat"
        destructive
        onConfirm={() => {
          setConfirm(null);
          onClose();
        }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        title="Başlık silinsin mi?"
        description={`"${topic?.title ?? ""}" başlığı, videosu ve kılavuzu silinir. Bu geri alınamaz.`}
        confirmLabel="Sil"
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(null)}
      />
    </SidePanel>
  );
}

const KIND_TEXT: Record<
  TrainingFileKind,
  { title: string; hint: string; typeError: string; extensions: string[] }
> = {
  video: {
    title: "Video",
    hint: "MP4 ya da WebM · en fazla 300 MB",
    typeError: "Video MP4 ya da WebM olmalı.",
    extensions: ["mp4", "m4v", "webm"],
  },
  guide: {
    title: "Kılavuz",
    hint: "PDF · en fazla 30 MB",
    typeError: "Kılavuz PDF olmalı.",
    extensions: ["pdf"],
  },
};

/** Video ya da kılavuz: var olan dosya, yükleme alanı ve ilerleme */
function FileSection({
  kind,
  topic,
  onChanged,
  onBusyChange,
}: {
  kind: TrainingFileKind;
  topic: TrainingTopic;
  onChanged: (topic: TrainingTopic) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const text = KIND_TEXT[kind];
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const current = kind === "video" ? topic.video : topic.guide;
  const uploading = progress !== null;
  /** Panelin içinde önizleme (video oynatıcı ya da PDF) */
  const [preview, setPreview] = useState<{ key: string; url: string } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewKey = current ? `${topic.id}-${kind}-${topic.updatedAt}` : null;
  const previewUrl = preview && preview.key === previewKey ? preview.url : null;

  useEffect(() => {
    if (!previewOpen || !previewKey || previewUrl) return;
    let cancelled = false;
    fetchTrainingFileUrl(topic.id, kind)
      .then((url) => {
        if (!cancelled) setPreview({ key: previewKey, url });
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(errorText(caught, "Önizleme açılamadı."));
      });
    return () => {
      cancelled = true;
    };
  }, [previewOpen, previewKey, previewUrl, topic.id, kind]);

  // Panel kapanırsa yarım kalan yükleme durdurulur
  useEffect(() => () => abortRef.current?.abort(), []);

  async function upload(file: File) {
    setError(null);
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!text.extensions.includes(ext)) {
      setError(text.typeError);
      return;
    }
    if (file.size > TRAINING_MAX_BYTES[kind]) {
      setError(`Dosya çok büyük (${formatFileSize(file.size)}). ${text.hint}.`);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setProgress(0);
    onBusyChange(true);

    try {
      const duration = kind === "video" ? await readVideoDuration(file) : null;
      const result = await uploadTrainingFile(topic.id, kind, file, {
        duration,
        onProgress: setProgress,
        signal: controller.signal,
      });
      onChanged(result);
    } catch (caught) {
      if (!controller.signal.aborted) setError(errorText(caught, "Dosya yüklenemedi."));
    } finally {
      abortRef.current = null;
      setProgress(null);
      onBusyChange(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function removeFile() {
    setConfirmRemove(false);
    setError(null);
    try {
      onChanged(await deleteTrainingFile(topic.id, kind));
    } catch (caught) {
      setError(errorText(caught, "Dosya kaldırılamadı."));
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && !uploading) void upload(file);
  }

  const Icon = kind === "video" ? Video : FileText;

  return (
    <section aria-label={text.title} className="flex flex-col gap-2 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">{text.title}</h3>

      <input
        ref={inputRef}
        type="file"
        accept={TRAINING_ACCEPT[kind]}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />

      {uploading ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border p-3">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>Yükleniyor… %{progress}</span>
            <Button variant="ghost" size="sm" onClick={() => abortRef.current?.abort()}>
              İptal
            </Button>
          </div>
          <span
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress ?? 0}
            aria-label={`${text.title} yükleniyor`}
            className="block h-2 overflow-hidden rounded-full bg-muted"
          >
            <span className="block h-full bg-ring transition-[width]" style={{ width: `${progress}%` }} />
          </span>
        </div>
      ) : current ? (
        <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2.5 rounded-lg border border-border p-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
            <Icon className="size-4 text-muted-foreground" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">{current.fileName}</span>
            <span className="text-xs text-muted-foreground">
              {[
                kind === "video" && topic.video?.duration ? formatDuration(topic.video.duration) : null,
                formatFileSize(current.size),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            aria-pressed={previewOpen}
            onClick={() => setPreviewOpen((open) => !open)}
          >
            {previewOpen ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            {previewOpen ? "Gizle" : "Önizle"}
          </Button>
          <Button variant="outline" size="sm" className="h-8" onClick={() => inputRef.current?.click()}>
            Değiştir
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={`${text.title} dosyasını kaldır`}
            onClick={() => setConfirmRemove(true)}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
        {previewOpen && (
          <div
            className={cn(
              "relative overflow-hidden rounded-lg border border-border",
              kind === "video" ? "aspect-video bg-black" : "h-[60vh] bg-muted",
            )}
          >
            {!previewUrl ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Önizleme açılıyor…
              </div>
            ) : kind === "video" ? (
              <video
                key={previewUrl}
                src={previewUrl}
                controls
                playsInline
                preload="metadata"
                className="absolute inset-0 h-full w-full object-contain"
              />
            ) : (
              <iframe
                key={previewUrl}
                src={`${previewUrl}#view=FitH`}
                title={`${topic.title} kılavuzu önizleme`}
                className="absolute inset-0 h-full w-full bg-white"
              />
            )}
          </div>
        )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex flex-col items-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-input bg-muted/40 px-4 py-6 text-center transition-colors hover:bg-muted",
            dragging && "border-ring bg-accent",
          )}
        >
          <Upload className="size-5 text-muted-foreground" aria-hidden />
          <span className="text-sm font-medium">
            {text.title === "Video" ? "Videoyu" : "Kılavuzu"} sürükle ya da seç
          </span>
          <span className="text-xs text-muted-foreground">{text.hint}</span>
        </button>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <ConfirmDialog
        open={confirmRemove}
        title={`${text.title} kaldırılsın mı?`}
        description="Dosya sunucudan silinir; başlık kalır."
        confirmLabel="Kaldır"
        destructive
        onConfirm={() => void removeFile()}
        onCancel={() => setConfirmRemove(false)}
      />
    </section>
  );
}
