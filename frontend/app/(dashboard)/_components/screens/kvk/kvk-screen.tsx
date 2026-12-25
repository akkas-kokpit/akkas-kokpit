"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import {
  FileUp,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { fetchKvkOverview, moveKvkFirms, type KvkOverview } from "@/lib/kvk";
import { cn } from "@/lib/utils";

import { KvkBoard, KvkPill, type KvkToneFilter } from "./kvk-board";
import { KvkContracts } from "./kvk-contracts";
import { KvkFirmView } from "./kvk-firm";
import { KvkSheet } from "./kvk-sheet";
import { KvkExpertsPanel, KvkFirmPanel, KvkImportPanel } from "./kvk-panels";
import {
  errorText,
  isOverdue,
  isSoon,
  KVK_TONE_KEYS,
  KVK_TONES,
  KVK_ZOOM_CLASS,
  kvkTone,
  matchesKvkSearch,
} from "./kvk-shared";

/** Açık sekme: üç sabit sayfadan biri ya da bir firma (id) */
type View = "board" | "contracts" | "sheet" | number;
type Saved = { tabs: number[]; view: View; full: boolean };

const STORAGE_KEY = "kvk-yonetim";
const DEFAULTS: Saved = { tabs: [], view: "board", full: false };

/** Açık sekmeler ve tam ekran tercihi bu tarayıcıda hatırlanır (yalnız firma numaraları) */
function readSaved(): Saved {
  try {
    return {
      ...DEFAULTS,
      ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"),
    };
  } catch {
    return DEFAULTS;
  }
}

/**
 * KVK Yönetim Paneli. Sayfa değişmeden sekmelerle çalışır: uzman tablosu,
 * sözleşme takibi ve açılan her firma için bir sekme. Açık firmalar arka
 * planda kalır, sekme değişince yarım kalan düzenleme kaybolmaz.
 */
