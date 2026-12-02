"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  fetchAllTrainings,
  formatDuration,
  reorderTrainings,
  type TrainingTopic,
} from "@/lib/trainings";
import { cn } from "@/lib/utils";

import { useTrainings } from "../training/training-context";
import {
  TrainingTopicPanel,
  type TopicPanelState,
} from "../training/training-topic-panel";
import {
  allSections,
  categoryNames,
  groupPages,
  OTHER_MODULE,
  PAGE_SECTIONS,
  placeGroup,
  sectionKeyOf,
  type TrainingSection,
} from "../training/training-pages";

type Filter = "all" | "missing";

/** Video ya da kılavuzu eksik başlık */
const isMissing = (topic: TrainingTopic) => !topic.video || !topic.guide;

/**
 * Eğitim İçerikleri: menüdeki her sayfanın alt başlıkları, videoları ve
 * kılavuzları. Satıra tıklayınca sağda düzenleme paneli açılır.
 */
export function TrainingAdminScreen() {
  const { refresh: refreshViewer } = useTrainings();
  const [topics, setTopics] = useState<TrainingTopic[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<TopicPanelState | null>(null);

  const load = useCallback(async () => {
    try {
      setTopics(await fetchAllTrainings());
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Liste yüklenemedi.");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  /** Panelde bir şey değişti: listeyi ve herkesin gördüğü eğitimleri yenile */
  const handleChanged = useCallback(
    (topic: TrainingTopic | null, removedId?: number) => {
      setTopics((list) => {
        if (removedId) return list.filter((item) => item.id !== removedId);
        if (!topic) return list;
        const exists = list.some((item) => item.id === topic.id);
        return exists
          ? list.map((item) =>
            item.id === topic.id ? { ...item, ...topic, watchCount: item.watchCount } : item,
          )
          : [...list, { ...topic, watchCount: 0 }];
      });
      void refreshViewer();
    },
    [refreshViewer],
  );

  // Bölüm (sayfa ya da konu) → başlıklar
  const byPage = useMemo(() => {
    const map = new Map<string, TrainingTopic[]>();
    for (const topic of topics) {
      const key = sectionKeyOf(topic);
      const list = map.get(key) ?? [];
      list.push(topic);
      map.set(key, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
    return map;
  }, [topics]);

  const search = query.trim().toLocaleLowerCase("tr-TR");
  const sections = allSections(topics);
  const rows = sections.map((page) => {
    let pageTopics = byPage.get(page.key) ?? [];
    if (search && !page.label.toLocaleLowerCase("tr-TR").includes(search)) {
      pageTopics = pageTopics.filter((topic) =>
        topic.title.toLocaleLowerCase("tr-TR").includes(search),
      );
      if (pageTopics.length === 0) return null;
    }
    if (filter === "missing") {
      const all = byPage.get(page.key) ?? [];
      if (all.length > 0) {
        pageTopics = pageTopics.filter(isMissing);
        if (pageTopics.length === 0) return null;
      }
    }
    return { ...page, topics: pageTopics, total: (byPage.get(page.key) ?? []).length };
  }).filter((row): row is TrainingSection & { topics: TrainingTopic[]; total: number } => row !== null);

  const modules = groupPages(rows);
  const showOtherEmpty =
    filter === "all" && !search && !modules.some((module) => module.key === OTHER_MODULE.key);
  const pagesWithoutTopic = PAGE_SECTIONS.filter((page) => !byPage.has(page.key)).length;
  // Menüden kalkmış sayfaların başlıkları sayılmaz
  const knownTopics = topics.filter((topic) =>
    sections.some((section) => section.key === sectionKeyOf(topic)),
  );

  async function move(section: TrainingSection, id: number, direction: -1 | 1) {
    const list = byPage.get(section.key) ?? [];
    const index = list.findIndex((topic) => topic.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;

    const ids = list.map((topic) => topic.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];

    setTopics((all) =>
      all.map((topic) =>
        ids.includes(topic.id) ? { ...topic, sortOrder: ids.indexOf(topic.id) } : topic,
      ),
    );
    try {
      await reorderTrainings(placeGroup(section.place), ids);
      void refreshViewer();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Sıra kaydedilemedi.");
      void load();
    }
  }

  const tabClass = (active: boolean) =>
    cn(
      "h-8 rounded-md px-3.5 text-[13px] transition-colors",
      active ? "bg-accent font-semibold" : "text-muted-foreground hover:text-foreground",
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-3xl flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Eğitim İçerikleri</h1>
          <p className="text-sm text-muted-foreground">
            Menüdeki her sayfaya alt başlıklar ekle, her başlığa video ve PDF
            kılavuz yükle. Çalışanlar bunları Eğitimler sayfasında ve sayfanın
            üstündeki &quot;Nasıl kullanılır?&quot; düğmesinde görür. DİA, Outlook
            gibi Kokpit dışı programların eğitimleri en altta, Diğer programlar
            bölümünde durur.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="lg"
            className="h-10 px-4"
            onClick={() => setPanel({ mode: "create", kind: "category" })}
          >
            <Plus aria-hidden />
            Diğer program eğitimi
          </Button>
          <Button size="lg" className="h-10 px-4" onClick={() => setPanel({ mode: "create" })}>
            <Plus aria-hidden />
            Alt başlık ekle
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Başlık" value={knownTopics.length} />
        <Stat label="Videosu var" value={knownTopics.filter((topic) => topic.video).length} />
        <Stat label="Kılavuzu var" value={knownTopics.filter((topic) => topic.guide).length} />
        <Stat
          label="Başlığı olmayan sayfa"
          value={pagesWithoutTopic}
          warning={pagesWithoutTopic > 0}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Süzgeç" className="flex gap-0.5 rounded-lg border border-border bg-card p-1">
          <button type="button" role="tab" aria-selected={filter === "all"} onClick={() => setFilter("all")} className={tabClass(filter === "all")}>
            Tümü
          </button>
          <button type="button" role="tab" aria-selected={filter === "missing"} onClick={() => setFilter("missing")} className={tabClass(filter === "missing")}>
            Eksik olanlar
          </button>
        </div>
        <label className="relative block w-full max-w-72">
          <span className="sr-only">Sayfa ya da başlık ara</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Sayfa ya da başlık ara"
            className="h-10 w-full rounded-lg border border-input bg-background pr-3 pl-9 text-sm outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {!loaded ? (
        <div className="flex min-h-[30vh] items-center justify-center">
          <div className="size-8 animate-spin rounded-full border-[3px] border-border border-t-foreground" />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead>
              <tr className="bg-muted text-left text-xs font-semibold text-muted-foreground">
                <th scope="col" className="px-4 py-3 font-semibold">Sayfa</th>
                <th scope="col" className="px-4 py-3 font-semibold">Alt başlık</th>
                <th scope="col" className="px-4 py-3 font-semibold">Video</th>
                <th scope="col" className="px-4 py-3 font-semibold">Kılavuz</th>
                <th scope="col" className="px-4 py-3 font-semibold">İzleyen</th>
                <th scope="col" className="px-4 py-3 font-semibold">Güncelleme</th>
                <th scope="col" className="w-24 px-4 py-3"><span className="sr-only">Sıra</span></th>
              </tr>
            </thead>
            {modules.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    {filter === "missing" ? "Eksik içerik yok." : "Aramana uyan sayfa yok."}
                  </td>
                </tr>
              </tbody>
            )}
            {modules.map((module) => (
              <tbody key={module.key}>
                <tr>
                  <th colSpan={7} scope="colgroup" className="border-t border-border px-4 pt-4 pb-2 text-left text-[13px] font-bold">
                    {module.title}
                  </th>
                </tr>
                {module.pages.map((page) =>
                  page.topics.length === 0 ? (
                    <tr key={page.key} className="border-t border-border/60">
                      <td className="px-4 py-2.5 text-muted-foreground">{page.label}</td>
                      <td colSpan={6} className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => setPanel({ mode: "create", place: page.place })}
                          className="inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline dark:text-ring"
                        >
                          <Plus className="size-4" aria-hidden />
                          Başlık ekle
                        </button>
                      </td>
                    </tr>
                  ) : (
                    page.topics.map((topic, index) => (
                      <tr
                        key={topic.id}
                        className={cn(
                          "cursor-pointer border-t border-border/60 transition-colors hover:bg-muted/60",
                          panel?.mode === "edit" && panel.id === topic.id && "bg-accent hover:bg-accent",
                        )}
                        onClick={() => setPanel({ mode: "edit", id: topic.id })}
                      >
                        <td className="px-4 py-2.5 align-top text-muted-foreground">
                          {index === 0 && (
                            <span className="flex flex-col items-start gap-1">
                              {page.label}
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setPanel({ mode: "create", place: page.place });
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline dark:text-ring"
                              >
                                <Plus className="size-3.5" aria-hidden />
                                Alt başlık
                              </button>
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-medium">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setPanel({ mode: "edit", id: topic.id });
                            }}
                            className="text-left underline-offset-4 hover:underline"
                          >
                            {topic.title}
                          </button>
                          {!topic.showInPage && (
                            <span className="ml-2 text-xs font-normal text-muted-foreground">
                              (sayfada gizli)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <Pill ok={Boolean(topic.video)}>
                            {topic.video ? `Var${topic.video.duration ? ` · ${formatDuration(topic.video.duration)}` : ""}` : "Eksik"}
                          </Pill>
                        </td>
                        <td className="px-4 py-2.5">
                          <Pill ok={Boolean(topic.guide)}>{topic.guide ? "Var · PDF" : "Eksik"}</Pill>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-muted-foreground">
                          {topic.watchCount ?? 0}
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {new Date(topic.updatedAt).toLocaleDateString("tr-TR")}
                        </td>
                        <td className="px-4 py-2.5">
                          {page.total > 1 && filter === "all" && !search && (
                            <span className="flex gap-1">
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`${topic.title} yukarı`}
                                disabled={index === 0}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void move(page, topic.id, -1);
                                }}
                              >
                                <ArrowUp aria-hidden />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`${topic.title} aşağı`}
                                disabled={index === page.topics.length - 1}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void move(page, topic.id, 1);
                                }}
                              >
                                <ArrowDown aria-hidden />
                              </Button>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  ),
                )}
              </tbody>
            ))}
            {showOtherEmpty && (
              <tbody>
                <tr>
                  <th colSpan={7} scope="colgroup" className="border-t border-border px-4 pt-4 pb-2 text-left text-[13px] font-bold">
                    {OTHER_MODULE.title}
                  </th>
                </tr>
                <tr className="border-t border-border/60">
                  <td className="px-4 py-2.5 text-muted-foreground">DİA, Outlook…</td>
                  <td colSpan={6} className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => setPanel({ mode: "create", kind: "category" })}
                      className="inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline dark:text-ring"
                    >
                      <Plus className="size-4" aria-hidden />
                      Konu ekle
                    </button>
                  </td>
                </tr>
              </tbody>
            )}
          </table>
        </div>
      )}

      {panel && (
        <TrainingTopicPanel
          state={panel}
          topic={panel.mode === "edit" ? topics.find((topic) => topic.id === panel.id) ?? null : null}
          categories={categoryNames(topics)}
          onClose={() => setPanel(null)}
          onChanged={(topic, removedId) => {
            handleChanged(topic, removedId);
            if (removedId) setPanel(null);
            // Yeni başlık kaydedilince panel o başlıkta açık kalır: dosya yüklenebilsin
            else if (topic && panel.mode === "create") setPanel({ mode: "edit", id: topic.id });
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, warning = false }: { label: string; value: number; warning?: boolean }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-xl border px-4 py-3",
        warning ? "border-warning-border bg-warning-muted text-warning" : "border-border bg-card",
      )}
    >
      <span className={cn("text-sm", !warning && "text-muted-foreground")}>{label}</span>
      <strong className="font-mono text-2xl">{value}</strong>
    </div>
  );
}

function Pill({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        ok ? "bg-accent text-accent-foreground" : "border border-warning-border bg-warning-muted text-warning",
      )}
    >
      {children}
    </span>
  );
}
