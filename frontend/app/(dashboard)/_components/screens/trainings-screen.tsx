"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, GraduationCap, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatDuration, type TrainingTopic } from "@/lib/trainings";
import { cn } from "@/lib/utils";

import { useTrainings } from "../training/training-context";
import { WatchDot } from "../training/training-help-button";
import { allSections, groupPages, sectionKeyOf } from "../training/training-pages";
import { TrainingPlayer } from "../training/training-player";

/**
 * Eğitimler: kişinin yetkili olduğu sayfaların videoları ve kılavuzları.
 * Solda menü grubu › sayfa › alt başlık listesi, sağda oynatıcı.
 * Adresle belirli bir başlık açılabilir: /egitimler?konu=12
 */
export function TrainingsScreen() {
  const { topics, loaded, error, setWatched } = useTrainings();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** Kapatılan menü grupları (varsayılan: hepsi açık) */
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const playerRef = useRef<HTMLElement>(null);

  // Menüdeki sırayla Kokpit sayfaları, sonra Kokpit dışı konular → başlıklar
  // (menüden kalkmış sayfaların başlıkları görünmez)
  const ordered = useMemo(() => {
    const bySection = new Map<string, TrainingTopic[]>();
    for (const topic of topics) {
      const key = sectionKeyOf(topic);
      const list = bySection.get(key) ?? [];
      list.push(topic);
      bySection.set(key, list);
    }
    return allSections(topics)
      .filter((section) => bySection.has(section.key))
      .map((section) => ({
        ...section,
        topics: bySection.get(section.key)!.sort((a, b) => a.sortOrder - b.sortOrder),
      }));
  }, [topics]);

  const flat = useMemo(() => ordered.flatMap((page) => page.topics), [ordered]);

  // Adresteki ?konu=… ilk açılışta seçilir
  useEffect(() => {
    const fromUrl = Number(new URLSearchParams(window.location.search).get("konu"));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (fromUrl) setSelectedId(fromUrl);
  }, []);

  const search = query.trim().toLocaleLowerCase("tr-TR");
  const visiblePages = search
    ? ordered
      .map((page) => ({
        ...page,
        topics: page.label.toLocaleLowerCase("tr-TR").includes(search)
          ? page.topics
          : page.topics.filter((topic) =>
            topic.title.toLocaleLowerCase("tr-TR").includes(search),
          ),
      }))
      .filter((page) => page.topics.length > 0)
    : ordered;
  const modules = groupPages(visiblePages);

  // Seçili yoksa izlenmemiş ilk başlık, o da yoksa ilki
  const current =
    flat.find((topic) => topic.id === selectedId) ??
    flat.find((topic) => !topic.watched) ??
    flat[0];
  const currentPage = current
    ? ordered.find((section) => section.key === sectionKeyOf(current))
    : undefined;
  const next = current ? flat[flat.indexOf(current) + 1] : undefined;
  const watchedCount = flat.filter((topic) => topic.watched).length;

  function pick(id: number) {
    setSelectedId(id);
    window.history.replaceState(null, "", `?konu=${id}`);
    // Telefonda liste üstte kalır; oynatıcıya kaydır
    if (window.matchMedia("(max-width: 1023px)").matches) {
      playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Eğitimler</h1>
          <p className="text-sm text-muted-foreground">
            Kullandığın Kokpit sayfalarının ve diğer programların kısa videoları
            ile kılavuzları. Kokpit&apos;te yalnızca yetkin olan sayfalar listelenir.
          </p>
        </div>

        {flat.length > 0 && (
          <div className="flex w-full max-w-60 flex-col gap-1.5 rounded-xl border border-border bg-card px-4 py-3">
            <span className="text-sm text-muted-foreground">
              İzlediklerin{" "}
              <strong className="font-mono text-foreground">
                {watchedCount} / {flat.length}
              </strong>
            </span>
            <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-ring transition-[width]"
                style={{ width: `${Math.round((100 * watchedCount) / flat.length)}%` }}
              />
            </span>
          </div>
        )}
      </div>

      {!loaded ? (
        <div className="flex min-h-[30vh] items-center justify-center">
          <div className="size-8 animate-spin rounded-full border-[3px] border-border border-t-foreground" />
        </div>
      ) : error && flat.length === 0 ? (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : flat.length === 0 || !current ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center">
          <GraduationCap className="size-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">Henüz eğitim eklenmedi.</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Sayfaların videoları eklendikçe burada ve sayfaların üstündeki
            &quot;Nasıl kullanılır?&quot; düğmesinde görünecek.
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
          <nav
            aria-label="Eğitim konuları"
            className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-3 lg:sticky lg:top-0"
          >
            <label className="relative mb-1.5 block">
              <span className="sr-only">Sayfa ya da konu ara</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Sayfa ya da konu ara"
                className="h-10 w-full rounded-lg border border-input bg-background pr-3 pl-9 text-sm outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            {modules.length === 0 && (
              <p className="px-2 py-4 text-sm text-muted-foreground">
                Aramana uyan konu yok.
              </p>
            )}

            {modules.map((module) => {
              const moduleTopics = module.pages.flatMap((page) => page.topics);
              const isOpen = Boolean(search) || !closed.has(module.key);
              return (
                <div key={module.key} className="flex flex-col">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setClosed((set) => {
                        const nextSet = new Set(set);
                        if (nextSet.has(module.key)) nextSet.delete(module.key);
                        else nextSet.add(module.key);
                        return nextSet;
                      })
                    }
                    className="flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-left text-sm font-semibold hover:bg-muted"
                  >
                    <ChevronDown
                      className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !isOpen && "-rotate-90")}
                      aria-hidden
                    />
                    <span className="flex-1">{module.title}</span>
                    <span className="font-mono text-xs font-medium text-muted-foreground">
                      {moduleTopics.filter((topic) => topic.watched).length}/{moduleTopics.length}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="flex flex-col gap-0.5 pb-2 pl-3">
                      {module.pages.map((page) => (
                        <div key={page.key} className="flex flex-col gap-0.5">
                          <div className="px-2.5 pt-2 pb-1 text-xs font-semibold text-muted-foreground">
                            {page.label}
                          </div>
                          {page.topics.map((topic) => (
                            <button
                              key={topic.id}
                              type="button"
                              onClick={() => pick(topic.id)}
                              aria-current={topic.id === current.id ? "true" : undefined}
                              className={cn(
                                "flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-muted",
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
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <section
            ref={playerRef}
            aria-label="Seçili eğitim"
            className="flex scroll-mt-4 flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <span className="text-sm text-muted-foreground">
                {currentPage?.moduleTitle} › {currentPage?.label}
              </span>
              <h2 className="text-xl font-semibold">{current.title}</h2>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <TrainingPlayer
                topic={current}
                onWatchedChange={(watched) => void setWatched(current.id, watched)}
                footer={
                  next && (
                    <Button size="lg" className="h-10 px-4" onClick={() => pick(next.id)}>
                      Sonraki: {next.title} →
                    </Button>
                  )
                }
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
