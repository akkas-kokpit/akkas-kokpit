"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, MessageCircle, UserCog, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SidePanel } from "@/components/side-panel";
import {
  collectorOf,
  fetchAssignments,
  formatMoney,
  formatMoneyShort,
  moveFirmsCollector,
  setCollectorAssignment,
  type AssignableUser,
  type CollectorAssignment,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ErrorNote } from "../offers/offer-ui";
import type { DisplayRow } from "./rows";

/** Seçicide "(boş)" ve "atanmamış" */
export const EMPTY_COLLECTOR = "__bos__";
export const NO_ASSIGNEE = "__yok__";

export type AssignmentFilter = { collector: string; assignee: string };

/** Tahsilat takibi ve sorumlu süzgeci: Bugün, Tüm firmalar ve Genel durum'da aynı */
export function applyAssignmentFilter(rows: DisplayRow[], f: AssignmentFilter) {
  if (!f.collector && !f.assignee) return rows;
  return rows.filter((r) => {
    if (f.collector) {
      const c = collectorOf(r);
      if (f.collector === EMPTY_COLLECTOR ? c !== "" : c !== f.collector) return false;
    }
    if (f.assignee) {
      const id = r.assignee?.id;
      if (f.assignee === NO_ASSIGNEE ? id !== undefined : String(id) !== f.assignee) return false;
    }
    return true;
  });
}

/** Açık tahsilat / sorumlu süzgeçlerinin adları (Tüm firmalar'daki "açık süzgeçler" satırı için) */
export function assignmentFilterLabels(rows: DisplayRow[], f: AssignmentFilter): string[] {
  const out: string[] = [];
  if (f.collector) out.push(`Tahsilat takibi: ${f.collector === EMPTY_COLLECTOR ? "(boş)" : f.collector}`);
  if (f.assignee) {
    const name = f.assignee === NO_ASSIGNEE ? "Atanmamış" : rows.find((r) => String(r.assignee?.id) === f.assignee)?.assignee?.name;
    out.push(`Sorumlu: ${name ?? "seçili kişi"}`);
  }
  return out;
}

type CollectorStat = { collector: string; firms: number; total: number };

function collectorStats(rows: DisplayRow[]) {
  const map = new Map<string, CollectorStat>();
  for (const r of rows) {
    if (r.balance <= 0) continue;
    const c = collectorOf(r);
    const s = map.get(c) ?? { collector: c, firms: 0, total: 0 };
    s.firms++;
    s.total += r.balance;
    map.set(c, s);
  }
  return [...map.values()].sort((a, b) =>
    a.collector === "" ? 1 : b.collector === "" ? -1 : a.collector.localeCompare(b.collector, "tr", { numeric: true }),
  );
}

/**
 * Sekmelerin üstündeki süzgeç satırı: Tahsilat takibi, sorumlu, atamalar ve toplu gönderim.
 * Kısıtlı kullanıcıda (yalnız kendi firmaları) atama ve sorumlu seçicisi görünmez.
 */
