"use client";

import { useEffect, useState } from "react";
import { Check, GripVertical, Pencil, Plus, Search, X } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  searchKvkCalendarFirms,
  type KvkCalendarFirm,
} from "@/lib/kvk-calendar";
import { cn } from "@/lib/utils";

/** Sürüklenen firmanın kısa adı */
export const KVK_FIRM_DRAG_TYPE = "application/x-kvk-firm";

/** Firma olmayan gün işleri: takvime bu adla yazılır */
export const KVK_DAY_WORKS: KvkCalendarFirm[] = [
  "OFİS",
  "HOME OFİS",
  "EĞİTİM",
  "İZİN",
].map((label, index) => ({
  id: -1 - index,
  label,
  name: label,
  district: null,
}));

const lower = (text: string) => text.toLocaleLowerCase("tr-TR");

/**
 * Takvimin sağındaki "Firma listem": Akkaş İSG'deki kutunun aynı düzeni.
 * Arama önce listede, sonra çalışılan bütün firmalarda yapılır; + ile listeye
 * eklenir, × ile çıkarılır. Takvime yazılanlar bundan etkilenmez.
 */
export function KvkFirmList({
  title,
  firms,
  countOf,
  selectedId,
  onSelect,
  onChange,
  onRename,
  onHide,
}: {
  /** Yönetici başka uzmanın listesindeyse "Firma listesi" */
  title: string;
  firms: KvkCalendarFirm[];
  /** Firmanın bu ay kaç güne yazıldığı */
  countOf: (firm: KvkCalendarFirm) => number;
  selectedId: number | null;
  onSelect: (firm: KvkCalendarFirm | null) => void;
  onChange: (firm: KvkCalendarFirm, listed: boolean) => void;
  /** null: otomatik ada döner. Başarılıysa true */
  onRename: (
    firm: KvkCalendarFirm,
    shortName: string | null,
  ) => Promise<boolean>;
  onHide: () => void;
}) {
  const [renaming, setRenaming] = useState<{ id: number; text: string } | null>(
    null,
  );
  const submitName = async (firm: KvkCalendarFirm) => {
    const text = renaming?.text.trim().replace(/\s+/g, " ") ?? "";
    if (text === firm.label || (await onRename(firm, text || null)))
      setRenaming(null);
  };
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<{
    query: string;
    firms: KvkCalendarFirm[];
  } | null>(null);
  const [asking, setAsking] = useState<{
    firm: KvkCalendarFirm;
    listed: boolean;
  } | null>(null);

  const query = search.trim();
  useEffect(() => {
    if (query.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchKvkCalendarFirms(query)
        .then((result) => !cancelled && setFound({ query, firms: result }))
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const own = new Set(firms.map((firm) => firm.id));
  const visible = firms.filter((firm) =>
    lower(`${firm.label} ${firm.name} ${firm.district ?? ""}`).includes(
      lower(query),
    ),
  );
  const searched = query.length >= 2 && found?.query === query;
  const others = searched
    ? found.firms.filter((firm) => !own.has(firm.id))
    : [];
  const unplanned = firms.filter((firm) => countOf(firm) === 0).length;

  const row = (firm: KvkCalendarFirm, listed: boolean) => {
    const active = selectedId === firm.id;
    const count = countOf(firm);
    const detail = [firm.name !== firm.label ? firm.name : null, firm.district]
      .filter(Boolean)
      .join(" · ");
    if (listed && renaming?.id === firm.id)
      return (
        <li key={firm.id}>
          <form
            className="flex items-center gap-1 py-1 pl-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void submitName(firm);
            }}
          >
            <input
              autoFocus
              maxLength={60}
              aria-label={`${firm.name} için kısa ad`}
              placeholder={firm.name}
              value={renaming.text}
              onChange={(event) =>
                setRenaming({ id: firm.id, text: event.target.value })
              }
              onKeyDown={(event) => event.key === "Escape" && setRenaming(null)}
              className="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base outline-none focus:border-ring sm:text-[13px]"
            />
            <button
              type="submit"
              title="Kaydet"
              aria-label="Kısa adı kaydet"
              className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md bg-primary text-primary-foreground"
            >
              <Check className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              title="Vazgeç"
              aria-label="Vazgeç"
              onClick={() => setRenaming(null)}
              className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-muted"
            >
              <X className="size-4" aria-hidden />
            </button>
          </form>
        </li>
      );
    return (
      <li key={firm.id} className="flex items-center">
        <button
          type="button"
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(KVK_FIRM_DRAG_TYPE, firm.label);
            event.dataTransfer.effectAllowed = "copyMove";
          }}
          aria-pressed={active}
          onClick={() => onSelect(active ? null : firm)}
          title={detail || firm.label}
          className={cn(
            "group flex min-h-8 min-w-0 flex-1 cursor-grab items-center gap-1.5 rounded-md px-1.5 py-1 text-left hover:bg-muted active:cursor-grabbing",
            active && "bg-teal-50 ring-1 ring-teal-600 dark:bg-teal-950",
          )}
        >
          <GripVertical
            className="size-3.5 shrink-0 text-muted-foreground/50 group-hover:text-muted-foreground"
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">
              {firm.label}
            </span>
            {detail && (
              <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                {detail}
              </span>
            )}
          </span>
          {listed && (
            <span
              title={
                count ? `Bu ay ${count} kez yazıldı` : "Bu ay henüz yazılmadı"
              }
              className={cn(
                "shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums",
                count
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100",
              )}
            >
              {count}
            </span>
          )}
        </button>
        {listed && (
          <button
            type="button"
            onClick={() => setRenaming({ id: firm.id, text: firm.label })}
            title="Kısa adı değiştir (yalnız sizin takviminizde)"
            aria-label={`${firm.label} kısa adını değiştir`}
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground/60 hover:bg-muted hover:text-foreground"
          >
            <Pencil className="size-4" aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={() => setAsking({ firm, listed: !listed })}
          title={listed ? "Listemden çıkar" : "Listeme ekle"}
          aria-label={`${firm.label} ${listed ? "listeden çıkar" : "listeye ekle"}`}
          className={cn(
            "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md",
            listed
              ? "text-muted-foreground/60 hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950"
              : "text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950",
          )}
        >
          {listed ? (
            <X className="size-[18px]" aria-hidden />
          ) : (
            <Plus className="size-[18px]" aria-hidden />
          )}
        </button>
      </li>
    );
  };

  return (
    <aside
      aria-label={title}
      className="order-1 flex max-h-80 flex-col overflow-hidden rounded-xl border border-border bg-card lg:sticky lg:top-0 lg:order-2 lg:max-h-[calc((100dvh-7rem)/0.68)]"
    >
      <div className="flex flex-col gap-1.5 border-b border-border p-2">
        <div className="flex items-center justify-between gap-2">
          <h2
            className="text-sm font-semibold"
            title="Firmanın yanındaki sayı: bu ay kaç güne yazıldığı"
          >
            {title}{" "}
            <span className="font-normal text-muted-foreground">
              ({firms.length})
            </span>
          </h2>
          <button
            type="button"
            onClick={onHide}
            title="Takvim bütün genişliği kullansın"
            className="cursor-pointer text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            Gizle
          </button>
        </div>
        {unplanned > 0 && (
          <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
            {/* Aşağıdaki sarı "0" etiketinin anlamı */}
            <span
              className="size-2.5 shrink-0 rounded-full bg-amber-300"
              aria-hidden
            />
            {unplanned} firmanın bu ay ziyareti yok.
          </p>
        )}
        <label className="flex h-9 items-center gap-2 rounded-lg border border-input bg-background px-2 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
          <Search
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <input
            type="search"
            aria-label="Firma ara"
            placeholder="Firma ara"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {KVK_DAY_WORKS.map((work) => (
            <button
              key={work.id}
              type="button"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(KVK_FIRM_DRAG_TYPE, work.label);
                event.dataTransfer.effectAllowed = "copyMove";
              }}
              aria-pressed={selectedId === work.id}
              onClick={() => onSelect(selectedId === work.id ? null : work)}
              title="Güne sürükleyin ya da seçip güne tıklayın"
              className={cn(
                "cursor-grab rounded-md border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground",
                selectedId === work.id &&
                  "border-teal-600 bg-teal-50 text-teal-900 dark:bg-teal-950 dark:text-teal-100",
              )}
            >
              {work.label}
            </button>
          ))}
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {visible.map((firm) => row(firm, true))}
        {firms.length === 0 && !query && (
          <li className="px-2 py-6 text-center text-xs text-muted-foreground">
            Liste boş. Yukarıya firma adını yazıp + ile ekleyin.
          </li>
        )}
        {searched && visible.length === 0 && others.length === 0 && (
          <li className="px-2 py-6 text-center text-xs text-muted-foreground">
            Aramaya uyan firma yok. Takvimdeki güne adını elle yazabilirsiniz.
          </li>
        )}
        {others.length > 0 && (
          <li className="mt-2 border-t border-border px-1.5 pt-2 pb-1 text-[11px] text-muted-foreground">
            <b className="block uppercase">Diğer firmalar</b>
            Güne sürükleyin ya da + ile listeye ekleyin.
          </li>
        )}
        {others.map((firm) => row(firm, false))}
      </ul>
      {asking && (
        <ConfirmDialog
          open
          title={
            asking.listed
              ? `${asking.firm.label} listeye eklensin mi?`
              : `${asking.firm.label} listeden çıkarılsın mı?`
          }
          description={
            asking.listed
              ? asking.firm.name
              : "Takvime yazdıklarınız silinmez. Aramayla bulup yeniden ekleyebilirsiniz."
          }
          confirmLabel={asking.listed ? "Listeye ekle" : "Listeden çıkar"}
          destructive={!asking.listed}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            onChange(asking.firm, asking.listed);
            setAsking(null);
          }}
        />
      )}
    </aside>
  );
}
