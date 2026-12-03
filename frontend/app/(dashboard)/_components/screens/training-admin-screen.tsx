"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Search } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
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
/** Tablo: Kokpit sayfaları ya da Kokpit dışı programlar (DİA, Outlook…) */
type Area = "kokpit" | "other";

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
  const [area, setArea] = useState<Area>("kokpit");
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<TopicPanelState | null>(null);
  /** Açık panelde kaydedilmemiş değişiklik ya da süren yükleme var mı */
  const [panelDirty, setPanelDirty] = useState(false);
  /** Kaydedilmemiş değişiklik varken istenen panel (onay bekliyor) */
  const [pendingPanel, setPendingPanel] = useState<{ next: TopicPanelState | null } | null>(null);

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

  const areaOf = (moduleKey: string): Area =>
    moduleKey === OTHER_MODULE.key ? "other" : "kokpit";
  // Aramada iki alan birlikte aranır
  const modules = groupPages(search ? rows : rows.filter((row) => areaOf(row.moduleKey) === area));
  const showOtherEmpty =
    area === "other" &&
    filter === "all" &&
    !search &&
    !modules.some((module) => module.key === OTHER_MODULE.key);
  const areaCount = (which: Area) =>
    topics.filter((topic) => (topic.pageHref ? "kokpit" : "other") === which).length;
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

  /**
   * Panel açma / değiştirme: panelde kaydedilmemiş değişiklik ya da süren
   * yükleme varsa önce sorulur, bir anda kapanmaz.
   */
  function openPanel(next: TopicPanelState | null) {
    if (panelDirty) {
      setPendingPanel({ next });
      return;
    }
    setPanel(next);
  }

  const tabClass = (active: boolean) =>
    cn(
      "h-7 rounded-md px-3 text-[13px] transition-colors",
      active ? "bg-accent font-semibold" : "text-muted-foreground hover:text-foreground",
    );

  const missingCount = knownTopics.filter(isMissing).length;

  return (
    // Geniş ekranda tek ekran: tablo kendi içinde kayar, başlık satırı sabit
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-9.25rem)]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Eğitim İçerikleri</h1>
          <div className="flex flex-wrap gap-1.5 text-[12px]">
            <Chip label="Başlık" value={knownTopics.length} />
            <Chip label="Video" value={knownTopics.filter((topic) => topic.video).length} />
            <Chip label="Kılavuz" value={knownTopics.filter((topic) => topic.guide).length} />
            <Chip label="Eksik dosya" value={missingCount} warning={missingCount > 0} />
            <Chip label="Başlıksız sayfa" value={pagesWithoutTopic} warning={pagesWithoutTopic > 0} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => {
              setArea("other");
              openPanel({ mode: "create", kind: "category" });
            }}
          >
            <Plus aria-hidden />
            Diğer program eğitimi
          </Button>
          <Button size="sm" className="h-9" onClick={() => openPanel({ mode: "create" })}>
            <Plus aria-hidden />
            Alt başlık ekle
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Alan" className="flex gap-0.5 rounded-lg border border-border bg-card p-0.5">
          {(
            [
              ["kokpit", "Kokpit"],
              ["other", "Diğer programlar"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={area === value}
              onClick={() => setArea(value)}
              className={tabClass(area === value)}
            >
              {label}
              <span className="ml-1.5 font-mono text-[11px] font-normal text-muted-foreground">
                {areaCount(value)}
              </span>
            </button>
          ))}
        </div>
        <div role="tablist" aria-label="Süzgeç" className="flex gap-0.5 rounded-lg border border-border bg-card p-0.5">
          <button type="button" role="tab" aria-selected={filter === "all"} onClick={() => setFilter("all")} className={tabClass(filter === "all")}>
            Tümü
          </button>
          <button type="button" role="tab" aria-selected={filter === "missing"} onClick={() => setFilter("missing")} className={tabClass(filter === "missing")}>
            Eksik olanlar
          </button>
        </div>
        <label className="relative block w-full max-w-64">
          <span className="sr-only">Sayfa ya da başlık ara</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Sayfa ya da başlık ara"
            className="h-8 w-full rounded-md border border-input bg-background pr-3 pl-8 text-[13px] outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      {!loaded ? (
        <div className="flex min-h-[30vh] flex-1 items-center justify-center">
          <div className="size-8 animate-spin rounded-full border-[3px] border-border border-t-foreground" />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[820px] border-collapse text-[13px]">
            <thead className="sticky top-0 z-10 bg-muted">
              <tr className="text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                <th scope="col" className="px-3 py-2 font-semibold">Sayfa</th>
                <th scope="col" className="px-3 py-2 font-semibold">Alt başlık</th>
                <th scope="col" className="px-3 py-2 font-semibold">Video</th>
                <th scope="col" className="px-3 py-2 font-semibold">Kılavuz</th>
                <th scope="col" className="px-3 py-2 font-semibold">İzleyen</th>
                <th scope="col" className="px-3 py-2 font-semibold">Güncelleme</th>
                <th scope="col" className="w-20 px-3 py-2"><span className="sr-only">Sıra</span></th>
              </tr>
            </thead>
            {modules.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center text-muted-foreground">
                    {filter === "missing" ? "Eksik içerik yok." : "Aramana uyan sayfa yok."}
                  </td>
                </tr>
              </tbody>
            )}
            {modules.map((module) => (
              <tbody key={module.key}>
                <tr>
                  <th colSpan={7} scope="colgroup" className="border-t border-border bg-card px-3 pt-2.5 pb-1 text-left text-[12px] font-bold">
                    {module.title}
                  </th>
                </tr>
                {module.pages.map((page) =>
                  page.topics.length === 0 ? (
                    <tr key={page.key} className="border-t border-border/60">
                      <td className="px-3 py-1.5 text-muted-foreground">{page.label}</td>
                      <td colSpan={6} className="px-3 py-1.5">
                        <button
                          type="button"
                          onClick={() => openPanel({ mode: "create", place: page.place })}
                          className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline dark:text-ring"
                        >
                          <Plus className="size-3.5" aria-hidden />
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
                        onClick={() => openPanel({ mode: "edit", id: topic.id })}
                      >
                        <td className="px-3 py-1.5 align-top text-muted-foreground">
                          {index === 0 && (
                            <span className="flex items-center gap-2">
                              {page.label}
                              <button
                                type="button"
                                title="Bu sayfaya alt başlık ekle"
                                aria-label={`${page.label} sayfasına alt başlık ekle`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openPanel({ mode: "create", place: page.place });
                                }}
                                className="inline-flex size-5 items-center justify-center rounded text-primary hover:bg-accent dark:text-ring"
                              >
                                <Plus className="size-3.5" aria-hidden />
                              </button>
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 font-medium">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openPanel({ mode: "edit", id: topic.id });
                            }}
                            className="text-left underline-offset-4 hover:underline"
                          >
                            {topic.title}
                          </button>
                          {!topic.showInPage && (
                            <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                              (sayfada gizli)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5">
                          <Pill ok={Boolean(topic.video)}>
                            {topic.video ? `Var${topic.video.duration ? ` · ${formatDuration(topic.video.duration)}` : ""}` : "Eksik"}
                          </Pill>
                        </td>
                        <td className="px-3 py-1.5">
                          <Pill ok={Boolean(topic.guide)}>{topic.guide ? "Var · PDF" : "Eksik"}</Pill>
                        </td>
                        <td className="px-3 py-1.5 font-mono text-muted-foreground">
                          {topic.watchCount ?? 0}
                        </td>
                        <td className="px-3 py-1.5 text-muted-foreground">
                          {new Date(topic.updatedAt).toLocaleDateString("tr-TR")}
                        </td>
                        <td className="px-3 py-1">
                          {page.total > 1 && filter === "all" && !search && (
                            <span className="flex gap-0.5">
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
                  <th colSpan={7} scope="colgroup" className="border-t border-border bg-card px-3 pt-2.5 pb-1 text-left text-[12px] font-bold">
                    {OTHER_MODULE.title}
                  </th>
                </tr>
                <tr className="border-t border-border/60">
                  <td className="px-3 py-1.5 text-muted-foreground">DİA, Outlook…</td>
                  <td colSpan={6} className="px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => openPanel({ mode: "create", kind: "category" })}
                      className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline dark:text-ring"
                    >
                      <Plus className="size-3.5" aria-hidden />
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
          // Her başlık kendi panelinde açılır: eski formun yazıları karışmaz
          key={panel.mode === "edit" ? `edit-${panel.id}` : `create-${JSON.stringify(panel)}`}
          state={panel}
          topic={panel.mode === "edit" ? topics.find((topic) => topic.id === panel.id) ?? null : null}
          categories={categoryNames(topics)}
          onDirtyChange={setPanelDirty}
          onClose={() => {
            setPanelDirty(false);
            setPanel(null);
          }}
          onChanged={(topic, removedId) => {
            handleChanged(topic, removedId);
            if (removedId) {
              setPanelDirty(false);
              setPanel(null);
            }
            // Yeni başlık kaydedilince panel o başlıkta açık kalır: dosya yüklenebilsin
            else if (topic && panel.mode === "create") setPanel({ mode: "edit", id: topic.id });
          }}
        />
      )}

      <ConfirmDialog
        open={pendingPanel !== null}
        title="Kaydedilmemiş değişiklik var"
        description="Açık başlıkta kaydetmediğin değişiklik ya da süren bir yükleme var. Yine de başka başlığa geçilsin mi?"
        confirmLabel="Kaydetmeden geç"
        destructive
        onConfirm={() => {
          const next = pendingPanel?.next ?? null;
          setPendingPanel(null);
          setPanelDirty(false);
          setPanel(next);
        }}
        onCancel={() => setPendingPanel(null)}
      />
    </div>
  );
}

function Chip({ label, value, warning = false }: { label: string; value: number; warning?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5",
        warning ? "border-warning-border bg-warning-muted text-warning" : "border-border bg-card text-muted-foreground",
      )}
    >
      {label}
      <strong className={cn("font-mono", !warning && "text-foreground")}>{value}</strong>
    </span>
  );
}

function Pill({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-px text-[11px] font-semibold whitespace-nowrap",
        ok ? "bg-accent text-accent-foreground" : "border border-warning-border bg-warning-muted text-warning",
      )}
    >
      {children}
    </span>
  );
}