export function AssignmentBar({
  rows,
  visibleRows,
  filter,
  onFilter,
  viewAll,
  sendable,
  showBulk,
  canBulkSend,
  bulkHint,
  onBulkSend,
  onAssignmentsChanged,
}: {
  /** Seçili grup şirketinin firmaları (süzülmeden) */
  rows: DisplayRow[];
  /** Süzgeçten geçen firmalar (taşıma listesi) */
  visibleRows: DisplayRow[];
  filter: AssignmentFilter;
  onFilter: (next: AssignmentFilter) => void;
  viewAll: boolean;
  /** Süzgece göre şimdi gönderilebilecek firma sayısı */
  sendable: number;
  /** WhatsApp gönderme yetkisi yoksa toplu gönderim düğmesi hiç görünmez */
  showBulk: boolean;
  canBulkSend: boolean;
  /** Toplu gönderim neden kapalı (WhatsApp kapalı vb.) */
  bulkHint: string | null;
  onBulkSend: () => void;
  onAssignmentsChanged: () => void;
}) {
  const stats = useMemo(() => collectorStats(rows), [rows]);
  const assignees = useMemo(() => {
    const map = new Map<number, { id: number; name: string; firms: number }>();
    let none = 0;
    for (const r of rows) {
      if (r.balance <= 0) continue;
      if (!r.assignee) {
        none++;
        continue;
      }
      const a = map.get(r.assignee.id) ?? { id: r.assignee.id, name: r.assignee.name, firms: 0 };
      a.firms++;
      map.set(a.id, a);
    }
    return { list: [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "tr")), none };
  }, [rows]);
  const [panel, setPanel] = useState(false);
  const [moving, setMoving] = useState(false);
  const active = !!filter.collector || !!filter.assignee;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5">
      <label className="flex items-center gap-1.5 text-xs">
        <span className="text-muted-foreground">Tahsilat takibi</span>
        <select
          value={filter.collector}
          onChange={(e) => onFilter({ ...filter, collector: e.target.value })}
          className={cn(
            "h-8 max-w-56 rounded-md border bg-background px-2 text-xs",
            filter.collector ? "border-primary font-medium ring-1 ring-primary" : "border-input",
          )}
        >
          <option value="">Tümü</option>
          {stats.map((s) => (
            <option key={s.collector || EMPTY_COLLECTOR} value={s.collector || EMPTY_COLLECTOR}>
              {s.collector || "(boş)"} · {s.firms}
            </option>
          ))}
        </select>
      </label>

      {viewAll && (
        <label className="flex items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Sorumlu</span>
          <select
            value={filter.assignee}
            onChange={(e) => onFilter({ ...filter, assignee: e.target.value })}
            className={cn(
              "h-8 max-w-48 rounded-md border bg-background px-2 text-xs",
              filter.assignee ? "border-primary font-medium ring-1 ring-primary" : "border-input",
            )}
          >
            <option value="">Herkes</option>
            {assignees.list.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.name} · {a.firms}
              </option>
            ))}
            {assignees.none > 0 && <option value={NO_ASSIGNEE}>Atanmamış · {assignees.none}</option>}
          </select>
        </label>
      )}

      {active && (
        <button
          type="button"
          onClick={() => onFilter({ collector: "", assignee: "" })}
          className="text-xs font-medium text-primary hover:underline"
        >
          Süzgeci temizle
        </button>
      )}

      {viewAll && (
        <Button variant="outline" className="h-8 px-3 text-xs" onClick={() => setMoving(true)}>
          <ArrowRightLeft aria-hidden />
          Firmaları taşı
        </Button>
      )}

      {viewAll ? (
        <Button variant="outline" className="h-8 px-3 text-xs" onClick={() => setPanel(true)}>
          <UserCog aria-hidden />
          Tahsilat atamaları
          {assignees.none > 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-900">
              {assignees.none} atanmamış
            </span>
          )}
        </Button>
      ) : (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <Users className="size-3.5" aria-hidden />
          Size atanan firmalar gösteriliyor
        </span>
      )}

      {showBulk && (
      <div className="ml-auto flex items-center gap-2">
        {bulkHint && <span className="hidden text-[11px] text-muted-foreground 2xl:inline">{bulkHint}</span>}
        <Button
          className="h-8 bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
          disabled={!canBulkSend || sendable === 0}
          onClick={onBulkSend}
          title={
            sendable === 0
              ? "Şu an mesaj gidecek firma yok"
              : `Kurala uyan firmalara WhatsApp mesajı gönder (önce liste gösterilir)${bulkHint ? ` · ${bulkHint}` : ""}`
          }
        >
          <MessageCircle aria-hidden />
          Toplu WhatsApp gönder
          <span className="rounded-full bg-white/20 px-2 text-xs tabular-nums">{sendable.toLocaleString("tr-TR")}</span>
        </Button>
      </div>
      )}

      {moving && (
        <SidePanel label="Firmaları başka tahsilata taşı" onClose={() => setMoving(false)} size="lg" scaled>
          <MovePanel
            rows={visibleRows.filter((r) => r.balance > 0)}
            collectors={stats.map((s) => s.collector).filter(Boolean)}
            filterLabel={filter.collector ? (filter.collector === EMPTY_COLLECTOR ? "(boş)" : filter.collector) : null}
            onDone={() => {
              setMoving(false);
              onAssignmentsChanged();
            }}
          />
        </SidePanel>
      )}

      {panel && (
        <SidePanel label="Tahsilat atamaları" onClose={() => setPanel(false)} size="md" scaled>
          <AssignmentsPanel
            stats={stats}
            onFilterEmpty={() => {
              onFilter({ collector: EMPTY_COLLECTOR, assignee: "" });
              setPanel(false);
            }}
            onChanged={onAssignmentsChanged}
          />
        </SidePanel>
      )}
    </div>
  );
}

