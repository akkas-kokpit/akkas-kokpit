"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ChevronDown,
  CalendarDays,
  CircleAlert,
  DownloadCloud,
  LoaderCircle,
  Plus,
  Search,
  Stethoscope,
  UserPlus,
  ListChecks,
  X,
} from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { CustomerNameInput } from "@/components/customer-name-input";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, getFieldErrors } from "@/lib/api";
import { registryIdOf } from "@/lib/customers";
import {
  assignIsgFirms,
  listIsgFirm,
  setIsgNickname,
  setIsgPhysician,
  setIsgVisitor,
  restoreIsgFirms,
  type IsgFirmChange,
  unlistIsgFirm,
  releaseIsgFirm,
  linkIsgFirm,
  searchIsgFirms,
  type IsgFirmSearchResult,
  createIsgFirms,
  deleteIsgFirm,
  fetchIsgFirms,
  importIsgOsgbFirms,
  previewIsgOsgbImport,
  updateIsgFirm,
  type IsgExpert,
  type IsgFirmWithStats,
  type IsgOsgbImportPreview,
} from "@/lib/isg";
import { cn } from "@/lib/utils";

import {
  ISG_CARD_TABLE,
  ISG_ZOOM_CLASS,
  SUGGEST_FIELD_CLASS,
  formatIsgDate,
  ISG_INPUT_CLASS,
  ISG_SELECT_CLASS,
  useIsgExpert,
} from "./isg-shared";
import { SuggestInput } from "./isg-suggest-input";

type ShowToast = ReturnType<typeof useToasts>["showToast"];

const errorMessage = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Bir hata oluştu, tekrar deneyin.";

/**
 * Uzman filtresi. "mine" ve "expert": uzmanın listesindeki (gittiği) firmalar;
 * "assignedMe" ve "assigned": kâğıt üzerinde atalı olduğu firmalar;
 * "noGoer": hiçbir uzmanın listesinde olmayanlar.
 */
type ExpertFilter =
  | "all"
  | "mine"
  | "assignedMe"
  | "unassigned"
  | "noGoer"
  | `expert:${number}`
  | `assigned:${number}`;

const FILTER_TITLE: Partial<Record<ExpertFilter, string>> = {
  mine: "Listenizdeki, yani gittiğiniz firmalar",
  assignedMe: "Size atanmış firmalar; gitmiyor olabilirsiniz",
  unassigned: "Atalı uzmanı olmayan firmalar",
  noGoer: "Hiçbir uzmanın listesinde olmayan firmalar",
};

/** Ekranda bir seferde gösterilen satır (çok firmada sayfa ağırlaşmasın) */
const PAGE_SIZE = 200;

/**
 * İSG → Firmalar: Akkaş OSGB'nin hizmet verdiği bütün firmalar ve sorumlu
 * uzmanları, herkes için tek liste. Yönetici Kokpit'teki OSGB birimli
 * firmaları aktarır ve firmaları uzmanlara atar (tek tek ya da toplu).
 * Atama, gitmek demek değildir: takvimde sağdaki liste uzmanın kendi eklediği ya
 * da giden uzman seçildiği firmalardır.
 */
