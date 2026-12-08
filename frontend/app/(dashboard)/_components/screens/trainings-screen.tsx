"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, GraduationCap, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatDuration, type TrainingTopic } from "@/lib/trainings";
import { cn } from "@/lib/utils";

import { useTrainings } from "../training/training-context";
import { WatchDot } from "../training/training-help-button";
import {
  allSections,
  groupPages,
  OTHER_MODULE,
  sectionKeyOf,
} from "../training/training-pages";

/** Liste: Kokpit sayfaları ya da Kokpit dışı programlar (DİA, Outlook…) */
type Area = "kokpit" | "other";
import { TrainingPlayer } from "../training/training-player";

/**
 * Eğitimler: kişinin yetkili olduğu sayfaların videoları ve kılavuzları.
 * Geniş ekranda tek ekran: solda sıkı konu listesi (kendi içinde kayar),
 * sağda video ya da PDF önizleme. Adresle başlık açılabilir: /egitimler?konu=12
 */
export function TrainingsScreen() {
  const { topics, loaded, error, setWatched } = useTrainings();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** Kişi listeden seçti ya da "Sonraki"ye bastı: video kendiliğinden başlar */
  const [picked, setPicked] = useState(false);
  /** Açılan gruplar: ilk açılışta yalnız seçili eğitimin grubu açık */
  const [opened, setOpened] = useState<Set<string> | null>(null);
  /** Seçili alan; boşsa seçili eğitimin alanı */
  const [areaChoice, setAreaChoice] = useState<Area | null>(null);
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
  // Seçili yoksa izlenmemiş ilk başlık, o da yoksa ilki
  const current =
    flat.find((topic) => topic.id === selectedId) ??
    flat.find((topic) => !topic.watched) ??
    flat[0];
  const currentPage = current
    ? ordered.find((section) => section.key === sectionKeyOf(current))
    : undefined;

  const areaOf = (moduleKey: string): Area =>
    moduleKey === OTHER_MODULE.key ? "other" : "kokpit";
  const area: Area = areaChoice ?? (currentPage ? areaOf(currentPage.moduleKey) : "kokpit");
  const areaTopics = (which: Area) =>
    ordered.filter((page) => areaOf(page.moduleKey) === which).flatMap((page) => page.topics);
  const hasOther = areaTopics("other").length > 0;

  // Aramada iki alan birlikte aranır; aramasızken yalnız seçili alan
  const modules = groupPages(
    search ? visiblePages : visiblePages.filter((page) => areaOf(page.moduleKey) === area),
  );
  const openSet = opened ?? new Set(currentPage ? [currentPage.moduleKey] : []);
  const next = current ? flat[flat.indexOf(current) + 1] : undefined;
  const watchedCount = flat.filter((topic) => topic.watched).length;
  const percent = flat.length ? Math.round((100 * watchedCount) / flat.length) : 0;

  function pick(id: number) {
    setSelectedId(id);
    setPicked(true);
    // Seçilen eğitimin grubu açık kalsın ("Sonraki" başka gruba geçebilir)
    const topic = flat.find((item) => item.id === id);
    const section = topic && ordered.find((page) => page.key === sectionKeyOf(topic));
    if (section) {
      setOpened((set) => new Set(set ?? openSet).add(section.moduleKey));
      setAreaChoice(areaOf(section.moduleKey));
    }
    window.history.replaceState(null, "", `?konu=${id}`);
    // Dar ekranda liste üstte kalır; görüntüye kaydır
    if (window.matchMedia("(max-width: 1023px)").matches) {
      playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function toggle(key: string) {
    setOpened((set) => {
      const nextSet = new Set(set ?? openSet);
      if (nextSet.has(key)) nextSet.delete(key);
      else nextSet.add(key);
      return nextSet;
    });
  }

  const areaTab = (which: Area, label: string) => {
    const list = areaTopics(which);
    return (
      <button
        type="button"
        role="tab"
        aria-selected={area === which}
        onClick={() => setAreaChoice(which)}
        className={cn(
          "flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-[13px] whitespace-nowrap transition-colors",
          area === which ? "bg-accent font-semibold" : "text-muted-foreground hover:text-foreground",
        )}
      >
        {label}
        <span className="font-mono text-[11px] font-normal text-muted-foreground">
          {list.filter((topic) => topic.watched).length}/{list.length}
        </span>
      </button>
    );
  };

  return (
    // Geniş ekranda sayfa kaymaz: üst çubuk (80px) ve boşluklar dışındaki yükseklik
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-9.25rem)]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Eğitimler</h1>
          <p className="hidden truncate text-[13px] text-muted-foreground md:block">
            Yetkili olduğun sayfaların ve diğer programların videoları ile kılavuzları.
          </p>
        </div>
        {flat.length > 0 && (
          <div className="flex items-center gap-2.5 text-[13px] text-muted-foreground">
            <span>
              İzlediklerin{" "}
              <strong className="font-mono text-foreground">
                {watchedCount}/{flat.length}
              </strong>
            </span>
            <span className="block h-1.5 w-28 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className="block h-full rounded-full bg-ring" style={{ width: `${percent}%` }} />
            </span>
          </div>
        )}
      </div>

      {!loaded ? (
        <div className="flex min-h-[30vh] flex-1 items-center justify-center">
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
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
          {/* Konu listesi: kendi içinde kayar */}
          <nav
            aria-label="Eğitim konuları"
            className="flex max-h-[45vh] min-h-0 flex-col rounded-xl border border-border bg-card lg:max-h-none"
          >
            {hasOther && (
              <div className="border-b border-border p-2 pb-0">
                <div role="tablist" aria-label="Alan" className="flex gap-0.5 rounded-lg border border-border bg-card p-0.5">
                  {areaTab("kokpit", "Kokpit")}
                  {areaTab("other", "Diğerleri")}
                </div>
              </div>
            )}
            <label className="relative block border-b border-border p-2">
              <span className="sr-only">Sayfa ya da konu ara</span>
              <Search className="pointer-events-none absolute top-1/2 left-4.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Sayfa ya da konu ara"
                className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-8 text-[13px] outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
              {modules.length === 0 && (
                <p className="px-2 py-4 text-sm text-muted-foreground">Aramana uyan konu yok.</p>
              )}

              {modules.map((module) => {
                const moduleTopics = module.pages.flatMap((page) => page.topics);
                const isOpen = Boolean(search) || openSet.has(module.key);
                return (
                  <div key={module.key} className="flex flex-col">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggle(module.key)}
                      className="flex h-8 items-center gap-1.5 rounded-md px-1.5 text-left text-[13px] font-semibold hover:bg-muted"
                    >
                      {isOpen ? (
                        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      ) : (
                        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      )}
                      <span className="flex-1 truncate">{module.title}</span>
                      <span className="font-mono text-[11px] font-medium text-muted-foreground">
                        {moduleTopics.filter((topic) => topic.watched).length}/{moduleTopics.length}
                      </span>
                    </button>

                    {isOpen &&
                      module.pages.map((page) => {
                        // Sayfanın tek başlığı genel tanıtımsa sayfa adıyla tek satır;
                        // başka adlı başlıklarda (DİA › Fatura kesme) başlık adı görünür
                        const single =
                          page.topics.length === 1 && page.topics[0].title === "Sayfa tanıtımı";
                        return (
                          <div key={page.key} className="flex flex-col">
                            {!single && (
                              <div className="truncate pt-1 pr-2 pl-6 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                                {page.label}
                              </div>
                            )}
                            {page.topics.map((topic) => (
                              <button
                                key={topic.id}
                                type="button"
                                onClick={() => pick(topic.id)}
                                aria-current={topic.id === current.id ? "true" : undefined}
                                title={single ? `${page.label} › ${topic.title}` : topic.title}
                                className={cn(
                                  "flex h-8 items-center gap-2 rounded-md pr-2 pl-6 text-left text-[13px] transition-colors hover:bg-muted",
                                  topic.id === current.id && "bg-accent font-semibold hover:bg-accent",
                                )}
                              >
                                <WatchDot watched={topic.watched} />
                                <span className="min-w-0 flex-1 truncate">
                                  {single ? page.label : topic.title}
                                </span>
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  {formatDuration(topic.video?.duration) || (topic.video ? "Video" : topic.guide ? "PDF" : "")}
                                </span>
                              </button>
                            ))}
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </div>
          </nav>

          {/* Görüntü: başlık, düğmeler üstte; video ya da PDF kalan yüksekliği doldurur */}
          <section
            ref={playerRef}
            aria-label="Seçili eğitim"
            className="flex h-[85dvh] min-h-0 scroll-mt-4 flex-col gap-2.5 rounded-xl border border-border bg-card p-3 lg:h-auto"
          >
            <div className="flex min-w-0 items-baseline gap-2">
              <h2 className="truncate text-base font-semibold">
                {currentPage?.label}
                {current.title !== "Sayfa tanıtımı" && (
                  <span className="font-normal text-muted-foreground"> › {current.title}</span>
                )}
              </h2>
              <span className="shrink-0 text-xs text-muted-foreground">{currentPage?.moduleTitle}</span>
            </div>

            <TrainingPlayer
              fill
              // Sayfa ilk açılınca başlamaz; listeden seçince ya da "Sonraki"de başlar
              autoPlay={picked}
              className="min-h-0 flex-1"
              topic={current}
              onWatchedChange={(watched) => void setWatched(current.id, watched)}
              actions={
                next && (
                  <Button size="sm" className="h-9" onClick={() => pick(next.id)} title={`Sonraki: ${next.title}`}>
                    Sonraki
                    <ChevronRight aria-hidden />
                  </Button>
                )
              }
            />
          </section>
        </div>
      )}
    </div>
  );
}