/** Tahsilat Takibi değerlerini kişilere ver */
function AssignmentsPanel({
  stats,
  onFilterEmpty,
  onChanged,
}: {
  stats: CollectorStat[];
  onFilterEmpty: () => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<{ collectors: CollectorAssignment[]; users: AssignableUser[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Kaydedilmemiş değişiklikler: Tahsilat takibi → kişi (null = atamayı kaldır) */
  const [draft, setDraft] = useState<Map<string, number | null>>(new Map());
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAssignments()
      .then((d) => !cancelled && setData(d))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Atamalar yüklenemedi."));
    return () => {
      cancelled = true;
    };
  }, []);

  // "Tahsilat-6", "Tahsilat 6", "TAHSİLAT6" aynı tahsilat (sunucudaki collectorKey ile aynı)
  const key = (v: string) =>
    (v.replace(/\([^)]*\)/g, " ").trim() || v)
      .toLocaleLowerCase("tr-TR")
      .replace(/[çğıöşü]/g, (ch) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[ch] ?? ch)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");
  const assignedTo = (collector: string) =>
    data?.collectors.find((c) => key(c.collector) === key(collector))?.userId ?? null;
  const empty = stats.find((s) => s.collector === "");
  const named = stats.filter((s) => s.collector !== "");

  const current = (collector: string) => (draft.has(collector) ? draft.get(collector)! : assignedTo(collector));
  const changes = [...draft].filter(([collector, userId]) => userId !== assignedTo(collector));
  const userName = (id: number | null) => (id === null ? "Atanmamış" : (data?.users.find((u) => u.id === id)?.name ?? "?"));

  async function saveAll() {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      let collectors = data?.collectors ?? [];
      for (const [collector, userId] of changes) collectors = await setCollectorAssignment(collector, userId);
      setData((d) => (d ? { ...d, collectors } : d));
      setDraft(new Map());
      setSaved(`${changes.length} atama kaydedildi.`);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-5">
      <div>
        <h2 className="text-base font-semibold">Tahsilat atamaları</h2>
        <p className="text-xs text-muted-foreground">
          DİA&apos;daki her Tahsilat Takibi değerini bir kişiye verin. &quot;Tüm tahsilatları gör&quot; yetkisi olmayan kişi
          Cari Borçlar&apos;da yalnız kendisine atanan firmaları görür ve iletişim kişisi / telefon girebilir.
        </p>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!data && !error && <p className="text-xs text-muted-foreground">Yükleniyor…</p>}
      {data && (
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-left text-[11px] text-muted-foreground">
              <th className="py-1.5 font-medium">Tahsilat takibi</th>
              <th className="py-1.5 text-right font-medium">Firma</th>
              <th className="py-1.5 text-right font-medium">Bakiye</th>
              <th className="py-1.5 pl-3 font-medium">Sorumlu</th>
            </tr>
          </thead>
          <tbody>
            {named.map((s) => {
              const userId = current(s.collector);
              const changed = userId !== assignedTo(s.collector);
              return (
                <tr key={s.collector} className={cn("border-b border-border/60", changed && "bg-sky-50")}>
                  <td className="py-1.5 font-medium">{s.collector}</td>
                  <td className="py-1.5 text-right tabular-nums">{s.firms}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatMoneyShort(s.total)}</td>
                  <td className="py-1.5 pl-3">
                    <label className="sr-only" htmlFor={`as-${s.collector}`}>
                      {s.collector} sorumlusu
                    </label>
                    <select
                      id={`as-${s.collector}`}
                      value={userId ?? ""}
                      disabled={busy}
                      onChange={(e) => {
                        const next = e.target.value ? Number(e.target.value) : null;
                        setSaved(null);
                        setDraft((d) => new Map(d).set(s.collector, next));
                      }}
                      className={cn(
                        "h-8 w-full min-w-40 rounded-md border bg-background px-2 text-xs",
                        changed ? "border-sky-400 ring-1 ring-sky-400" : userId ? "border-input" : "border-amber-300 bg-amber-50",
                      )}
                    >
                      <option value="">Atanmamış</option>
                      {data.users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {saved && !changes.length && <p className="text-xs font-medium text-emerald-700">{saved}</p>}
      {changes.length > 0 && (
        <div className="sticky bottom-0 flex flex-col gap-2 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs shadow-sm">
          <span className="font-semibold">{changes.length} değişiklik kaydedilmedi:</span>
          <ul className="flex flex-col gap-0.5">
            {changes.map(([collector, userId]) => (
              <li key={collector}>
                {collector}: {userName(assignedTo(collector))} → <b>{userName(userId)}</b>
              </li>
            ))}
          </ul>
          <div className="flex gap-1.5">
            <Button className="h-8 px-3 text-xs" disabled={busy} onClick={() => void saveAll()}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
            <Button variant="outline" className="h-8 px-3 text-xs" disabled={busy} onClick={() => setDraft(new Map())}>
              Vazgeç
            </Button>
          </div>
        </div>
      )}
      {empty && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span className="flex-1">
            <b>{empty.firms} firmada Tahsilat takibi boş</b> ({formatMoneyShort(empty.total)}). Bunları firmayı açıp
            &quot;Ayar ve hatırlatma&quot; sekmesinden tek tek birine atayın.
          </span>
          <Button variant="outline" className="h-7 px-2 text-xs" onClick={onFilterEmpty}>
            Bu firmaları listele
          </Button>
        </div>
      )}
    </div>
  );
}

/** Var olan Tahsilat Takibi değerlerinden seç ya da yenisini yaz */
/** "Tahsilat-6", "Tahsilat 6", "TAHSİLAT6 (021)" aynı tahsilat (sunucudaki collectorKey ile aynı) */
export const collectorKeyOf = (v: string) =>
  (v.replace(/\([^)]*\)/g, " ").trim() || v)
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (ch) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");

/**
 * Taşınacak Tahsilat Takibi: yalnız listeden seçilir (yazım hatası yeni, sahipsiz tahsilat
 * açmasın). Her seçenekte sorumlu kişi; seçince "taşınınca kim görecek" yazar.
 */
export function CollectorPicker({
  id,
  value,
  onChange,
  collectors,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  collectors: string[];
  disabled?: boolean;
}) {
  const [owners, setOwners] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchAssignments()
      .then((d) => {
        if (cancelled) return;
        const names = new Map(d.users.map((u) => [u.id, u.name]));
        setOwners(new Map(d.collectors.map((c) => [collectorKeyOf(c.collector), names.get(c.userId) ?? "?"])));
      })
      .catch(() => !cancelled && setOwners(new Map()));
    return () => {
      cancelled = true;
    };
  }, []);
  const ownerOf = (c: string) => owners?.get(collectorKeyOf(c)) ?? null;
  // Aynı tahsilatın farklı yazımları tek seçenek
  const options = [...new Map(collectors.filter(Boolean).map((c) => [collectorKeyOf(c), c])).values()].sort((a, b) =>
    a.localeCompare(b, "tr", { numeric: true }),
  );
  const owner = value ? ownerOf(value) : null;
  return (
    <>
      <select
        id={id}
        value={value}
        disabled={disabled || owners === null}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-8 min-w-56 rounded-md border bg-background px-2 text-xs",
          value ? "border-sky-400 ring-1 ring-sky-400" : "border-input",
        )}
      >
        <option value="">{owners === null ? "Yükleniyor…" : "Tahsilat seçin"}</option>
        {options.map((c) => (
          <option key={c} value={c}>
            {c} — {ownerOf(c) ?? "sorumlu yok"}
          </option>
        ))}
      </select>
      {value && (
        <span className={cn("text-[11px]", owner ? "text-muted-foreground" : "font-medium text-amber-700")}>
          {owner ? `→ Taşınınca ${owner} görür` : "→ Bu tahsilatın sorumlusu yok; önce Tahsilat atamaları'ndan kişi verin"}
        </span>
      )}
    </>
  );
}

