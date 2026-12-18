"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Search, Trash2 } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  ADJUSTMENT_KIND_LABELS,
  createAdjustments,
  deleteAdjustment,
  fetchAdjustments,
  fetchWageCards,
  formatAmount,
  MONTH_NAMES,
  parseAmount,
  personName,
  type Adjustment,
  type AdjustmentKind,
  type PeriodStatus,
  type WageCardRow,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import {
  Cell,
  errorText,
  FormField,
  HeadCell,
  Notice,
  PayrollTabs,
  PeriodPicker,
  PeriodStatusBadge,
  selectClass,
  TableCard,
  usePayrollPeriod,
} from "./payroll-shared";

const KIND_TONES: Record<AdjustmentKind, string> = {
  GROSS_EARNING: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  NET_EARNING: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  NET_DEDUCTION: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

/** Sık kullanılan kalemler: tür ve ad birlikte seçilir */
const PRESETS: { title: string; kind: AdjustmentKind }[] = [
  { title: "Prim", kind: "GROSS_EARNING" },
  { title: "İkramiye", kind: "GROSS_EARNING" },
  { title: "Satış primi", kind: "GROSS_EARNING" },
  { title: "Yol yardımı", kind: "NET_EARNING" },
  { title: "Yemek yardımı", kind: "NET_EARNING" },
  { title: "Avans", kind: "NET_DEDUCTION" },
  { title: "İcra", kind: "NET_DEDUCTION" },
  { title: "Nafaka", kind: "NET_DEDUCTION" },
  { title: "Özel sağlık sigortası", kind: "NET_DEDUCTION" },
];

/** Ek ödeme ve kesintiler: dönemlik kalemler */
export function AdjustmentsScreen() {
  const { year, month, setPeriod } = usePayrollPeriod();
  const [rows, setRows] = useState<Adjustment[] | null>(null);
  const [status, setStatus] = useState<PeriodStatus>("OPEN");
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchAdjustments(year, month);
      setRows(data.adjustments);
      setStatus(data.periodStatus);
      setError(null);
    } catch (err) {
      setError(errorText(err, "Kalemler alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRows(null);
    void load();
  }, [load]);

  const closed = status === "CLOSED";
  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return (rows ?? []).filter(
      (row) => !q || `${personName(row.person)} ${row.title}`.toLocaleLowerCase("tr-TR").includes(q),
    );
  }, [rows, query]);

  const totals = useMemo(() => {
    const sum = (kind: AdjustmentKind) =>
      visible.filter((row) => row.kind === kind).reduce((total, row) => total + Math.round(Number(row.amount) * 100), 0) / 100;
    return { gross: sum("GROSS_EARNING"), net: sum("NET_EARNING"), deduction: sum("NET_DEDUCTION") };
  }, [visible]);

  async function remove(row: Adjustment) {
    if (!window.confirm(`${personName(row.person)} · ${row.title} (${formatAmount(row.amount)} TL) silinsin mi?`)) return;
    try {
      await deleteAdjustment(row.id);
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Ek Ödeme ve Kesinti Fişleri"
        description="Prim, ikramiye, yol-yemek yardımı, avans, icra gibi dönemlik kalemler."
        actions={<PeriodPicker year={year} month={month} onChange={setPeriod} />}
      >
        <PayrollTabs />
      </PageHeader>

      {error && <Notice tone="error">{error}</Notice>}
      {closed && <Notice tone="info">Bu dönem kapatıldı; kalem eklenemez ve silinemez.</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{MONTH_NAMES[month - 1]} {year}</span>
        <PeriodStatusBadge status={status} />
        <div className="relative w-full max-w-60 sm:ml-2">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Personel ya da kalem ara" className="pl-8" />
        </div>
        <Button className="ml-auto" disabled={closed} onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          Kalem ekle
        </Button>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        <span className={cn("rounded-full px-3 py-1", KIND_TONES.GROSS_EARNING)}>Brüt ek ödeme: {formatAmount(String(totals.gross))}</span>
        <span className={cn("rounded-full px-3 py-1", KIND_TONES.NET_EARNING)}>Net ek ödeme: {formatAmount(String(totals.net))}</span>
        <span className={cn("rounded-full px-3 py-1", KIND_TONES.NET_DEDUCTION)}>Kesinti: {formatAmount(String(totals.deduction))}</span>
      </div>

      <TableCard>
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr>
              <HeadCell>Personel</HeadCell>
              <HeadCell>Kalem</HeadCell>
              <HeadCell>Tür</HeadCell>
              <HeadCell className="text-right">Tutar</HeadCell>
              <HeadCell>Not</HeadCell>
              <HeadCell>Ekleyen</HeadCell>
              <HeadCell />
            </tr>
          </thead>
          <tbody>
            {rows === null ? (
              <tr><td colSpan={7} className="py-8 text-center text-muted-foreground">Yükleniyor…</td></tr>
            ) : visible.length === 0 ? (
              <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">Bu dönemde ek ödeme ya da kesinti yok.</td></tr>
            ) : (
              visible.map((row) => (
                <tr key={row.id} className="border-b border-border/60 last:border-0">
                  <Cell className="font-medium">{personName(row.person)}</Cell>
                  <Cell>{row.title}</Cell>
                  <Cell>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", KIND_TONES[row.kind])}>
                      {ADJUSTMENT_KIND_LABELS[row.kind]}
                    </span>
                  </Cell>
                  <Cell className="text-right font-medium tabular-nums">
                    {row.kind === "NET_DEDUCTION" ? "−" : ""}
                    {formatAmount(row.amount)}
                  </Cell>
                  <Cell className="max-w-56 truncate text-muted-foreground">{row.note ?? "—"}</Cell>
                  <Cell className="text-xs text-muted-foreground">
                    {row.createdBy ?? "—"}
                    <div>{new Date(row.createdAt).toLocaleDateString("tr-TR")}</div>
                  </Cell>
                  <Cell className="text-right">
                    {!closed && (
                      <Button variant="ghost" size="icon" onClick={() => remove(row)} aria-label="Sil">
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </Cell>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableCard>

      {adding && (
        <AdjustmentPanel
          year={year}
          month={month}
          onClose={() => setAdding(false)}
          onSaved={async () => {
            setAdding(false);
            await load();
          }}
        />
      )}
    </div>
  );
}

function AdjustmentPanel({ year, month, onClose, onSaved }: { year: number; month: number; onClose: () => void; onSaved: () => void }) {
  const [people, setPeople] = useState<WageCardRow[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<AdjustmentKind>("GROSS_EARNING");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchWageCards()
      .then((rows) => setPeople(rows.filter((row) => row.card?.isActive)))
      .catch((err) => setError(errorText(err, "Personel listesi alınamadı.")));
  }, []);

  const filtered = (people ?? []).filter((row) =>
    personName(row.person).toLocaleLowerCase("tr-TR").includes(search.trim().toLocaleLowerCase("tr-TR")),
  );
  const toggle = (id: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseAmount(amount);
    if (selected.size === 0) return setError("En az bir personel seçin.");
    if (!title.trim()) return setError("Kalem adını yazın.");
    if (!parsed || Number(parsed) <= 0) return setError("Tutarı yazın (ör. 2.500,00).");
    setBusy(true);
    setError(null);
    try {
      await createAdjustments({ year, month, userIds: [...selected], kind, title: title.trim(), amount: parsed, note: note.trim() || null });
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SidePanel label="Kalem ekle" onClose={onClose} size="lg">
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">Ek ödeme / kesinti ekle</h2>
          <p className="text-sm text-muted-foreground">
            {MONTH_NAMES[month - 1]} {year}. Seçilen her kişiye aynı tutar ayrı ayrı eklenir.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((preset) => (
            <button
              key={preset.title}
              type="button"
              onClick={() => {
                setTitle(preset.title);
                setKind(preset.kind);
              }}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs transition",
                title === preset.title ? "border-teal-500 bg-teal-500/10" : "border-border hover:bg-muted",
              )}
            >
              {preset.title}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Kalem adı">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Prim" />
          </FormField>
          <FormField label="Tür">
            <select className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as AdjustmentKind)}>
              {(Object.keys(ADJUSTMENT_KIND_LABELS) as AdjustmentKind[]).map((key) => (
                <option key={key} value={key}>{ADJUSTMENT_KIND_LABELS[key]}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Tutar (TL, kişi başı)">
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="2.500,00" />
          </FormField>
          <FormField label="Not">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </FormField>
        </div>
        <p className="text-xs text-muted-foreground">
          Brüt ek ödeme SGK, gelir ve damga vergisine tabidir. Net ek ödeme vergisiz olarak nete eklenir. Kesinti netten düşülür.
        </p>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Personel ({selected.size} seçili)</h3>
            <button
              type="button"
              className="text-xs text-teal-700 hover:underline dark:text-teal-300"
              onClick={() =>
                setSelected(selected.size === filtered.length ? new Set() : new Set(filtered.map((row) => row.person.id)))
              }
            >
              {selected.size === filtered.length && filtered.length > 0 ? "Seçimi kaldır" : "Listedekilerin hepsini seç"}
            </button>
          </div>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Personel ara" />
          <div className="max-h-64 overflow-auto rounded-xl border border-border">
            {people === null ? (
              <p className="p-3 text-sm text-muted-foreground">Yükleniyor…</p>
            ) : filtered.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">Ücret kartı olan personel yok.</p>
            ) : (
              filtered.map((row) => (
                <label key={row.person.id} className="flex cursor-pointer items-center gap-2 border-b border-border/60 px-3 py-2 text-sm last:border-0 hover:bg-muted/50">
                  <input type="checkbox" checked={selected.has(row.person.id)} onChange={() => toggle(row.person.id)} className="size-4 accent-teal-600" />
                  <span className="flex-1">{personName(row.person)}</span>
                  <span className="text-xs text-muted-foreground">{row.person.company ?? ""}</span>
                </label>
              ))
            )}
          </div>
        </section>

        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={busy}>{busy ? "Ekleniyor…" : "Ekle"}</Button>
        </div>
      </form>
    </SidePanel>
  );
}