export function KvkScreen() {
  const [data, setData] = useState<KvkOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<Saved>(DEFAULTS);
  const [search, setSearch] = useState("");
  const [tone, setTone] = useState<KvkToneFilter>(null);
  const [panel, setPanel] = useState<"firm" | "experts" | "import" | null>(
    null,
  );
  /** "Firma ekle" hangi uzmanın altından açıldı */
  const [addTo, setAddTo] = useState<number | null>(null);
  const [createdId, setCreatedId] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const { toasts, showToast, dismissToast } = useToasts();

  const reload = useCallback(async () => {
    setData(await fetchKvkOverview());
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchKvkOverview()
      .then((overview) => {
        if (cancelled) return;
        const saved = readSaved();
        const known = new Set(overview.firms.map((firm) => firm.id));
        const tabs = saved.tabs.filter((id) => known.has(id));
        const view =
          typeof saved.view === "number" && !tabs.includes(saved.view)
            ? "board"
            : saved.view;
        setState({ tabs, view, full: saved.full });
        setData(overview);
      })
      .catch((reason) => !cancelled && setError(errorText(reason)));
    return () => {
      cancelled = true;
    };
  }, []);

  const change = (next: Partial<Saved>) =>
    setState((old) => {
      const merged = { ...old, ...next };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Depolama kapalıysa sekmeler yalnız bu oturumda kalır
      }
      return merged;
    });

  const { tabs, view, full } = state;

  /** Sekme değişince sayfa baştan görünsün */
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rootRef.current?.scrollTo(0, 0);
    rootRef.current?.closest("main")?.scrollTo(0, 0);
  }, [view]);
  const open = (id: number) =>
    change({ view: id, tabs: tabs.includes(id) ? tabs : [...tabs, id] });
  const close = (id: number) => {
    const rest = tabs.filter((item) => item !== id);
    const neighbour = rest[Math.min(tabs.indexOf(id), rest.length - 1)];
    change({
      tabs: rest,
      ...(view === id ? { view: neighbour ?? "board" } : {}),
    });
  };

  const onFirmChanged = useCallback(() => {
    reload().catch(() => undefined);
  }, [reload]);

  if (!data) {
    return (
      <p className="py-16 text-center text-sm text-muted-foreground">
        {error ?? "Yükleniyor…"}
      </p>
    );
  }

  const { experts } = data;
  const active = data.firms.filter((firm) => firm.status === "ACTIVE");
  const ended = data.firms.filter((firm) => firm.status === "ENDED");
  const soon = active.filter(isSoon).length;
  const overdue = active.filter(isOverdue).length;
  const query = search.trim();

  const move = async (
    firmIds: number[],
    expertId: number | null,
    undoable = true,
  ) => {
    const before = data.firms.filter((firm) => firmIds.includes(firm.id));
    const target =
      experts.find((expert) => expert.id === expertId)?.name ?? "Atanmamış";
    try {
      const { moved } = await moveKvkFirms(firmIds, expertId);
      await reload();
      setVersion((value) => value + 1);
      if (moved === 0) return;
      const origins = [...new Set(before.map((firm) => firm.expertId))];
      showToast({
        kind: "success",
        title: `${before.length === 1 ? before[0].displayName : `${moved} firma`} → ${target}`,
        ...(undoable
          ? {
              actionLabel: "Geri al",
              onAction: () => {
                void (async () => {
                  // Farklı uzmanlardan toplu alındıysa her biri kendi uzmanına döner
                  for (const origin of origins) {
                    await move(
                      before
                        .filter((firm) => firm.expertId === origin)
                        .map((firm) => firm.id),
                      origin,
                      false,
                    );
                  }
                })();
              },
            }
          : {}),
      });
    } catch (reason) {
      showToast({
        kind: "error",
        title: "Firma taşınamadı",
        description: errorText(reason),
      });
    }
  };

  const searchBox = (
    <label className="flex h-9 items-center gap-2 rounded-lg border border-input bg-background px-2.5">
      <Search className="size-4 text-muted-foreground" aria-hidden />
      <input
        type="search"
        aria-label="Firma ara"
        placeholder="Firma ara"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="w-28 bg-transparent text-sm outline-none"
      />
    </label>
  );

  return (
    <div
      ref={rootRef}
      className={cn(
        KVK_ZOOM_CLASS,
        "flex min-h-[440px] flex-col gap-2",
        // --kvk-edge: kayan alanın iç boşluğu; yapışan çubuklar tam kenara otursun
        full
          ? "fixed inset-0 z-[100] overflow-y-auto bg-background p-3 [--kvk-edge:12px]"
          : "[--kvk-edge:20px] sm:[--kvk-edge:39px]",
        // Tablolar ekrana sığar; firma sayfası tam boy açılır, sayfa kayar
        !full && typeof view !== "number" && "md:h-[calc((100dvh-146px)/0.82)]",
      )}
    >
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border bg-card px-4 py-2">
        <div className="shrink-0">
          <h1 className="text-lg font-semibold leading-tight tracking-tight">
            KVK Yönetim · {active.length} firma
          </h1>
          <p className="text-xs text-muted-foreground">
            {soon} yaklaşan · {overdue} süresi geçmiş
          </p>
        </div>
        <nav
          aria-label="Sekmeler"
          className="flex flex-wrap gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
        >
          <Tab
            active={view === "board"}
            onClick={() => change({ view: "board" })}
          >
            Uzmanlar ve firmaları
          </Tab>
          <Tab
            active={view === "contracts"}
            onClick={() => change({ view: "contracts" })}
            badge={soon + overdue}
          >
            Sözleşme takibi
          </Tab>
          <Tab
            active={view === "sheet"}
            onClick={() => change({ view: "sheet" })}
          >
            Tüm liste
          </Tab>
        </nav>
        <div className="ml-auto flex shrink-0 flex-wrap gap-2">
          <Button
            variant="outline"
            size="lg"
            aria-pressed={full}
            onClick={() => change({ full: !full })}
          >
            {full ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
            {full ? "Küçült" : "Tam ekran"}
          </Button>
          <Button
            variant="outline"
            size="lg"
            onClick={() => setPanel("experts")}
          >
            <Users aria-hidden />
            Uzmanlar
          </Button>
          <Button
            size="lg"
            onClick={() => {
              setAddTo(null);
              setPanel("firm");
            }}
          >
            <Plus aria-hidden />
            Firma ekle
          </Button>
        </div>
        {tabs.length > 0 && (
          <nav
            aria-label="Açık firmalar"
            className="-mx-4 -mb-2 flex basis-[calc(100%+2rem)] flex-wrap items-center gap-1 border-t border-border px-4 py-1.5"
          >
            {tabs.map((id) => {
              const firm = data.firms.find((item) => item.id === id);
              return (
                <FirmTab
                  key={id}
                  active={view === id}
                  name={firm?.displayName ?? "Firma"}
                  dot={firm ? KVK_TONES[kvkTone(firm)].dot : ""}
                  onClick={() => change({ view: id })}
                  onClose={() => close(id)}
                />
              );
            })}
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  change({
                    tabs: [],
                    ...(typeof view === "number" ? { view: "board" } : {}),
                  })
                }
                className="h-7 cursor-pointer rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Tümünü kapat
              </button>
            )}
          </nav>
        )}
      </header>

      {data.firms.length === 0 && experts.length === 0 ? (
        <section className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card px-6 py-12 text-center">
          <h2 className="text-base font-semibold">Henüz firma yok</h2>
          <p className="max-w-md text-sm text-muted-foreground">
            KVK Yönetim Excel&apos;ini yükleyin ya da firmaları tek tek ekleyin.
          </p>
          <Button size="lg" onClick={() => setPanel("import")}>
            <FileUp aria-hidden />
            Excel&apos;den yükle
          </Button>
        </section>
      ) : (
        <>
          {view === "board" && (
            <>
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2">
                {KVK_TONE_KEYS.map((key) => (
                  <KvkPill
                    key={key}
                    active={tone === key}
                    dot={KVK_TONES[key].dot}
                    label={KVK_TONES[key].label}
                    title={KVK_TONES[key].meaning}
                    count={
                      active.filter((firm) => kvkTone(firm) === key).length
                    }
                    onClick={() => setTone(tone === key ? null : key)}
                  />
                ))}
                <div className="ml-auto">{searchBox}</div>
              </div>
              <KvkBoard
                experts={experts}
                firms={active}
                dimmed={(firm) =>
                  (tone !== null && kvkTone(firm) !== tone) ||
                  (query !== "" && !matchesKvkSearch(firm, query))
                }
                onOpen={open}
                onMove={(firm, expertId) => void move([firm.id], expertId)}
                onAdd={(expertId) => {
                  setAddTo(expertId);
                  setPanel("firm");
                }}
              />
            </>
          )}

          {view === "contracts" && (
            <KvkContracts
              experts={experts}
              firms={active}
              ended={ended}
              search={query}
              searchBox={searchBox}
              onOpen={open}
              onMove={(ids, expertId) => void move(ids, expertId)}
            />
          )}

          {view === "sheet" && (
            <KvkSheet
              experts={experts}
              source={data}
              search={query}
              searchBox={searchBox}
              onOpen={open}
              onChanged={onFirmChanged}
            />
          )}

          {tabs.map((id) => (
            <div
              key={id}
              className={cn("flex-col", view === id ? "flex" : "hidden")}
            >
              <KvkFirmView
                firmId={id}
                startEditing={id === createdId}
                experts={experts}
                version={version}
                onChanged={onFirmChanged}
                onMove={(ids, expertId) => void move(ids, expertId)}
              />
            </div>
          ))}
        </>
      )}

      {panel === "firm" && (
        <KvkFirmPanel
          experts={experts}
          initialExpertId={addTo}
          onClose={() => setPanel(null)}
          onImport={() => setPanel("import")}
          onCreated={(id) => {
            setPanel(null);
            setCreatedId(id);
            void reload().then(() => open(id));
          }}
        />
      )}
      {panel === "experts" && (
        <KvkExpertsPanel
          experts={experts}
          firms={data.firms}
          onClose={() => setPanel(null)}
          onChanged={reload}
        />
      )}
      {panel === "import" && (
        <KvkImportPanel
          onClose={() => setPanel(null)}
          onImported={(result) => {
            setPanel(null);
            void reload();
            showToast({
              kind: "success",
              title:
                result.created > 0
                  ? `${result.created} firma eklendi`
                  : "Fatura işaretleri tamamlandı",
            });
          }}
        />
      )}
      <Toaster toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