/** Seçilen firmaları başka bir Tahsilat Takibi'ne taşı (DİA değişmez; Kokpit'te kalıcı) */
function MovePanel({
  rows,
  collectors,
  filterLabel,
  onDone,
}: {
  rows: DisplayRow[];
  collectors: string[];
  filterLabel: string | null;
  onDone: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = query.toLocaleLowerCase("tr-TR").trim();
  const list = q ? rows.filter((r) => r.title.toLocaleLowerCase("tr-TR").includes(q) || (r.code ?? "").includes(q)) : rows;
  const allPicked = list.length > 0 && list.every((r) => picked.has(r.firmRef));
  const pickedTotal = rows.filter((r) => picked.has(r.firmRef)).reduce((t, r) => t + r.balance, 0);

  function toggle(ref: string) {
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });
  }

  async function move(collector: string | null) {
    setBusy(true);
    setError(null);
    try {
      await moveFirmsCollector([...picked], collector);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Taşınamadı.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-5">
      <div>
        <h2 className="text-base font-semibold">Firmaları başka tahsilata taşı</h2>
        <p className="text-xs text-muted-foreground">
          {filterLabel ? `“${filterLabel}” listesindeki` : "Listedeki"} firmalardan seçin, yeni Tahsilat Takibi&apos;ni
          listeden seçin. DİA&apos;daki değer değişmez; Kokpit&apos;te sonraki Excel yüklemelerinde de yeni değer geçerli olur ve firma o
          tahsilatın sorumlusuna geçer.
        </p>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="move-search">
          Firma ara
        </label>
        <input
          id="move-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Firma ara"
          className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-xs"
        />
        <label className="flex items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            checked={allPicked}
            onChange={() =>
              setPicked((p) => {
                const next = new Set(p);
                for (const r of list) {
                  if (allPicked) next.delete(r.firmRef);
                  else next.add(r.firmRef);
                }
                return next;
              })
            }
            className="accent-primary"
          />
          Hepsini seç ({list.length})
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted/80 backdrop-blur">
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="w-8 py-1.5 pl-2" aria-label="Seç" />
              <th className="py-1.5 font-medium">Firma</th>
              <th className="py-1.5 font-medium">Tahsilat takibi</th>
              <th className="py-1.5 pr-2 text-right font-medium">Bakiye</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr
                key={r.firmRef}
                className={cn("cursor-pointer border-t border-border/60", picked.has(r.firmRef) && "bg-primary/5")}
                onClick={() => toggle(r.firmRef)}
              >
                <td className="py-1.5 pl-2">
                  <input
                    type="checkbox"
                    aria-label={`${r.title} seç`}
                    checked={picked.has(r.firmRef)}
                    onChange={() => toggle(r.firmRef)}
                    onClick={(e) => e.stopPropagation()}
                    className="accent-primary"
                  />
                </td>
                <td className="py-1.5">
                  <span className="block truncate font-medium">{r.title}</span>
                  <span className="text-[11px] text-muted-foreground">{[r.unit, r.code].filter(Boolean).join(" · ")}</span>
                </td>
                <td className="py-1.5">
                  {collectorOf(r) || <span className="text-muted-foreground">(boş)</span>}
                  {r.movedCollector && (
                    <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] text-sky-800" title={`DİA'da: ${r.dia?.collector || "boş"}`}>
                      taşındı
                    </span>
                  )}
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{formatMoney(r.balance)}</td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-muted-foreground">
                  Firma yok.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
        <span className="font-medium">
          {picked.size} firma seçildi{picked.size > 0 && ` · ${formatMoneyShort(pickedTotal)}`}
        </span>
        <label className="ml-auto flex items-center gap-1.5" htmlFor="move-target">
          <span className="text-muted-foreground">Yeni tahsilat</span>
        </label>
        <CollectorPicker id="move-target" value={target} onChange={setTarget} collectors={collectors} disabled={busy} />
        <Button className="h-8 px-3 text-xs" disabled={busy || picked.size === 0 || !target.trim()} onClick={() => void move(target)}>
          <ArrowRightLeft aria-hidden />
          Taşı
        </Button>
        <Button
          variant="outline"
          className="h-8 px-3 text-xs"
          disabled={busy || picked.size === 0}
          title="Seçilen firmaların Kokpit'teki taşımasını kaldır, DİA'daki değer geçerli olsun"
          onClick={() => void move(null)}
        >
          DİA&apos;daki değere döndür
        </Button>
      </div>
    </div>
  );
}
