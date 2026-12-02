"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CirclePlay } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { formatDuration, sameTitle, type TrainingTopic } from "@/lib/trainings";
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
          size="lg"
        >
          <div className="flex flex-col gap-5 p-5 sm:p-6">
            <div className="flex flex-col gap-1 pr-10">
              <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Eğitim · {page.label}
              </span>
              <h2 className="text-lg font-semibold">{current.title}</h2>
            </div>

            <TrainingPlayer
              topic={current}
              onWatchedChange={(watched) => void setWatched(current.id, watched)}
            />

            {pageTopics.length > 1 && (
              <div className="flex flex-col gap-1 border-t border-border pt-4">
                <h3 className="pb-1 text-xs font-semibold text-muted-foreground">
                  Bu sayfadaki konular
                </h3>
                {pageTopics.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => setSelectedId(topic.id)}
                    aria-current={topic.id === current.id ? "true" : undefined}
                    className={cn(
                      "flex min-h-10 items-center gap-3 rounded-lg px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted",
                      topic.id === current.id && "bg-accent font-semibold hover:bg-accent",
                    )}
                  >
                    <WatchDot watched={topic.watched} />
                    <span className="min-w-0 flex-1">{topic.title}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {formatDuration(topic.video?.duration) || (topic.video ? "Video" : topic.guide ? "PDF" : "")}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <Link
              href={`/egitimler?konu=${current.id}`}
              onClick={() => setOpen(false)}
              className="self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              Tüm eğitimleri gör →
            </Link>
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
        "size-3.5 shrink-0 rounded-full",
        watched ? "bg-ring" : "border-2 border-ring",
      )}
    />
  );
}