/** Sabit sayfalar: uzman tablosu, sözleşme takibi, tüm liste */
function Tab({
  active,
  badge = 0,
  onClick,
  children,
}: {
  active: boolean;
  badge?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium",
        active
          ? "bg-card shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
      {badge > 0 && (
        <span className="ml-1.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-semibold text-white tabular-nums">
          {badge}
        </span>
      )}
    </button>
  );
}

/** Açılan firmanın sekmesi; kendi satırında durur, sığmayınca alta geçer */
function FirmTab({
  active,
  name,
  dot,
  onClick,
  onClose,
}: {
  active: boolean;
  name: string;
  dot: string;
  onClick: () => void;
  onClose: () => void;
}) {
  return (
    <span
      className={cn(
        "flex h-7 max-w-56 items-center rounded-md border",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card hover:bg-muted",
      )}
    >
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        title={name}
        onClick={onClick}
        className="flex h-full min-w-0 cursor-pointer items-center gap-1.5 pl-2 text-[13px] font-medium"
      >
        <span
          aria-hidden
          className={cn(
            "size-2.5 shrink-0 rounded-sm border border-foreground/30",
            dot,
          )}
        />
        <span className="truncate">{name}</span>
      </button>
      <button
        type="button"
        aria-label={`${name} sekmesini kapat`}
        onClick={onClose}
        className="mx-0.5 flex size-5.5 shrink-0 cursor-pointer items-center justify-center rounded opacity-60 hover:opacity-100"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </span>
  );
}
