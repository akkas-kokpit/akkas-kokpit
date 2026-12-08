"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CirclePlay } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import {
  formatDuration,
  loadTrainingFileUrl,
  sameTitle,
  type TrainingTopic,
} from "@/lib/trainings";
import { cn } from "@/lib/utils";

import { useTrainings } from "./training-context";
import { findTrainingPage } from "./training-pages";
import { TrainingPlayer } from "./training-player";

/**
 * Üst çubuktaki "Nasıl kullanılır?" düğmesi. Yalnızca açık sayfanın
 * eğitimi varsa görünür; panel açık sekmenin videosuyla açılır.
 */
export function TrainingHelpButton() {
  const pathname = usePathname();
  const { topics, activeTab, setWatched } = useTrainings();
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Menüdeki sayfalar ve menü dışındaki Bildirimler, Profilim
  const page = findTrainingPage(pathname);
  const pageTopics = page
    ? topics
      .filter((topic) => topic.pageHref === page.href && topic.showInPage)
      .sort((a, b) => a.sortOrder - b.sortOrder)
    : [];

  // Sayfa açılınca videoların (yoksa kılavuzun) bağlantısı önceden alınır:
  // "Nasıl kullanılır?"a basınca video beklemeden başlar
  const prefetchKey = pageTopics
    .map((topic) => `${topic.id}:${topic.updatedAt}:${topic.video ? "v" : topic.guide ? "g" : ""}`)
    .join(",");
  useEffect(() => {
    for (const topic of pageTopics) {
      const kind = topic.video ? "video" : topic.guide ? "guide" : null;
      if (kind) void loadTrainingFileUrl(topic, kind).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefetchKey]);

  if (!page || pageTopics.length === 0) return null;

  // Açık sekmeyle aynı adı taşıyan başlık; yoksa sayfanın ilk başlığı
  const tabTopic =
    activeTab && activeTab.pathname === pathname
      ? pageTopics.find((topic) => sameTitle(topic.title, activeTab.label))
      : undefined;
  const current: TrainingTopic =
    pageTopics.find((topic) => topic.id === selectedId) ??
    tabTopic ??
    pageTopics[0];

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSelectedId(null);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${page.label} nasıl kullanılır?`}
        className="flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-2.5 text-sm font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:h-[50px] sm:px-4"
      >
        <CirclePlay className="size-5 text-sidebar-primary" aria-hidden />
        <span className="sr-only sm:not-sr-only">Nasıl kullanılır?</span>
      </button>

      {open && (
        <SidePanel
          label={`${page.label} eğitimi`}
          onClose={() => setOpen(false)}
          size="xl"
        >
          {/* Tek ekran: üstte başlık, konular ve düğmeler; altta video ya da PDF */}
          <div className="flex h-dvh flex-col gap-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-10">
              <h2 className="text-base font-semibold">
                {page.label}
                {current.title !== "Sayfa tanıtımı" && (
                  <span className="font-normal text-muted-foreground"> › {current.title}</span>
                )}
              </h2>
              <Link
                href={`/egitimler?konu=${current.id}`}
                onClick={() => setOpen(false)}
                className="text-[13px] font-medium text-primary underline-offset-4 hover:underline dark:text-ring"
              >
                Tüm eğitimler →
              </Link>
            </div>

            {pageTopics.length > 1 && (
              <div role="tablist" aria-label="Bu sayfadaki konular" className="flex flex-wrap gap-1.5">
                {pageTopics.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    role="tab"
                    aria-selected={topic.id === current.id}
                    onClick={() => setSelectedId(topic.id)}
                    className={cn(
                      "flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors",
                      topic.id === current.id
                        ? "border-ring bg-accent font-semibold"
                        : "border-border hover:bg-muted",
                    )}
                  >
                    <WatchDot watched={topic.watched} />
                    {topic.title}
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {formatDuration(topic.video?.duration) || (topic.video ? "Video" : topic.guide ? "PDF" : "")}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <TrainingPlayer
              fill
              // "Nasıl kullanılır?" açılınca ya da konu seçilince video kendiliğinden başlar
              autoPlay
              className="min-h-0 flex-1"
              topic={current}
              onWatchedChange={(watched) => void setWatched(current.id, watched)}
            />
          </div>
        </SidePanel>
      )}
    </>
  );
}

/** İzlendiyse dolu, değilse boş halka */
export function WatchDot({ watched }: { watched: boolean }) {
  return (
    <span
      aria-label={watched ? "İzlendi" : "İzlenmedi"}
      role="img"
      className={cn(
        "size-3 shrink-0 rounded-full",
        watched ? "bg-ring" : "border-2 border-ring",
      )}
    />
  );
}
