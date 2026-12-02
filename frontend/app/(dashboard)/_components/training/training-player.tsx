"use client";

import { useEffect, useState } from "react";
import { Check, FileText, VideoOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fetchTrainingFileUrl, type TrainingTopic } from "@/lib/trainings";
import { cn } from "@/lib/utils";

/**
 * Bir başlığın videosu, açıklaması, kılavuz ve "İzledim" düğmesi.
 * Eğitimler sayfasında ve "Nasıl kullanılır?" panelinde aynı görünür.
 */
export function TrainingPlayer({
  topic,
  onWatchedChange,
  footer,
  className,
}: {
  topic: TrainingTopic;
  onWatchedChange: (watched: boolean) => void;
  /** Düğmelerin yanında (ör. "Sonraki") */
  footer?: React.ReactNode;
  className?: string;
}) {
  const [video, setVideo] = useState<{ key: string; url: string } | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [guideError, setGuideError] = useState<string | null>(null);

  // Dosya değişince (updatedAt) yeni bağlantı alınır
  const videoKey = topic.video ? `${topic.id}-${topic.updatedAt}` : null;

  useEffect(() => {
    if (!videoKey) return;
    let cancelled = false;

    fetchTrainingFileUrl(topic.id, "video")
      .then((url) => {
        if (!cancelled) {
          setVideo({ key: videoKey, url });
          setVideoError(null);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setVideoError(
            error instanceof Error ? error.message : "Video açılamadı.",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [topic.id, videoKey]);

  // Başlık değişince eski hata görünmesin
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGuideError(null);
  }, [topic.id]);

  async function openGuide() {
    setGuideError(null);
    // Açılır pencere engeline takılmamak için sekme tıklama anında açılır
    const tab = window.open("", "_blank");
    try {
      const url = await fetchTrainingFileUrl(topic.id, "guide");
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (error) {
      tab?.close();
      setGuideError(
        error instanceof Error ? error.message : "Kılavuz açılamadı.",
      );
    }
  }

  const currentUrl = video && video.key === videoKey ? video.url : null;

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {topic.video ? (
        <div className="overflow-hidden rounded-xl bg-[#06323d]">
          {currentUrl ? (
            <video
              key={currentUrl}
              src={currentUrl}
              controls
              playsInline
              preload="metadata"
              controlsList="nodownload"
              onEnded={() => {
                if (!topic.watched) onWatchedChange(true);
              }}
              className="aspect-video w-full bg-black"
            >
              Tarayıcın bu videoyu oynatamıyor.
            </video>
          ) : (
            <div className="flex aspect-video w-full items-center justify-center px-6 text-center text-sm text-[#d4f1f8]">
              {videoError ?? "Video yükleniyor…"}
            </div>
          )}
        </div>
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/50 px-6 text-center text-sm text-muted-foreground">
          <VideoOff className="size-6" aria-hidden />
          Bu başlığın videosu henüz yok. Kılavuzu açabilirsin.
        </div>
      )}

      {topic.description && (
        <p className="text-sm leading-relaxed whitespace-pre-line">
          {topic.description}
        </p>
      )}

      {guideError && (
        <p role="alert" className="text-sm text-destructive">
          {guideError}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="lg"
          aria-pressed={topic.watched}
          onClick={() => onWatchedChange(!topic.watched)}
          className={cn(
            "h-10 px-3.5",
            topic.watched && "border-ring bg-accent hover:bg-accent",
          )}
        >
          <Check aria-hidden />
          {topic.watched ? "İzlendi" : "İzledim olarak işaretle"}
        </Button>

        {topic.guide && (
          <Button
            variant="outline"
            size="lg"
            className="h-10 px-3.5"
            onClick={openGuide}
          >
            <FileText aria-hidden />
            Kılavuzu aç (PDF)
          </Button>
        )}

        {footer && <div className="ml-auto">{footer}</div>}
      </div>
    </div>
  );
}