export function IsgFirmsScreen() {
  const expert = useIsgExpert();
  const { toasts, showToast, dismissToast } = useToasts();
  const manager = expert.canViewAll;
  // Atama ayrı izin: yönetici olmayan birine de verilebilir
  const canAssign = expert.canAssign;

  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{
    version: number;
    firms: IsgFirmWithStats[];
    physicians: string[];
    error: string | null;
  } | null>(null);
  const [search, setSearch] = useState("");
  // Takvimdeki "Düzenle" bağlantısı: ?liste=benim ya da ?liste=<uzman id>;
  // yeni firma bildirimi: ?liste=atanmamis
  const listeParam = useSearchParams().get("liste");
  const [filter, setFilter] = useState<ExpertFilter>(() => {
    if (listeParam === "benim") return "mine";
    if (listeParam === "atanmamis") return "unassigned";
    const id = Number(listeParam);
    return Number.isInteger(id) && id > 0 ? `expert:${id}` : "all";
  });
  const [showEnded, setShowEnded] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  // Toplu atama: kutucuklar yalnız "Seç"e basılınca çıkar
  const [selecting, setSelecting] = useState(false);
  const bulk = canAssign && selecting;
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<IsgFirmWithStats | null>(null);

  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    fetchIsgFirms()
      .then(
        ({ firms, physicians }) =>
          !cancelled && setResult({ version, firms, physicians, error: null }),
      )
      .catch(
        (err) =>
          !cancelled &&
          setResult({
            version,
            firms: [],
            physicians: [],
            error: errorMessage(err),
          }),
      );
    return () => {
      cancelled = true;
    };
  }, [version]);

  const firms = useMemo(() => result?.firms ?? [], [result]);
  const physicianSuggestions = useMemo(
    () => physicianNames(firms, result?.physicians ?? []),
    [firms, result],
  );
  const loading = result?.version !== version;
  const error = result?.error ?? null;

  const counts = useMemo(() => {
    const active = firms.filter((firm) => firm.status === "ACTIVE");
    const byExpert = new Map<number, number>();
    const assignedTo = new Map<number, number>();
    const add = (map: Map<number, number>, id: number) =>
      map.set(id, (map.get(id) ?? 0) + 1);
    for (const firm of active) {
      if (firm.expertId) add(assignedTo, firm.expertId);
      for (const person of firm.listedBy) add(byExpert, person.id);
    }
    return {
      active: active.length,
      ended: firms.length - active.length,
      unassigned: active.filter((firm) => !firm.expertId).length,
      noGoer: active.filter((firm) => !firm.listedBy.length).length,
      mine: active.filter((firm) => firm.isListed).length,
      assignedMe: active.filter((firm) => firm.expertId === expert.me).length,
      byExpert,
      assignedTo,
    };
  }, [firms, expert.me]);

  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr-TR");
    return firms.filter((firm) => {
      if (!showEnded && firm.status !== "ACTIVE") return false;
      if (filter === "mine" && !firm.isListed) return false;
      if (filter === "assignedMe" && firm.expertId !== expert.me) return false;
      if (filter === "unassigned" && firm.expertId) return false;
      if (filter === "noGoer" && firm.listedBy.length) return false;
      const personId = Number(filter.split(":")[1]);
      if (
        filter.startsWith("expert:") &&
        !firm.listedBy.some((person) => person.id === personId)
      )
        return false;
      if (filter.startsWith("assigned:") && firm.expertId !== personId)
        return false;
      if (!q) return true;
      return [
        firm.displayName,
        firm.name,
        firm.customerName,
        firm.district,
        firm.physicianName,
        firm.expertName,
        firm.visitorName,
        ...firm.visitors.map((visitor) => visitor.name),
      ]
        .filter(Boolean)
        .some((text) => text!.toLocaleLowerCase("tr-TR").includes(q));
    });
  }, [firms, search, showEnded, filter, expert.me]);

  const shown = visible.slice(0, limit);
  const allShownSelected =
    shown.length > 0 && shown.every((firm) => selected.has(firm.id));

  const toggle = (id: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((current) => {
      const next = new Set(current);
      if (allShownSelected) shown.forEach((firm) => next.delete(firm.id));
      else shown.forEach((firm) => next.add(firm.id));
      return next;
    });

  // Dar ekranda firma kartı kapalı gelir, dokununca açılır
  const [openCards, setOpenCards] = useState<Set<number>>(new Set());
  const toggleCard = (id: number) =>
    setOpenCards((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Listeden çıkarmadan önce sorulur
  const [unlisting, setUnlisting] = useState<IsgFirmWithStats | null>(null);

  /** Uzman firmayı kendi listesine ekler / çıkarır; atama değişmez */
  const setListed = async (firm: IsgFirmWithStats, listed: boolean) => {
    try {
      await (listed ? listIsgFirm(firm.id) : unlistIsgFirm(firm.id));
      showToast({
        kind: "success",
        title: listed
          ? `${firm.displayName} listenize eklendi.`
          : `${firm.displayName} listenizden çıkarıldı.`,
        description: listed
          ? "Takviminizde sağdaki listede görünür."
          : undefined,
      });
      reload();
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  /** Bildirimdeki "Geri al": atama, giden uzman (listeleriyle) ve hekim için */
  const undoAction = (changes: IsgFirmChange[]) =>
    changes.length
      ? {
          actionLabel: "Geri al",
          onAction: async () => {
            try {
              const result = await restoreIsgFirms(changes);
              showToast({
                kind: result.updated ? "success" : "error",
                title: result.updated
                  ? `${result.updated} firmadaki değişiklik geri alındı.`
                  : "Geri alınamadı.",
                description: result.skipped
                  ? `${result.skipped} firma o arada yeniden değiştirilmiş, dokunulmadı.`
                  : undefined,
              });
              reload();
            } catch (err) {
              showToast({ kind: "error", title: errorMessage(err) });
            }
          },
        }
      : {};

  const assign = async (
    ids: number[],
    expertId: number | null,
    alsoVisitor = false,
  ) => {
    try {
      const result = await assignIsgFirms(ids, expertId, alsoVisitor);
      const name = expert.experts.find((item) => item.id === expertId)?.name;
      showToast({
        kind: "success",
        title: expertId
          ? `${result.updated} firma ${name ?? "uzmana"} adlı uzmana atandı.`
          : `${result.updated} firmanın ataması kaldırıldı.`,
        description: alsoVisitor
          ? "Giden uzman da o oldu, firma listesine eklendi."
          : "Uzmanların firma listesi ve takvimi değişmedi.",
        // Boş firmaya atanınca: istenirse tek dokunuşla giden uzman da o olur.
        // Dolu olan değiştiyse ya da kaldırıldıysa: geri al.
        ...(expertId &&
        !alsoVisitor &&
        ids.length === 1 &&
        result.changes.every((change) => change.from === null)
          ? {
              actionLabel: "Giden de bu kişi olsun",
              onAction: () => void setVisitor(ids, expertId),
            }
          : undoAction(result.changes)),
      });
      setSelected(new Set());
      reload();
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  const setPhysician = async (ids: number[], name: string | null) => {
    try {
      const result = await setIsgPhysician(ids, name);
      showToast({
        kind: "success",
        title: name
          ? `${result.updated} firmanın işyeri hekimi ${name}.`
          : `${result.updated} firmanın işyeri hekimi kaldırıldı.`,
        ...undoAction(result.changes),
      });
      setSelected(new Set());
      reload();
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  const setVisitor = async (ids: number[], expertId: number | null) => {
    try {
      const result = await setIsgVisitor(ids, expertId);
      const name = expert.experts.find((item) => item.id === expertId)?.name;
      showToast({
        kind: "success",
        title: expertId
          ? `${result.updated} firmanın giden uzmanı ${name ?? "değişti"}.`
          : `${result.updated} firmanın giden uzman seçimi kaldırıldı.`,
        description: expertId
          ? "Firma uzmanın listesine eklendi, atama değişmedi."
          : undefined,
        ...undoAction(result.changes),
      });
      setSelected(new Set());
      reload();
    } catch (err) {
      showToast({ kind: "error", title: errorMessage(err) });
    }
  };

  return (
    <div className={cn(ISG_ZOOM_CLASS, "flex flex-col gap-2 pb-16")}>
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {/* Cari Borçlar gibi: üstte başlık · sekmeler · düğmeler; altında etiketli süzgeçler ve arama */}
      <header className="flex flex-col rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">
              Akkaş İSG Firmaları
            </h1>
            <p
              className="text-sm text-muted-foreground"
              title="Akkaş OSGB'nin hizmet verdiği bütün firmalar, atalı ve giden uzmanları. Takvimde her uzmana kendi listesindeki firmalar çıkar."
            >
              {counts.active} firma · {counts.active - counts.unassigned}{" "}
              atanmış · {counts.unassigned} atanmamış
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Uzman filtresi"
            className="inline-flex flex-wrap rounded-xl border border-border bg-muted/40 p-1 text-sm"
          >
            {(
              [
                ["all", "Tümü", counts.active],
                ...(counts.mine > 0
                  ? ([["mine", "Benim firmalarım", counts.mine]] as const)
                  : []),
                ...(counts.assignedMe > 0
                  ? ([["assignedMe", "Bana atalı", counts.assignedMe]] as const)
                  : []),
                ["unassigned", "Atanmamış", counts.unassigned],
                ...(manager || canAssign
                  ? ([["noGoer", "Gideni yok", counts.noGoer]] as const)
                  : []),
              ] as const
            ).map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={filter === value}
                onClick={() => setFilter(value)}
                title={FILTER_TITLE[value]}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 whitespace-nowrap",
                  filter === value
                    ? "bg-background font-medium shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs tabular-nums",
                    (value === "unassigned" || value === "noGoer") && count > 0
                      ? "bg-amber-100 text-amber-900"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {count}
                </span>
              </button>
            ))}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Link
              href={`/isg/ziyaret-takvimi${expert.linkQuery}`}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "hidden sm:inline-flex",
              )}
            >
              <CalendarDays aria-hidden />
              Takvim
            </Link>
            {manager && (
              <Button
                variant="outline"
                onClick={() => setImporting(true)}
                title="Kokpit'ten OSGB firmalarını aktar"
              >
                <DownloadCloud aria-hidden />
                Kokpit&apos;ten aktar
              </Button>
            )}
            <Button onClick={() => setAdding(true)} disabled={!expert.loaded}>
              <Plus aria-hidden />
              Firma ekle
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-5 py-2">
          {canAssign && (
            <Button
              variant={selecting ? "default" : "outline"}
              onClick={() => {
                setSelecting(!selecting);
                setSelected(new Set());
              }}
              title="Birden çok firmanın atalı uzmanını, giden uzmanını ya da hekimini birlikte değiştirin"
            >
              {selecting ? <X aria-hidden /> : <ListChecks aria-hidden />}
              {selecting ? "Seçimi kapat" : "Seç"}
            </Button>
          )}

          {(manager || canAssign) && expert.experts.length > 0 && (
            <label className="flex max-w-full items-center gap-2 text-sm text-muted-foreground">
              Uzman
              <select
                value={filter.includes(":") ? filter : ""}
                onChange={(event) =>
                  setFilter((event.target.value || "all") as ExpertFilter)
                }
                aria-label="Uzmana göre süz"
                className={cn(ISG_SELECT_CLASS, "w-56 min-w-0 text-foreground")}
              >
                <option value="">Herkes</option>
                <optgroup label="Gittiği firmalar (listesi)">
                  {expert.experts.map((item) => (
                    <option key={item.id} value={`expert:${item.id}`}>
                      {item.name} ({counts.byExpert.get(item.id) ?? 0})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Atalı olduğu firmalar">
                  {expert.experts
                    .filter((item) => counts.assignedTo.get(item.id))
                    .map((item) => (
                      <option key={item.id} value={`assigned:${item.id}`}>
                        {item.name} ({counts.assignedTo.get(item.id)})
                      </option>
                    ))}
                </optgroup>
              </select>
            </label>
          )}

          {counts.ended > 0 && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-muted-foreground select-none">
              <input
                type="checkbox"
                checked={showEnded}
                onChange={(event) => setShowEnded(event.target.checked)}
                className="size-4 accent-teal-600"
              />
              Hizmeti bitenler ({counts.ended})
            </label>
          )}

          <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 sm:ml-auto sm:w-80">
            <Search
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <span className="sr-only">Firma ara</span>
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setLimit(PAGE_SIZE);
              }}
              placeholder="Firma, ilçe, uzman ya da hekim ara"
              className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
            />
          </label>
        </div>
      </header>

      {error ? (
        <p className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
          {error}
        </p>
      ) : loading && firms.length === 0 ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Firmalar yükleniyor…
        </p>
      ) : firms.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-4 py-12 text-center">
          <p className="max-w-lg text-sm text-muted-foreground">
            {manager
              ? "Liste boş. Kokpit'te OSGB birimi işaretli firmaları tek seferde aktarabilir ya da elle ekleyebilirsiniz."
              : "Liste henüz boş. İSG yöneticisi firmaları aktarınca burada görünür; kendi firmanızı da ekleyebilirsiniz."}
          </p>
          <div className="flex gap-2">
            {manager && (
              <Button onClick={() => setImporting(true)}>
                <DownloadCloud aria-hidden />
                OSGB firmalarını aktar
              </Button>
            )}
            <Button
              variant={manager ? "outline" : "default"}
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden />
              Firma ekle
            </Button>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          {bulk && (
            <label className="flex items-center gap-3 border-b border-border px-4 py-3 text-sm font-medium lg:hidden">
              <input
                type="checkbox"
                checked={allShownSelected}
                onChange={toggleAll}
                className="size-5 accent-teal-600"
              />
              Görünen firmaların hepsini seç
            </label>
          )}
          <table
            className={cn(
              ISG_CARD_TABLE.table,
              "w-full text-sm lg:min-w-[1040px]",
            )}
          >
            <thead className={ISG_CARD_TABLE.head}>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                {bulk && (
                  <th className="w-10 py-2.5 pl-4">
                    <input
                      type="checkbox"
                      checked={allShownSelected}
                      onChange={toggleAll}
                      aria-label="Görünen firmaların hepsini seç"
                      className="size-4 accent-teal-600"
                    />
                  </th>
                )}
                <th className={cn("py-2.5 pr-3 font-medium", !bulk && "pl-4")}>
                  Firma
                </th>
                <th className="px-3 py-2.5 font-medium">İlçe</th>
                <th className="px-3 py-2.5 font-medium">Atalı uzman</th>
                <th
                  className="px-3 py-2.5 font-medium"
                  title="Firmaya fiilen giden uzman; atalı uzmandan farklı olabilir (mavi). Altında bu ay takviminde firma olan uzmanlar yazar."
                >
                  Giden uzman
                </th>
                <th className="px-3 py-2.5 font-medium">İşyeri hekimi</th>
                <th className="px-3 py-2.5 text-center font-medium">
                  Aylık ziyaret
                </th>
                <th className="px-3 py-2.5 font-medium">Son ziyaret</th>
              </tr>
            </thead>
            <tbody className={ISG_CARD_TABLE.body}>
              {shown.map((firm) => {
                const open = openCards.has(firm.id);
                const cell = cn(ISG_CARD_TABLE.cell, !open && "max-lg:hidden");
                return (
                  <tr
                    key={firm.id}
                    className={cn(
                      ISG_CARD_TABLE.row,
                      "border-b border-border last:border-0 hover:bg-muted/50",
                      firm.status === "ENDED" && "text-muted-foreground",
                      selected.has(firm.id) &&
                        "bg-teal-50/70 dark:bg-teal-950/40",
                    )}
                  >
                    {bulk && (
                      <td className="py-1.5 pl-4 max-lg:absolute max-lg:top-4 max-lg:left-4 max-lg:p-0">
                        <input
                          type="checkbox"
                          checked={selected.has(firm.id)}
                          onChange={() => toggle(firm.id)}
                          aria-label={`${firm.name} seç`}
                          className="size-4 accent-teal-600 max-lg:size-5"
                        />
                      </td>
                    )}
                    <td
                      className={cn(
                        "py-1.5 pr-3",
                        !bulk && "pl-4",
                        ISG_CARD_TABLE.title,
                        bulk && "max-lg:pl-9",
                      )}
                    >
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => toggleCard(firm.id)}
                        className="flex w-full items-start justify-between gap-3 text-left lg:hidden"
                      >
                        <span className="min-w-0">
                          <span className="block text-base font-semibold">
                            {firm.displayName}
                          </span>
                          <span className="block text-muted-foreground">
                            {[firm.district, firm.expertName ?? "Atanmamış"]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <ChevronDown
                          className={cn(
                            "mt-1 size-5 shrink-0 text-muted-foreground transition-transform",
                            open && "rotate-180",
                          )}
                          aria-hidden
                        />
                      </button>
                      <button
                        type="button"
                        className="text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none max-lg:hidden"
                        onClick={() => setEditing(firm)}
                      >
                        {firm.displayName}
                      </button>
                      {firm.status === "ENDED" && (
                        <span className="ml-2 rounded-md max-lg:mr-2 max-lg:ml-0 bg-muted px-1.5 py-0.5 text-[11px]">
                          Hizmet bitti
                        </span>
                      )}
                      {firm.isPrivate && (
                        <span
                          className="ml-2 rounded-md max-lg:mr-2 max-lg:ml-0 bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600"
                          title="Uzmanın kendi eklediği firma. Diğer uzmanlar görmez; haftalık Kokpit aktarımında aynı firma gelince ortak listeye geçer."
                        >
                          Uzmanın eklediği
                        </span>
                      )}
                      {firm.matchPending && (
                        <span
                          className="ml-2 rounded-md max-lg:mr-2 max-lg:ml-0 bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-900"
                          title="Uzmanın eklediği firma ile Kokpit'ten gelen firma aynı olabilir; uzmanın cevabı bekleniyor."
                        >
                          Eşleşme bekliyor
                        </span>
                      )}
                      {firm.name !== firm.displayName && (
                        <span
                          className={cn(
                            "block max-w-96 truncate text-xs text-muted-foreground max-lg:mt-1 max-lg:max-w-full",
                            !open && "max-lg:hidden",
                          )}
                          title={firm.name}
                        >
                          {firm.name}
                        </span>
                      )}
                    </td>
                    <td data-label="İlçe" className={cn("px-3 py-1.5", cell)}>
                      {firm.district ?? "–"}
                    </td>
                    <td
                      data-label="Atalı uzman"
                      className={cn("px-3 py-1.5", cell)}
                    >
                      {canAssign ? (
                        <select
                          value={firm.expertId ?? ""}
                          onChange={(event) =>
                            assign(
                              [firm.id],
                              event.target.value
                                ? Number(event.target.value)
                                : null,
                            )
                          }
                          aria-label={`${firm.name} uzmanı`}
                          className={cn(
                            ISG_SELECT_CLASS,
                            "h-7 w-40 text-sm",
                            ISG_CARD_TABLE.select,
                            !firm.expertId &&
                              "border-amber-500/60 text-amber-800 dark:text-amber-200",
                          )}
                        >
                          <option value="">Atanmamış</option>
                          {expertOptions(expert.experts, firm).map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="flex flex-wrap items-center gap-2 max-lg:flex-col max-lg:items-end">
                          <span
                            className={cn(
                              firm.expertId === expert.me
                                ? "font-medium text-teal-700 dark:text-teal-300"
                                : !firm.expertName && "text-muted-foreground",
                            )}
                          >
                            {firm.expertName ?? "Atanmamış"}
                            {firm.expertId === expert.me ? " (ben)" : ""}
                          </span>
                          {!manager && firm.status === "ACTIVE" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                firm.isListed
                                  ? setUnlisting(firm)
                                  : void setListed(firm, true)
                              }
                              title={
                                firm.isListed
                                  ? "Firma takviminizdeki listeden çıkar"
                                  : "Firma takviminizdeki listede görünür, ataması değişmez"
                              }
                            >
                              {firm.isListed ? (
                                <X aria-hidden />
                              ) : (
                                <Plus aria-hidden />
                              )}
                              {firm.isListed
                                ? "Listemden çıkar"
                                : "Listeme ekle"}
                            </Button>
                          )}
                        </span>
                      )}
                    </td>
                    <td
                      data-label="Giden uzman"
                      className={cn("px-3 py-1.5", cell)}
                    >
                      <VisitorCell
                        firm={firm}
                        me={expert.me}
                        experts={canAssign ? expert.experts : null}
                        onChange={(expertId) => setVisitor([firm.id], expertId)}
                      />
                    </td>
                    <td
                      data-label="İşyeri hekimi"
                      className={cn("px-3 py-1.5", cell)}
                    >
                      {canAssign || firm.canEdit ? (
                        <select
                          value={firm.physicianName ?? ""}
                          onChange={(event) =>
                            setPhysician([firm.id], event.target.value || null)
                          }
                          aria-label={`${firm.name} işyeri hekimi`}
                          className={cn(
                            ISG_SELECT_CLASS,
                            "h-7 w-40 text-sm",
                            ISG_CARD_TABLE.select,
                            !firm.physicianName && "text-muted-foreground",
                          )}
                        >
                          <option value="">Seçilmemiş</option>
                          {firm.physicianName &&
                            !physicianSuggestions.includes(
                              firm.physicianName,
                            ) && (
                              <option value={firm.physicianName}>
                                {firm.physicianName}
                              </option>
                            )}
                          {physicianSuggestions.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        (firm.physicianName ?? "–")
                      )}
                    </td>
                    <td
                      data-label="Aylık ziyaret"
                      className={cn(
                        "px-3 py-1.5 text-center tabular-nums",
                        cell,
                      )}
                    >
                      {firm.monthlyVisits}
                    </td>
                    <td
                      data-label="Son ziyaret"
                      className={cn("px-3 py-1.5 tabular-nums", cell)}
                    >
                      {formatIsgDate(firm.lastVisitDate)}
                    </td>
                    {open && (
                      <td className="lg:hidden max-lg:block max-lg:w-full max-lg:pt-1">
                        <Button
                          variant="outline"
                          className="h-10 w-full"
                          onClick={() => setEditing(firm)}
                        >
                          Firma bilgileri
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr className="max-lg:block">
                  <td
                    colSpan={bulk ? 8 : 7}
                    className="max-lg:block px-4 py-8 text-center text-muted-foreground"
                  >
                    Bu filtreye uyan firma yok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {visible.length > shown.length && (
            <div className="border-t border-border p-2 text-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLimit((value) => value + PAGE_SIZE)}
              >
                Daha fazla göster ({visible.length - shown.length} firma daha)
              </Button>
            </div>
          )}
        </div>
      )}

      {bulk && selected.size > 0 && (
        <BulkAssignBar
          firms={firms.filter((firm) => selected.has(firm.id))}
          experts={expert.experts}
          onAssign={(expertId, alsoVisitor) =>
            assign([...selected], expertId, alsoVisitor)
          }
          onSetVisitor={(expertId) => setVisitor([...selected], expertId)}
          physicians={physicianSuggestions}
          onSetPhysician={(name) => setPhysician([...selected], name)}
          onClear={() => setSelected(new Set())}
        />
      )}

      {adding && (
        <AddFirmsPanel
          manager={manager}
          canAssign={canAssign}
          experts={expert.experts}
          defaultExpertId={
            filter.startsWith("expert:") ? Number(filter.slice(7)) : null
          }
          physicianSuggestions={physicianSuggestions}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
          showToast={showToast}
        />
      )}

      {importing && (
        <OsgbImportPanel
          onClose={() => setImporting(false)}
          onImported={(message) => {
            setImporting(false);
            setFilter("unassigned");
            showToast({
              kind: "success",
              title: message,
              description: "Şimdi firmaları uzmanlara atayabilirsiniz.",
            });
            reload();
          }}
        />
      )}

      {editing && (
        <EditFirmPanel
          firm={editing}
          manager={manager}
          canAssign={canAssign}
          experts={expert.experts}
          physicianSuggestions={physicianSuggestions}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            showToast({ kind: "success", title: message });
            reload();
          }}
        />
      )}
      <ConfirmDialog
        open={unlisting !== null}
        title={`${unlisting?.displayName ?? "Firma"} listenizden çıkarılsın mı?`}
        description="Takvimdeki ziyaretleri silinmez, ataması değişmez. İsterseniz yeniden ekleyebilirsiniz."
        confirmLabel="Listemden çıkar"
        destructive
        onCancel={() => setUnlisting(null)}
        onConfirm={() => {
          if (unlisting) void setListed(unlisting, false);
          setUnlisting(null);
        }}
      />
    </div>
  );
}
/** Uzman seçeneği; firmanın uzmanı listede yoksa (ayrılmış) yine de görünsün */
function expertOptions(
  experts: IsgExpert[],
  firm: { expertId: number | null; expertName: string | null },
) {
  if (!firm.expertId || experts.some((item) => item.id === firm.expertId))
    return experts;
  return [
    ...experts,
    {
      id: firm.expertId,
      name: firm.expertName ?? "Önceki uzman",
      activeFirmCount: 0,
    },
  ];
}

/** Giden uzman: yetkili seçer; altında bu ay takvimde görünenler */
function VisitorCell({
  firm,
  me,
  experts,
  onChange,
}: {
  firm: IsgFirmWithStats;
  me: number | null;
  /** null: değiştiremez, yalnız görür */
  experts: IsgExpert[] | null;
  onChange: (expertId: number | null) => void;
}) {
  // Atalı uzman varken başkası gidiyor
  const isOther = (id: number | null) =>
    !!id && !!firm.expertId && id !== firm.expertId;
  const OTHER = "font-medium text-sky-700 dark:text-sky-300";
  // Seçilen uzman zaten takvimdeki tek kişiyse adı ikinci kez yazılmaz
  const fromCalendar = firm.visitors.filter(
    (visitor) =>
      firm.visitors.length > 1 ||
      visitor.id !== firm.visitorId ||
      visitor.visits > 1,
  );
  // Listesine ekleyip takvimine henüz koymamış uzmanlar
  const listedOnly = firm.listedBy.filter(
    (person) =>
      person.id !== firm.visitorId &&
      !firm.visitors.some((visitor) => visitor.id === person.id),
  );

  return (
    <div>
      {experts ? (
        <select
          value={firm.visitorId ?? ""}
          onChange={(event) =>
            onChange(event.target.value ? Number(event.target.value) : null)
          }
          aria-label={`${firm.name} giden uzmanı`}
          className={cn(
            ISG_SELECT_CLASS,
            "h-7 w-40 text-sm",
            ISG_CARD_TABLE.select,
            !firm.visitorId && "text-muted-foreground",
            isOther(firm.visitorId) && OTHER,
          )}
        >
          <option value="">Seçilmemiş</option>
          {expertOptions(experts, {
            expertId: firm.visitorId,
            expertName: firm.visitorName,
          }).map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      ) : firm.visitorName ? (
        <span className={cn(isOther(firm.visitorId) && OTHER)}>
          {firm.visitorName}
          {firm.visitorId === me ? " (ben)" : ""}
        </span>
      ) : (
        fromCalendar.length === 0 &&
        listedOnly.length === 0 && (
          <span className="text-muted-foreground">–</span>
        )
      )}
      {fromCalendar.length > 0 && (
        <span
          className="block max-w-56 text-xs text-muted-foreground"
          title="Bu ayın takvimindeki ziyaretlere göre"
        >
          Bu ay:{" "}
          {fromCalendar.map((visitor, index) => (
            <span key={visitor.id}>
              {index > 0 && ", "}
              <span className={cn(isOther(visitor.id) && OTHER)}>
                {visitor.name}
              </span>
              {visitor.visits > 1 && ` (${visitor.visits})`}
            </span>
          ))}
        </span>
      )}
      {listedOnly.length > 0 && (
        <span
          className="block max-w-56 text-xs text-muted-foreground"
          title="Firma bu uzmanların listesinde, bu ay takvime konmamış"
        >
          Listesinde: {listedOnly.map((person) => person.name).join(", ")}
        </span>
      )}
    </div>
  );
}

/** Atarken: firmaya giden de aynı kişi mi (listesine girer) */
function AlsoVisitor({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className="inline-flex cursor-pointer items-center gap-1.5 text-sm select-none"
      title="İşaretlerseniz firma uzmanın listesine de eklenir. İşaretlemezseniz yalnız atanır."
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 accent-teal-600"
      />
      Giden uzman da bu kişi olsun
    </label>
  );
}

/** Seçili firmalar için alt çubuk: atalı uzmanı, giden uzmanı ya da hekimi birlikte değiştir */
function BulkAssignBar({
  firms,
  experts,
  onAssign,
  onSetVisitor,
  physicians,
  onSetPhysician,
  onClear,
}: {
  firms: IsgFirmWithStats[];
  experts: IsgExpert[];
  onAssign: (expertId: number | null, alsoVisitor: boolean) => Promise<void>;
  onSetVisitor: (expertId: number | null) => Promise<void>;
  physicians: string[];
  onSetPhysician: (name: string | null) => Promise<void>;
  onClear: () => void;
}) {
  const [role, setRole] = useState<"assigned" | "visitor" | "physician">(
    "assigned",
  );
  const [target, setTarget] = useState("");
  const [alsoVisitor, setAlsoVisitor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const count = firms.length;

  const cleared = target === "none";
  const value =
    role === "physician" ? (cleared ? null : target) : Number(target) || null;
  const current = (firm: IsgFirmWithStats) =>
    role === "assigned"
      ? firm.expertId
      : role === "visitor"
        ? firm.visitorId
        : firm.physicianName;
  // Dolu olup değişecek olanlar: onay penceresinde söylenir
  const overwritten = firms.filter(
    (firm) => current(firm) && current(firm) !== value,
  ).length;
  const roleName = {
    assigned: "atalı uzmanı",
    visitor: "giden uzmanı",
    physician: "işyeri hekimi",
  }[role];
  const targetName =
    role === "physician"
      ? target
      : experts.find((item) => item.id === value)?.name;

  const apply = async () => {
    setAsking(false);
    setBusy(true);
    if (role === "physician") await onSetPhysician(cleared ? null : target);
    else
      await (role === "assigned"
        ? onAssign(value as number | null, !cleared && alsoVisitor)
        : onSetVisitor(value as number | null));
    setBusy(false);
    setTarget("");
  };

  return (
    <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 shadow-lg">
        <span className="text-sm font-medium">{count} firma seçildi</span>
        <select
          value={role}
          onChange={(event) => {
            setRole(event.target.value as typeof role);
            setTarget("");
          }}
          aria-label="Ne değişecek"
          className={cn(ISG_SELECT_CLASS, "h-8 w-36")}
        >
          <option value="assigned">Atalı uzman</option>
          <option value="visitor">Giden uzman</option>
          <option value="physician">İşyeri hekimi</option>
        </select>
        <select
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          aria-label={
            role === "physician" ? "Seçilecek hekim" : "Atanacak uzman"
          }
          className={cn(ISG_SELECT_CLASS, "h-8 w-56")}
        >
          <option value="">
            {role === "physician" ? "Hekim seçin…" : "Uzman seçin…"}
          </option>
          {role === "physician"
            ? physicians.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))
            : experts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          <option value="none">
            {role === "assigned" ? "Atamayı kaldır" : "Seçimi kaldır"}
          </option>
        </select>
        {role === "assigned" && target && target !== "none" && (
          <AlsoVisitor checked={alsoVisitor} onChange={setAlsoVisitor} />
        )}
        <Button
          size="sm"
          disabled={!target || busy}
          onClick={() => (count > 1 ? setAsking(true) : void apply())}
        >
          {busy ? (
            <LoaderCircle className="animate-spin" aria-hidden />
          ) : (
            <UserPlus aria-hidden />
          )}
          Uygula
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onClear}
          aria-label="Seçimi temizle"
        >
          <X aria-hidden />
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        title={
          cleared
            ? `${count} firmanın ${roleName} kaldırılsın mı?`
            : `${count} firmanın ${roleName} değişsin mi?`
        }
        description={[
          cleared ? null : `Seçilen kişi: ${targetName ?? ""}.`,
          overwritten
            ? cleared
              ? `${overwritten} firmada kayıtlı kişi silinecek.`
              : `${overwritten} firmada şu an başka biri kayıtlı, onun yerine geçecek.`
            : null,
          role === "assigned" && !cleared && alsoVisitor
            ? "Giden uzman da bu kişi olacak, firmalar listesine eklenecek."
            : null,
          "Sonra geri alabilirsiniz.",
        ]
          .filter(Boolean)
          .join(" ")}
        confirmLabel={cleared ? "Kaldır" : "Değiştir"}
        destructive={cleared}
        onCancel={() => setAsking(false)}
        onConfirm={() => void apply()}
      />
    </div>
  );
}

/* ---------- Kokpit'ten OSGB firmalarını aktar ---------- */

function OsgbImportPanel({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (message: string) => void;
}) {
  const [preview, setPreview] = useState<IsgOsgbImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let cancelled = false;
    previewIsgOsgbImport()
      .then((data) => !cancelled && setPreview(data))
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, []);

  const total = (preview?.newCount ?? 0) + (preview?.links.length ?? 0);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const result = await importIsgOsgbFirms();
      onImported(
        [
          result.created ? `${result.created} firma listeye eklendi` : null,
          result.linked
            ? `${result.linked} firma Kokpit kaydına bağlandı`
            : null,
          result.suggested
            ? `${result.suggested} firma için uzmana "Aynı firma mı?" diye soruldu`
            : null,
        ]
          .filter(Boolean)
          .join(", ") + ".",
      );
    } catch (err) {
      setError(errorMessage(err));
      setRunning(false);
    }
  };

  return (
    <SidePanel label="Kokpit'ten OSGB firmalarını aktar" onClose={onClose}>
      <div className="flex flex-col gap-5 p-5">
        <div>
          <h2 className="text-lg font-semibold">
            Kokpit&apos;ten OSGB firmalarını aktar
          </h2>
          <p className="text-sm text-muted-foreground">
            Kokpit firma kayıtlarında birimi OSGB olan firmalar İSG listesine
            atanmamış olarak eklenir. Sonra uzmanlara atarsınız. Bu işlem tekrar
            yapılabilir; yalnız yeni gelen firmalar eklenir.
          </p>
        </div>

        {!preview && !error && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
            Kokpit firmaları kontrol ediliyor…
          </p>
        )}

        {preview && (
          <>
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-border px-3 py-2">
                <dt className="text-xs text-muted-foreground">
                  Eklenecek yeni firma
                </dt>
                <dd className="text-2xl font-semibold tabular-nums">
                  {preview.newCount}
                </dd>
              </div>
              <div className="rounded-xl border border-border px-3 py-2">
                <dt className="text-xs text-muted-foreground">
                  Listede zaten olan
                </dt>
                <dd className="text-2xl font-semibold tabular-nums">
                  {preview.alreadyInList}
                </dd>
              </div>
            </dl>

            {preview.units.length > 0 && (
              <div className="text-sm">
                <p className="mb-1 font-medium">Eşleşen birimler</p>
                <ul className="flex flex-wrap gap-1.5">
                  {preview.units.map((unit) => (
                    <li
                      key={unit.name}
                      className="rounded-md bg-muted px-2 py-0.5 text-xs"
                    >
                      {unit.name} · {unit.count}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {preview.sample.length > 0 && (
              <div className="text-sm">
                <p className="mb-1 font-medium">Örnek firmalar</p>
                <p className="text-xs text-muted-foreground">
                  {preview.sample.join(", ")}
                  {preview.newCount > preview.sample.length
                    ? ` ve ${preview.newCount - preview.sample.length} firma daha`
                    : ""}
                </p>
              </div>
            )}

            {preview.links.length > 0 && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-50 px-3 py-2 text-sm dark:bg-sky-950/60">
                <p className="font-medium">
                  Elle eklenmiş {preview.links.length} firma Kokpit kaydına
                  bağlanacak
                </p>
                <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
                  {preview.links.slice(0, 8).map((link) => (
                    <li key={link.firmName}>
                      {link.firmName} → {link.customerName}
                    </li>
                  ))}
                  {preview.links.length > 8 && (
                    <li>ve {preview.links.length - 8} firma daha</li>
                  )}
                </ul>
              </div>
            )}

            {total === 0 && (
              <p className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm">
                Aktarılacak yeni firma yok; OSGB birimli bütün firmalar listede.
              </p>
            )}
          </>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button onClick={run} disabled={!preview || total === 0 || running}>
            {running ? (
              <LoaderCircle className="animate-spin" aria-hidden />
            ) : (
              <DownloadCloud aria-hidden />
            )}
            {preview?.newCount ? `${preview.newCount} firmayı aktar` : "Aktar"}
          </Button>
        </div>
      </div>
    </SidePanel>
  );
}

/** Kokpit'teki hekimler ile firmalara yazılmış hekim adları, tekrarsız */
function physicianNames(
  firms: { physicianName: string | null }[],
  physicians: string[],
): string[] {
  const names = new Map<string, string>();
  for (const name of [
    ...firms.map((firm) => firm.physicianName),
    ...physicians,
  ]) {
    const clean = name?.replace(/^dr\.?\s*/i, "").trim();
    if (clean) names.set(clean.toLocaleUpperCase("tr-TR"), `Dr. ${clean}`);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, "tr"));
}

/* ---------- Uzmanın eklediği firmayı Kokpit firmasıyla eşleştir ---------- */

/**
 * Haftalık aktarımda gelen firma, uzmanın eklediğinden farklı bir adla
 * geldiyse ve sistem benzerliği yakalayamadıysa uzman burada kendisi seçer.
 */
function LinkOfficialFirm({
  firm,
  disabled,
  onLink,
}: {
  firm: IsgFirmWithStats;
  disabled: boolean;
  onLink: (official: IsgFirmSearchResult) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{
    query: string;
    firms: IsgFirmSearchResult[];
  } | null>(null);
  const [picked, setPicked] = useState<IsgFirmSearchResult | null>(null);

  const q = query.trim();
  useEffect(() => {
    if (!open || q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchIsgFirms(q)
        .then(
          (rows) =>
            !cancelled &&
            setFound({
              query: q,
              firms: rows.filter((row) => row.official),
            }),
        )
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, q]);
  const results = q.length >= 2 && found?.query === q ? found.firms : null;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          Bu firmayı siz eklediniz; Kokpit&apos;te kaydı henüz eşleşmedi.
        </span>
        {!open && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setOpen(true)}
          >
            Kokpit firmasıyla eşleştir
          </Button>
        )}
      </div>
      {open && (
        <>
          <Input
            autoFocus
            placeholder="Kokpit'teki unvanı yazın"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPicked(null);
            }}
            className={ISG_INPUT_CLASS}
          />
          {results && results.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Kokpit&apos;ten gelmiş eşleşecek firma bulunamadı.
            </p>
          )}
          {results && results.length > 0 && (
            <ul className="flex max-h-48 flex-col overflow-y-auto rounded-md border border-border bg-card">
              {results.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className={cn(
                      "w-full px-2 py-1.5 text-left text-xs hover:bg-muted",
                      picked?.id === row.id && "bg-teal-50 font-semibold",
                    )}
                    onClick={() => setPicked(row)}
                  >
                    {row.name}
                    {row.district && (
                      <span className="text-muted-foreground">
                        {" "}
                        · {row.district}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {picked && (
            <div className="flex flex-col gap-2 rounded-md bg-card p-2 text-xs">
              <p>
                <strong>{firm.displayName}</strong> ile{" "}
                <strong>{picked.name}</strong> tek kayıt olacak. Unvan
                Kokpit&apos;teki olur, uzmanın takviminde kısa ad{" "}
                <strong>{firm.shortName ?? firm.name}</strong> olarak kalır.
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onLink(picked)}
                >
                  Eşleştir
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPicked(null)}
                >
                  Vazgeç
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- Firma ekle: tek firma ya da toplu ---------- */

function AddFirmsPanel({
  manager,
  canAssign,
  experts,
  defaultExpertId,
  physicianSuggestions,
  onClose,
  onSaved,
  showToast,
}: {
  manager: boolean;
  /** Uzman seçebilir; seçmezse yöneticide atanmamış, uzmanda kendi firması olur */
  canAssign: boolean;
  experts: IsgExpert[];
  defaultExpertId: number | null;
  physicianSuggestions: string[];
  onClose: () => void;
  onSaved: () => void;
  showToast: ShowToast;
}) {
  const physicianOptions = physicianSuggestions.map((name) => ({
    id: name,
    label: name,
  }));
  const [mode, setMode] = useState<"single" | "bulk">("single");
  // Yönetici uzman seçer (boş = atanmamış); uzmanın eklediği firma kendisine atanır
  const [expertId, setExpertId] = useState(
    defaultExpertId ? String(defaultExpertId) : "",
  );
  const [name, setName] = useState("");
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [bulk, setBulk] = useState("");
  const [district, setDistrict] = useState("");
  const [physicianName, setPhysicianName] = useState("");
  const [monthlyVisits, setMonthlyVisits] = useState("1");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const bulkNames = useMemo(
    () =>
      bulk
        .split(/\r?\n/)
        .map((line) => line.replace(/\t.*$/, "").trim())
        .filter((line) => line.length >= 2),
    [bulk],
  );

  const [alsoVisitor, setAlsoVisitor] = useState(false);
  const submit = async () => {
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      const result = await createIsgFirms({
        expertId: canAssign && expertId ? Number(expertId) : null,
        names: mode === "single" ? [name] : bulkNames,
        customerId: mode === "single" ? customerId : null,
        district: mode === "single" ? district : null,
        physicianName,
        monthlyVisits: Number(monthlyVisits) || 0,
        note: mode === "single" ? note : null,
      });
      if (canAssign && expertId && alsoVisitor && result.firmIds.length)
        await setIsgVisitor(result.firmIds, Number(expertId));
      showToast({
        kind: "success",
        title:
          result.created === 1
            ? "Firma eklendi."
            : `${result.created} firma eklendi.`,
        description: result.skipped.length
          ? `Listede zaten olan ${result.skipped.length} firma atlandı: ${result.skipped.slice(0, 5).join(", ")}${result.skipped.length > 5 ? "…" : ""}`
          : undefined,
      });
      onSaved();
    } catch (err) {
      const fields = getFieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const canSave =
    mode === "single" ? name.trim().length >= 2 : bulkNames.length > 0;

  return (
    <SidePanel label="Firma ekle" onClose={onClose}>
      <form
        className="flex flex-col gap-5 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave && !saving) void submit();
        }}
      >
        <h2 className="text-lg font-semibold">Firma ekle</h2>
        {!manager && !canAssign && (
          <p className="-mt-3 text-sm text-muted-foreground">
            Eklediğiniz firma yalnız sizin listenize girer; diğer uzmanlar
            görmez. Haftalık Kokpit aktarımında aynı firma gelirse ortak
            listedeki kayda bağlanır, sizde kalır.
          </p>
        )}

        <div className="inline-flex w-fit rounded-lg border border-border p-0.5 text-sm">
          {(["single", "bulk"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setMode(value)}
              className={cn(
                "rounded-md px-3 py-1",
                mode === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {value === "single" ? "Tek firma" : "Toplu ekle"}
            </button>
          ))}
        </div>

        {mode === "single" ? (
          <>
            <Field
              label="Firma adı"
              htmlFor="isg-firm-name"
              error={errors.names ?? errors["names.0"]}
            >
              <CustomerNameInput
                id="isg-firm-name"
                placeholder="Kısa ad ya da ünvan yazın"
                value={name}
                onChange={(value) => {
                  setName(value);
                  setCustomerId(null);
                }}
                onSelectCustomer={(customer) => {
                  setCustomerId(registryIdOf(customer));
                  if (customer.district && !district)
                    setDistrict(customer.district);
                }}
                className={ISG_INPUT_CLASS}
                autoFocus
              />
              <p className="text-xs text-muted-foreground">
                Kokpit&apos;teki firma listesinden seçerseniz firma o kayda
                bağlanır. Listede yoksa yazdığınız ad kullanılır.
              </p>
            </Field>
            <Field label="İlçe" htmlFor="isg-firm-district">
              <Input
                id="isg-firm-district"
                value={district}
                onChange={(event) => setDistrict(event.target.value)}
                className={ISG_INPUT_CLASS}
                placeholder="Örn. Başakşehir"
              />
            </Field>
          </>
        ) : (
          <Field
            label="Firma adları"
            htmlFor="isg-firm-bulk"
            error={errors.names}
            hint="Her satıra bir firma yazın ya da Excel'deki firma sütununu kopyalayıp yapıştırın. Listede zaten olanlar atlanır."
          >
            <textarea
              id="isg-firm-bulk"
              value={bulk}
              onChange={(event) => setBulk(event.target.value)}
              rows={10}
              autoFocus
              className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              placeholder={"SİMİTÇİ DÜNYASI\nBOTA AYAKKABI\nBAŞTAŞ MOBİLYA"}
            />
            <p className="text-xs text-muted-foreground">
              {bulkNames.length} firma eklenecek.
            </p>
          </Field>
        )}

        {canAssign ? (
          <Field
            label="Atalı uzman"
            htmlFor="isg-firm-expert"
            hint="Boş bırakırsanız firma atanmamış olarak eklenir."
          >
            <select
              id="isg-firm-expert"
              value={expertId}
              onChange={(event) => setExpertId(event.target.value)}
              className={ISG_SELECT_CLASS}
            >
              <option value="">Atanmamış</option>
              {experts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            {expertId && (
              <AlsoVisitor checked={alsoVisitor} onChange={setAlsoVisitor} />
            )}
          </Field>
        ) : (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            Eklediğiniz firma takviminizde sağdaki listeye gelir. Atama
            yapılmaz.
          </p>
        )}

        <Field
          label="İşyeri hekimi"
          htmlFor="isg-firm-physician"
          hint={
            mode === "bulk"
              ? "Boş bırakabilirsiniz; sonra firma firma yazılabilir."
              : undefined
          }
        >
          <SuggestInput
            id="isg-firm-physician"
            value={physicianName}
            onValueChange={setPhysicianName}
            options={physicianOptions}
            arrowClassName=""
            className={cn(SUGGEST_FIELD_CLASS, ISG_INPUT_CLASS, "pr-9")}
            placeholder="Örn. Dr. Betül"
          />
        </Field>

        <Field
          label="Ayda kaç ziyaret"
          htmlFor="isg-firm-monthly"
          error={errors.monthlyVisits}
          hint="Takvimde firmanın yanında “planlanan / gereken” olarak görünür."
        >
          <Input
            id="isg-firm-monthly"
            type="number"
            min={0}
            max={31}
            value={monthlyVisits}
            onChange={(event) => setMonthlyVisits(event.target.value)}
            className={cn(ISG_INPUT_CLASS, "w-24")}
          />
        </Field>

        {mode === "single" && (
          <Field label="Not" htmlFor="isg-firm-note">
            <Input
              id="isg-firm-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={ISG_INPUT_CLASS}
            />
          </Field>
        )}

        {formError && <p className="text-sm text-destructive">{formError}</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={!canSave || saving}>
            {saving && <LoaderCircle className="animate-spin" aria-hidden />}
            {mode === "bulk" && bulkNames.length > 1
              ? `${bulkNames.length} firmayı ekle`
              : "Ekle"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}

/* ---------- Firma düzenle ---------- */

function EditFirmPanel({
  firm,
  manager,
  canAssign,
  experts,
  physicianSuggestions,
  onClose,
  onSaved,
}: {
  firm: IsgFirmWithStats;
  /** Ortak kısa adı değiştirebilir */
  manager: boolean;
  canAssign: boolean;
  experts: IsgExpert[];
  physicianSuggestions: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const physicianOptions = physicianSuggestions.map((name) => ({
    id: name,
    label: name,
  }));
  const [name, setName] = useState(firm.name);
  const [shortName, setShortName] = useState(firm.shortName ?? "");
  const [customerId, setCustomerId] = useState<number | null>(firm.customerId);
  const [customerName, setCustomerName] = useState(firm.customerName);
  const [district, setDistrict] = useState(firm.district ?? "");
  const [physicianName, setPhysicianName] = useState(firm.physicianName ?? "");
  const [monthlyVisits, setMonthlyVisits] = useState(
    String(firm.monthlyVisits),
  );
  const [note, setNote] = useState(firm.note ?? "");
  const [expertId, setExpertId] = useState<number | null>(firm.expertId);
  const [alsoVisitor, setAlsoVisitor] = useState(false);
  const reassigned = expertId !== firm.expertId;
  const readOnly = !firm.canEdit;
  // Yönetici ortak kısa adı, uzman kendi takvimindekini değiştirir
  const canRename = manager || firm.isListed;
  const renameOnly = readOnly && firm.isListed;
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);

  const run = async (action: () => Promise<unknown>, message: string) => {
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      await action();
      onSaved(message);
    } catch (err) {
      const fields = getFieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(errorMessage(err));
      setSaving(false);
    }
  };

  const save = () =>
    run(
      async () => {
        if (!manager && firm.isListed && shortName !== (firm.shortName ?? ""))
          await setIsgNickname(firm.id, shortName.trim() || null);
        if (readOnly) return;
        await updateIsgFirm(firm.id, {
          name,
          ...(manager ? { shortName: shortName.trim() || null } : {}),
          customerId,
          district,
          physicianName,
          monthlyVisits: Number(monthlyVisits) || 0,
          note,
          ...(reassigned ? { expertId } : {}),
        });
        if (reassigned && expertId && alsoVisitor)
          await setIsgVisitor([firm.id], expertId);
      },
      reassigned
        ? expertId
          ? `Firma ${experts.find((item) => item.id === expertId)?.name ?? "diğer uzman"} adlı uzmana atandı.`
          : "Firmanın uzman ataması kaldırıldı."
        : "Firma kaydedildi.",
    );

  const ended = firm.status === "ENDED";

  return (
    <SidePanel
      label={firm.canEdit ? "Firmayı düzenle" : "Firma bilgileri"}
      onClose={onClose}
    >
      <form
        className="flex flex-col gap-5 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!saving) void save();
        }}
      >
        <div>
          <h2 className="text-lg font-semibold">{firm.displayName}</h2>
          <p className="text-sm text-muted-foreground">
            Atalı uzman: {firm.expertName ?? "atanmamış"} · Gidilen ziyaret:{" "}
            {firm.doneVisitCount} · Son ziyaret:{" "}
            {formatIsgDate(firm.lastVisitDate)}
          </p>
        </div>

        {!readOnly && firm.isPrivate && !firm.customerId && (
          <LinkOfficialFirm
            firm={firm}
            disabled={saving}
            onLink={(official) =>
              run(
                () => linkIsgFirm(firm.id, official.id),
                `${firm.displayName} Kokpit kaydıyla eşleşti; takvimdeki adı aynı kaldı.`,
              )
            }
          />
        )}

        {readOnly && (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            {firm.expertId
              ? "Bu firma başka bir uzmana atanmış. Bilgilerini o uzman ya da İSG yöneticisi değiştirebilir."
              : "Bu firma henüz kimseye atanmamış. Atamayı yetkili kişi yapar."}{" "}
            {renameOnly
              ? "Kısa adını kendi takviminiz için değiştirebilirsiniz."
              : "Listenize eklerseniz kendi takviminiz için kısa ad verebilirsiniz."}
          </p>
        )}

        <fieldset disabled={!canRename} className="disabled:opacity-70">
          <Field
            label={
              manager ? "Ortak kısa ad" : "Kısa ad (yalnız sizin takviminizde)"
            }
            htmlFor="isg-edit-short"
            error={errors.shortName}
            hint={
              manager
                ? "Kendi kısa adını yazmamış uzmanların takviminde görünür. Boşsa unvandan kısaltılır."
                : "Takviminize sığacak bir ad yazabilirsiniz; öteki uzmanlarda değişmez. Boşsa ortak ad görünür."
            }
          >
            <Input
              id="isg-edit-short"
              value={shortName}
              onChange={(event) => setShortName(event.target.value)}
              maxLength={60}
              placeholder={firm.displayName}
              className={ISG_INPUT_CLASS}
            />
          </Field>
        </fieldset>

        <fieldset
          disabled={readOnly}
          className="flex flex-col gap-5 disabled:opacity-70"
        >
          <Field
            label="Resmi unvan"
            htmlFor="isg-edit-name"
            error={errors.name}
          >
            <Input
              id="isg-edit-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={ISG_INPUT_CLASS}
            />
          </Field>

          <Field
            label="Kokpit firma kaydı"
            htmlFor="isg-edit-customer"
            error={errors.customerId}
            hint={
              customerId
                ? undefined
                : "Bağlı değil. Ünvanla arayıp seçebilirsiniz."
            }
          >
            {customerId ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-2 text-sm">
                <span className="truncate">{customerName}</span>
                <button
                  type="button"
                  className="shrink-0 text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setCustomerId(null);
                    setCustomerName(null);
                  }}
                >
                  Bağlantıyı kaldır
                </button>
              </div>
            ) : (
              <CustomerNameInput
                id="isg-edit-customer"
                placeholder="Ünvan ya da vergi no yazın"
                value={customerName ?? ""}
                onChange={(value) => setCustomerName(value)}
                onSelectCustomer={(customer) => {
                  const id = registryIdOf(customer);
                  if (!id) return;
                  setCustomerId(id);
                  setCustomerName(customer.name);
                  if (customer.district && !district)
                    setDistrict(customer.district);
                }}
                className={ISG_INPUT_CLASS}
              />
            )}
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="İlçe" htmlFor="isg-edit-district">
              <Input
                id="isg-edit-district"
                value={district}
                onChange={(event) => setDistrict(event.target.value)}
                className={ISG_INPUT_CLASS}
              />
            </Field>
            <Field
              label="Ayda kaç ziyaret"
              htmlFor="isg-edit-monthly"
              error={errors.monthlyVisits}
            >
              <Input
                id="isg-edit-monthly"
                type="number"
                min={0}
                max={31}
                value={monthlyVisits}
                onChange={(event) => setMonthlyVisits(event.target.value)}
                className={ISG_INPUT_CLASS}
              />
            </Field>
          </div>

          <Field label="İşyeri hekimi" htmlFor="isg-edit-physician">
            <div className="relative">
              <Stethoscope
                className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <SuggestInput
                id="isg-edit-physician"
                value={physicianName}
                onValueChange={setPhysicianName}
                options={physicianOptions}
                arrowClassName=""
                className={cn(
                  SUGGEST_FIELD_CLASS,
                  ISG_INPUT_CLASS,
                  "pr-9 pl-8",
                )}
              />
            </div>
          </Field>

          <Field label="Not" htmlFor="isg-edit-note">
            <Input
              id="isg-edit-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={ISG_INPUT_CLASS}
            />
          </Field>

          {canAssign && (
            <Field
              label="Atalı uzman"
              htmlFor="isg-edit-expert"
              hint="Atama kimsenin firma listesini ve takvimini değiştirmez."
            >
              <select
                id="isg-edit-expert"
                value={expertId ?? ""}
                onChange={(event) =>
                  setExpertId(
                    event.target.value ? Number(event.target.value) : null,
                  )
                }
                className={ISG_SELECT_CLASS}
              >
                <option value="">Atanmamış</option>
                {expertOptions(experts, firm).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              {reassigned && !!expertId && (
                <AlsoVisitor checked={alsoVisitor} onChange={setAlsoVisitor} />
              )}
            </Field>
          )}
        </fieldset>

        {formError && <p className="text-sm text-destructive">{formError}</p>}

        {renameOnly ? (
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <LoaderCircle className="animate-spin" aria-hidden />}
              Kaydet
            </Button>
          </div>
        ) : readOnly ? (
          <div className="flex justify-end border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Kapat
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <div className="flex flex-wrap gap-2">
              {firm.expertId && canAssign && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  title="Firma atanmamışlara döner; başka bir uzman alabilir"
                  onClick={() => setConfirmRelease(true)}
                >
                  Atamayı kaldır
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() =>
                  run(
                    () =>
                      updateIsgFirm(firm.id, {
                        status: ended ? "ACTIVE" : "ENDED",
                      }),
                    ended
                      ? "Firma tekrar aktif."
                      : "Firma “Hizmet bitti” olarak işaretlendi.",
                  )
                }
              >
                {ended ? "Tekrar aktif yap" : "Hizmet bitti"}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
              >
                Sil
              </Button>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Vazgeç
              </Button>
              <Button type="submit" disabled={saving || name.trim().length < 2}>
                {saving && (
                  <LoaderCircle className="animate-spin" aria-hidden />
                )}
                Kaydet
              </Button>
            </div>
          </div>
        )}
      </form>

      <ConfirmDialog
        open={confirmRelease}
        title="Atama kaldırılsın mı?"
        description="Firma silinmez, “Atanmamış” olur. Uzmanların firma listesi ve takvimdeki ziyaretler değişmez."
        confirmLabel="Atamayı kaldır"
        destructive
        onCancel={() => setConfirmRelease(false)}
        onConfirm={() => {
          setConfirmRelease(false);
          void run(
            () => releaseIsgFirm(firm.id),
            "Firmanın ataması kaldırıldı.",
          );
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Firma silinsin mi?"
        description="Takvimde ziyareti olan firma silinemez; o durumda “Hizmet bitti” yapın."
        confirmLabel="Sil"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void run(() => deleteIsgFirm(firm.id), "Firma silindi.");
        }}
      />
    </SidePanel>
  );
}

function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error && (
        <p className="text-xs text-muted-foreground">{hint}</p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
