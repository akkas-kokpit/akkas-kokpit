"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Download, ExternalLink, FileText, PlayCircle, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  loadTrainingFileUrl,
  peekTrainingFileUrl,
  trainingFileKey,
  formatDuration,
  type TrainingFileKind,
  type TrainingTopic,
} from "@/lib/trainings";
import { cn } from "@/lib/utils";

/**
 * Bir başlığın videosu ya da PDF kılavuzu, Kokpit'in içinde.
 * Üstte tek satır: Video / Kılavuz seçimi ve bütün düğmeler (göz önünde).
 * Video yoksa doğrudan kılavuz açılır; boş ekran gelmez.
 * `fill`: bulunduğu kutunun yüksekliğini doldurur (tek ekran görünümü).
 */
export function TrainingPlayer({
  topic,
  onWatchedChange,
  actions,
  fill = false,
  autoPlay = false,
  className,
}: {
  topic: TrainingTopic;
  onWatchedChange: (watched: boolean) => void;
  /** Sağ üstte, diğer düğmelerin yanında (ör. "Sonraki") */
  actions?: React.ReactNode;
  fill?: boolean;
  /**
   * Video açılınca kendiliğinden başlasın. Tarayıcı sesli başlatmaya izin
   * vermezse sessiz başlar ve "Sesi aç" düğmesi çıkar.
   */
  autoPlay?: boolean;
  className?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  /** Kişi Video sekmesine kendisi geçtiyse video başlasın */
  const playOnLoad = useRef(false);
  /** Tarayıcı sesi kapattıysa: üstte "Sesi aç" düğmesi */
  const [mutedByBrowser, setMutedByBrowser] = useState(false);
  const defaultKind: TrainingFileKind = topic.video ? "video" : "guide";
  const [kind, setKind] = useState<TrainingFileKind>(defaultKind);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // Başka başlığa geçince: videosu varsa video, yoksa kılavuz
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKind(topic.video ? "video" : "guide");
    setError(null);
    setMutedByBrowser(false);
  }, [topic.id, topic.video]);

  /** Önce sesli dener; izin yoksa sessiz başlatır */
  function startPlayback() {
    const video = videoRef.current;
    if ((!autoPlay && !playOnLoad.current) || !video) return;
    playOnLoad.current = false;
    video.muted = false;
    video.play().catch(() => {
      video.muted = true;
      setMutedByBrowser(true);
      video.play().catch(() => {
        // Sessiz de başlatılamadıysa kullanıcı oynat düğmesine basar
      });
    });
  }

  const has = { video: Boolean(topic.video), guide: Boolean(topic.guide) };
  const shown: TrainingFileKind | null = has[kind] ? kind : has.video ? "video" : has.guide ? "guide" : null;
  // Dosya değişince (updatedAt) yeni bağlantı alınır
  const urlKey = shown ? trainingFileKey(topic, shown) : null;
  // Önceden alınmış bağlantı varsa beklemeden kullanılır
  const url = urlKey ? (urls[urlKey] ?? peekTrainingFileUrl(urlKey)) : undefined;

  useEffect(() => {
    if (!urlKey || !shown || url) return;
    let cancelled = false;
    loadTrainingFileUrl(topic, shown)
      .then((next) => {
        if (!cancelled) setUrls((current) => ({ ...current, [urlKey]: next }));
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "Dosya açılamadı.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [topic, shown, urlKey, url]);

  const guideKey = trainingFileKey(topic, "guide");
  const guideUrl = urls[guideKey] ?? peekTrainingFileUrl(guideKey);

  /** Kılavuzu yeni sekmede açar ya da indirir (bağlantı yoksa önce alır) */
  async function openGuide(download: boolean) {
    const tab = download ? null : window.open("", "_blank");
    try {
      const link = guideUrl ?? (await loadTrainingFileUrl(topic, "guide"));
      if (download) {
        // Sunucu "indir" diye gönderir: sayfadan çıkılmaz
        const anchor = document.createElement("a");
        anchor.href = `${link}?indir=1`;
        anchor.click();
      } else if (tab) {
        tab.location.href = link;
      } else {
        window.location.href = link;
      }
    } catch (caught) {
      tab?.close();
      setError(caught instanceof Error ? caught.message : "Kılavuz açılamadı.");
    }
  }

  const tabClass = (active: boolean, enabled: boolean) =>
    cn(
      "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] transition-colors",
      active && "bg-accent font-semibold text-foreground",
      !active && enabled && "text-muted-foreground hover:text-foreground",
      !enabled && "cursor-not-allowed text-subtle line-through decoration-1",
    );

  return (
    <div className={cn("flex min-h-0 flex-col gap-2.5", fill && "h-full", className)}>
      {/* Üst çubuk: seçim ve düğmeler */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="İçerik" className="flex gap-0.5 rounded-lg border border-border bg-card p-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={shown === "video"}
            disabled={!has.video}
            title={has.video ? undefined : "Bu başlığa video yüklenmedi"}
            onClick={() => {
              playOnLoad.current = true;
              setKind("video");
            }}
            className={tabClass(shown === "video", has.video)}
          >
            <PlayCircle className="size-4" aria-hidden />
            Video
            {topic.video?.duration ? (
              <span className="font-mono text-xs text-muted-foreground">
                {formatDuration(topic.video.duration)}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={shown === "guide"}
            disabled={!has.guide}
            title={has.guide ? undefined : "Bu başlığa kılavuz yüklenmedi"}
            onClick={() => setKind("guide")}
            className={tabClass(shown === "guide", has.guide)}
          >
            <FileText className="size-4" aria-hidden />
            Kılavuz (PDF)
          </button>
        </div>

        {has.guide && (
          <>
            <Button variant="outline" size="sm" className="h-9" onClick={() => void openGuide(false)}>
              <ExternalLink aria-hidden />
              <span className="hidden sm:inline">Yeni sekmede aç</span>
              <span className="sm:hidden">Aç</span>
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              aria-label="Kılavuzu indir"
              title="Kılavuzu indir"
              onClick={() => void openGuide(true)}
            >
              <Download aria-hidden />
            </Button>
          </>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-pressed={topic.watched}
            onClick={() => onWatchedChange(!topic.watched)}
            className={cn("h-9", topic.watched && "border-ring bg-accent hover:bg-accent")}
          >
            <Check aria-hidden />
            {topic.watched ? "İzlendi" : "İzledim"}
          </Button>
          {actions}
        </div>
      </div>

      {topic.description && (
        <p
          className="line-clamp-2 text-[13px] leading-snug text-muted-foreground"
          title={topic.description}
        >
          {topic.description}
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {/* Görüntü: video ya da sayfa içinde PDF */}
      <div
        className={cn(
          "relative min-h-0 overflow-hidden rounded-xl border border-border",
          fill ? "flex-1" : shown === "guide" ? "h-[70vh]" : "aspect-video",
          shown === "video" ? "bg-black" : "bg-muted",
          fill && "min-h-[320px]",
        )}
      >
        {!shown ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
            Bu başlığa henüz video ya da kılavuz yüklenmedi.
          </div>
        ) : !url ? (
          <div className={cn("flex h-full items-center justify-center text-sm", shown === "video" ? "text-[#d4f1f8]" : "text-muted-foreground")}>
            {error ? "Açılamadı." : shown === "video" ? "Video yükleniyor…" : "Kılavuz yükleniyor…"}
          </div>
        ) : shown === "video" ? (
          <>
            <video
              key={url}
              ref={videoRef}
              src={url}
              controls
              playsInline
              preload={autoPlay ? "auto" : "metadata"}
              controlsList="nodownload"
              onLoadedMetadata={startPlayback}
              onVolumeChange={(event) => {
                if (!event.currentTarget.muted) setMutedByBrowser(false);
              }}
              onEnded={() => {
                if (!topic.watched) onWatchedChange(true);
              }}
              className="absolute inset-0 h-full w-full object-contain"
            >
              Tarayıcın bu videoyu oynatamıyor.
            </video>
            {mutedByBrowser && (
              <button
                type="button"
                onClick={() => {
                  const video = videoRef.current;
                  if (!video) return;
                  video.muted = false;
                  setMutedByBrowser(false);
                  void video.play().catch(() => {});
                }}
                className="absolute top-3 left-3 flex h-9 items-center gap-2 rounded-lg bg-black/70 px-3 text-sm font-medium text-white backdrop-blur transition-colors hover:bg-black/85"
              >
                <Volume2 className="size-4" aria-hidden />
                Sesi aç
              </button>
            )}
          </>
        ) : (
          <iframe
            key={url}
            src={`${url}#view=FitH&toolbar=1`}
            title={`${topic.title} kılavuzu`}
            className="absolute inset-0 h-full w-full bg-white"
          />
        )}
      </div>
    </div>
  );
}
