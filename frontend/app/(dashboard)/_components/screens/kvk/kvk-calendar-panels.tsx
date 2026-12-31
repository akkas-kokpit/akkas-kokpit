"use client";

import { useEffect, useState } from "react";
import { FileSpreadsheet, LoaderCircle } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  KVK_CELL_STATUS_LABEL,
  searchKvkCalendarFirms,
  type KvkCalendarFirm,
  type KvkCell,
  type KvkExcelProgram,
} from "@/lib/kvk-calendar";
import { cn } from "@/lib/utils";

import { KVK_DAY_WORKS } from "./kvk-firm-list";
import { errorText } from "./kvk-shared";

/* ---------- Takvimdeki kayıt ---------- */

export function KvkCellPanel({
  cell,
  title,
  days,
  onClose,
  onSave,
  onDelete,
}: {
  cell: KvkCell;
  title: string;
  /** Taşınabilecek günler: açık olan ay */
  days: { date: string; label: string }[];
  onClose: () => void;
  onSave: (next: KvkCell) => void;
  onDelete: () => void;
}) {
  const [status, setStatus] = useState(cell.status);
  const [text, setText] = useState(cell.text);
  const [note, setNote] = useState(cell.note ?? "");
  const [date, setDate] = useState(cell.date);
  const [confirming, setConfirming] = useState(false);
  return (
    <SidePanel label="Takvim kaydı" onClose={onClose}>
      <form
        className="flex flex-col gap-5 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            ...cell,
            date,
            status,
            text: text.trim().replace(/\s+/g, " "),
            note: note.trim() || null,
          });
        }}
      >
        <div>
          <p className="text-sm text-muted-foreground">{title}</p>
          <h2 className="text-lg font-semibold">{cell.text}</h2>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Durum</span>
          <div className="grid grid-cols-3 gap-1.5">
            {(["PLANNED", "DONE", "MISSED"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => setStatus(value)}
                className={cn(
                  "cursor-pointer rounded-lg border px-2 py-2 text-sm",
                  status !== value &&
                    "border-border text-muted-foreground hover:text-foreground",
                  status === value &&
                    {
                      PLANNED:
                        "border-teal-600 bg-teal-50 font-medium dark:bg-teal-950",
                      DONE: "border-emerald-600 bg-emerald-50 font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
                      MISSED:
                        "border-red-600 bg-red-50 font-medium text-red-900 dark:bg-red-950 dark:text-red-100",
                    }[value],
                )}
              >
                {KVK_CELL_STATUS_LABEL[value]}
              </button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Not
          <textarea
            rows={3}
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="rounded-lg border border-input bg-background px-2.5 py-2 text-base font-normal outline-none focus-visible:border-ring md:text-sm"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Gün
          <select
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm font-normal"
          >
            {days.map((day) => (
              <option key={day.date} value={day.date}>
                {day.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Yazı (yalnız bu gün)
          <Input
            required
            maxLength={120}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="destructive"
            onClick={() => setConfirming(true)}
          >
            Takvimden çıkar
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit">Kaydet</Button>
          </div>
        </div>
      </form>
      <ConfirmDialog
        open={confirming}
        title="Takvimden çıkarılsın mı?"
        description="Kayıt bu günden silinir. Firma listede kalır."
        confirmLabel="Çıkar"
        destructive
        onCancel={() => setConfirming(false)}
        onConfirm={onDelete}
      />
    </SidePanel>
  );
}

/* ---------- Excel'den yükle ---------- */

const shortDate = (date: string) => date.split("-").reverse().join(".");

const lower = (text: string) => text.toLocaleLowerCase("tr-TR");
const DAY_WORK_NAMES = new Set(KVK_DAY_WORKS.map((work) => lower(work.label)));

type ProgramItem = { date: string; text: string; original: string };
type NameRow = KvkExcelProgram["names"][number];

export function KvkExcelPanel({
  read,
  listed,
  onClose,
  countNew,
  onConfirm,
}: {
  read: (file: File) => Promise<KvkExcelProgram>;
  /** "Firma listem" */
  listed: KvkCalendarFirm[];
  onClose: () => void;
  /** Takvimde olmayan, eklenecek kayıt sayısı */
  countNew: (items: ProgramItem[], cells: KvkCell[]) => number;
  onConfirm: (
    items: ProgramItem[],
    firms: { id: number; shortName: string }[],
    cells: KvkCell[],
  ) => Promise<void>;
}) {
  const [program, setProgram] = useState<KvkExcelProgram | null>(null);
  const [fileName, setFileName] = useState("");
  /** Uzmanın seçtikleri (Excel'deki ada göre); null: yalnız yazı kalsın */
  const [chosen, setChosen] = useState<Record<string, KvkCalendarFirm | null>>(
    {},
  );
  const [open, setOpen] = useState<string | null>(null);
  const [addFirms, setAddFirms] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(errorText(reason));
    }
    setBusy(false);
  };

  const names = (program?.names ?? []).filter(
    ({ text }) => !DAY_WORK_NAMES.has(lower(text)),
  );
  const firmOf = (row: NameRow) =>
    row.text in chosen ? chosen[row.text] : row.firm;
  const listedById = new Map(listed.map((firm) => [firm.id, firm]));
  const timesOf = (text: string) =>
    program?.items.filter((item) => lower(item.text) === lower(text)).length ??
    0;

  // Aynı firmaya bağlanan farklı yazımlar takvime tek adla girer:
  // listedeki adıyla, listede değilse Excel'de en çok geçen yazımla
  const labels = new Map<number, string>();
  for (const row of [...names].sort(
    (a, b) => timesOf(b.text) - timesOf(a.text),
  )) {
    const firm = firmOf(row);
    if (!firm || labels.has(firm.id)) continue;
    const own = listedById.get(firm.id);
    if (own) labels.set(firm.id, own.label);
    else if (addFirms) labels.set(firm.id, row.text.slice(0, 60));
  }
  const newFirms = [...labels]
    .filter(([id]) => !listedById.has(id))
    .map(([id, shortName]) => ({ id, shortName }));
  const written = new Map(
    names.map((row) => {
      const firm = firmOf(row);
      return [lower(row.text), (firm && labels.get(firm.id)) ?? row.text];
    }),
  );
  const items = (program?.items ?? []).map((item) => ({
    date: item.date,
    text: written.get(lower(item.text)) ?? item.text,
    original: item.text,
  }));

  const dates = items.map((item) => item.date).sort();
  const count = program ? countNew(items, program.cells) : 0;
  const pickCount = new Set(
    names.flatMap((row) => {
      const firm = firmOf(row);
      return firm && !listedById.has(firm.id) ? [firm.id] : [];
    }),
  ).size;

  // Bölümler dosyaya göre sabit: seçince satır yer değiştirmez
  const groups = [
    {
      title: "Hangi firma?",
      band: "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100",
      hint: "Benzer firmalar bulundu, doğru olanı seçin.",
      rows: names.filter((row) => !row.firm && row.options.length > 0),
    },
    {
      title: "Bulunamayanlar",
      band: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100",
      hint: "Firmayı arayıp seçebilir ya da yazı olarak bırakabilirsiniz.",
      rows: names.filter((row) => !row.firm && row.options.length === 0),
    },
    {
      title: "Eşleşenler",
      band: "bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100",
      hint: "Yanlış olan varsa Değiştir'e basın.",
      rows: names.filter((row) => row.firm),
    },
  ].filter((group) => group.rows.length > 0);

  return (
    <SidePanel label="Excel'den yükle" size="lg" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">Excel&apos;den yükle</h2>
          <p className="text-sm text-muted-foreground">
            Tarihler yan yana, firmalar altlarında olan program okunur. Takvimde
            yazılı olanlar silinmez, yalnız eksikler eklenir.
          </p>
        </div>
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-input px-4 py-4 text-sm font-medium hover:bg-muted">
          <FileSpreadsheet className="size-5" aria-hidden />
          {fileName || "Excel dosyası seçin (.xlsx)"}
          <input
            type="file"
            accept=".xlsx"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setProgram(null);
              setChosen({});
              setOpen(null);
              setFileName(file.name);
              void run(async () => setProgram(await read(file)));
            }}
          />
        </label>
        {busy && !program && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
            Okunuyor…
          </p>
        )}
        {program && (
          <>
            <div className="rounded-lg border border-teal-500/40 bg-teal-50 p-3 text-sm dark:bg-teal-950">
              <p className="font-medium">
                {program.items.length} kayıt bulundu,{" "}
                {count > 0
                  ? `${count} tanesi eklenecek.`
                  : "hepsi takvimde zaten var."}
              </p>
              <p className="text-muted-foreground">
                {shortDate(dates[0])} – {shortDate(dates[dates.length - 1])}
                {program.weekend > 0 &&
                  ` · Hafta sonuna yazılı ${program.weekend} kayıt alınmaz.`}
              </p>
            </div>
            {groups.map((group) => (
              <section key={group.title} aria-label={group.title}>
                <div className={cn("rounded-t-lg px-3 py-1.5", group.band)}>
                  <h3 className="text-sm font-semibold">
                    {group.title} ({group.rows.length})
                  </h3>
                  <p className="text-xs">{group.hint}</p>
                </div>
                <ul className="divide-y divide-border overflow-hidden rounded-b-lg border border-t-0 border-border">
                  {group.rows.map((row) => (
                    <NameMatchRow
                      key={row.text}
                      row={row}
                      firm={firmOf(row)}
                      listed={listedById.has(firmOf(row)?.id ?? 0)}
                      written={written.get(lower(row.text)) ?? row.text}
                      asked={!row.firm && row.options.length > 0}
                      open={open === row.text}
                      onToggle={() =>
                        setOpen(open === row.text ? null : row.text)
                      }
                      onPick={(firm) => {
                        setChosen((current) => ({
                          ...current,
                          [row.text]: firm,
                        }));
                        setOpen(null);
                      }}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
        {(program || error) && (
          <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-col gap-2 border-t border-border bg-background px-5 py-3">
            {error && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            )}
            {program && (
              <>
                {pickCount > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-teal-700"
                      checked={addFirms}
                      onChange={(event) => setAddFirms(event.target.checked)}
                    />
                    Seçili {pickCount} firmayı listeme de ekle
                  </label>
                )}
                <Button
                  size="lg"
                  disabled={busy || (count === 0 && newFirms.length === 0)}
                  onClick={() =>
                    void run(() => onConfirm(items, newFirms, program.cells))
                  }
                >
                  {busy && (
                    <LoaderCircle className="animate-spin" aria-hidden />
                  )}
                  Takvime aktar
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </SidePanel>
  );
}

/** Excel'deki bir ad ve bağlandığı firma */
function NameMatchRow({
  row,
  firm,
  listed,
  written,
  asked,
  open,
  onToggle,
  onPick,
}: {
  row: NameRow;
  firm: KvkCalendarFirm | null;
  listed: boolean;
  /** Takvime yazılacak ad */
  written: string;
  /** Benzer firma var, seçilmesi bekleniyor */
  asked: boolean;
  open: boolean;
  onToggle: () => void;
  onPick: (firm: KvkCalendarFirm | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<{
    query: string;
    firms: KvkCalendarFirm[];
  } | null>(null);
  const query = search.trim();
  useEffect(() => {
    if (!open || query.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchKvkCalendarFirms(query)
        .then((firms) => !cancelled && setFound({ query, firms }))
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const searching = query.length >= 2;
  const options = searching
    ? found?.query === query
      ? found.firms
      : null
    : row.options;
  return (
    <li
      className={cn(
        "border-l-4 px-3 py-2 text-sm",
        firm
          ? "border-l-emerald-500"
          : asked
            ? "border-l-amber-400"
            : "border-l-slate-300 dark:border-l-slate-600",
      )}
    >
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{row.text}</p>
          <p className="truncate text-xs text-muted-foreground">
            {firm ? firm.name : "Yalnız yazı olarak kalır"}
            {listed && " · listenizde"}
          </p>
          {written !== row.text && (
            <p className="truncate text-xs text-teal-700 dark:text-teal-300">
              Takvime “{written}” olarak yazılır
            </p>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={open}
          aria-label={`${row.text} için firma seç`}
          onClick={onToggle}
        >
          {open ? "Kapat" : firm ? "Değiştir" : "Firma seç"}
        </Button>
      </div>
      {open && (
        <div className="mt-2 flex flex-col gap-1.5">
          <Input
            aria-label="Firma ara"
            placeholder="Firma ara"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <ul className="max-h-48 overflow-y-auto">
            {options?.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  onClick={() => onPick(option)}
                  className={cn(
                    "w-full cursor-pointer rounded-md px-2 py-1.5 text-left hover:bg-muted",
                    option.id === firm?.id && "bg-teal-50 dark:bg-teal-950",
                  )}
                >
                  {option.name}
                  {option.district && (
                    <span className="text-xs text-muted-foreground">
                      {" "}
                      · {option.district}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {searching && options?.length === 0 && (
              <li className="px-2 py-1.5 text-muted-foreground">
                Firma bulunamadı.
              </li>
            )}
          </ul>
          {firm && (
            <button
              type="button"
              onClick={() => onPick(null)}
              className="cursor-pointer self-start px-2 text-xs font-medium underline underline-offset-2"
            >
              Firma seçme, yalnız yazı kalsın
            </button>
          )}
        </div>
      )}
    </li>
  );
}
