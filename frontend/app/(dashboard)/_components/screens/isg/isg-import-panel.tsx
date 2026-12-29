"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, FileUp, LoaderCircle, Search } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";
import {
  previewIsgImport,
  runIsgImport,
  searchIsgFirms,
  type IsgCheckCategory,
  type IsgImportChoice,
  type IsgImportFirmOption,
  type IsgImportName,
  type IsgImportPreview,
  type IsgImportResult,
} from "@/lib/isg";
import { cn } from "@/lib/utils";

import { ISG_SELECT_CLASS } from "./isg-shared";

/**
 * Uzmanın Excel'de hazırladığı aylık programı takvime aktarır. Önce dosyadaki
 * firma adlarının Kokpit'teki hangi firmayla eşleştiği gösterilir; "Takvime
 * aktar" denmeden hiçbir şey yazılmaz.
 */

const errorText = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Bir hata oluştu, tekrar deneyin.";

const shortDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

/** Excel'deki renklerin Kokpit'teki karşılığı (takvimdeki renklerle aynı) */
const MARKS: { category: IsgCheckCategory; label: string; dot: string }[] = [
  { category: "MUKERRER", label: "Mükerrer", dot: "bg-[#ffee4a]" },
  {
    category: "OP_FARKLI_UZMANDA",
    label: "Farklı uzmanda",
    dot: "bg-sky-400",
  },
  { category: "OP_BULUNAMAYAN", label: "Bulunamayan", dot: "bg-orange-400" },
  { category: "GIDEN_VE_ATALI", label: "Giden ve atalı", dot: "bg-violet-400" },
  {
    category: "OP_OLAN_BURADA_OLMAYAN",
    label: "Burada olmayan",
    dot: "bg-slate-400",
  },
  { category: "IPTAL", label: "İptal", dot: "bg-red-400" },
];

const GROUPS: {
  state: IsgImportName["state"];
  title: string;
  hint: string;
  open: boolean;
}[] = [
  {
    state: "CHOOSE",
    title: "Seçim gerekenler",
    hint: "Hangi firma olduğunu seçin. Emin değilseniz atlayıp sonra takvime elle ekleyebilirsiniz.",
    open: true,
  },
  {
    state: "CHECK",
    title: "Kontrol edin",
    hint: "Ad birebir aynı değil, en yakın firma seçildi. Yanlışsa değiştirin.",
    open: true,
  },
  {
    state: "NEW",
    title: "Listede bulunamayanlar",
    hint: "Yeni firma olarak açılıp uzmanın listesine eklenecek. Firma başka adla kayıtlıysa “Listede ara” ile seçin.",
    open: true,
  },
  {
    state: "MATCHED",
    title: "Eşleşenler",
    hint: "Adı birebir tutan firmalar.",
    open: false,
  },
];

export function IsgImportPanel({
  month,
  expertId,
  onClose,
  onImported,
  onFiles,
}: {
  month: string;
  /** null: kişinin kendi takvimi */
  expertId: number | null;
  onClose: () => void;
  onImported: (result: IsgImportResult) => void;
  /** Yönetici birden çok dosya seçince toplu yükleme açılır */
  onFiles?: (files: File[]) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<IsgImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, IsgImportChoice>>({});
  // Yükleme atama yapmaz; gidilen firmalar istenirse uzmanın listesine eklenir.
  // Uzman kendi programını yüklüyorsa gittiği firmalardır, kutu işaretli gelir.
  const own = expertId === null;
  const [list, setList] = useState(own);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = async (next: File) => {
    setFile(next);
    setPreview(null);
    setError(null);
    setBusy(true);
    try {
      const result = await previewIsgImport({ expertId, month, file: next });
      setPreview(result);
      setChoices(
        Object.fromEntries(
          result.names.flatMap((row) =>
            row.choice ? [[row.key, row.choice]] : [],
          ),
        ),
      );
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  /** quick: firma sormadan, eşleşmeyenler Excel'deki adıyla */
  const run = async (quick = false) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onImported(
        await runIsgImport({
          expertId,
          month,
          file,
          choices: quick ? [] : Object.values(choices),
          list,
          quick,
        }),
      );
    } catch (reason) {
      setError(errorText(reason));
      setBusy(false);
    }
  };

  // Ekrandaki sırayla: "Göster" yukarıdan aşağı gezdirsin
  const undecided = GROUPS.flatMap(
    (group) =>
      preview?.names.filter(
        (row) => row.state === group.state && !choices[row.key],
      ) ?? [],
  );
  const newCount = Object.values(choices).filter(
    (choice) => choice.action === "new",
  ).length;

  /** Seçim bekleyen ilk firmaya götürür; kapalı gruptaysa grubu açar */
  const bodyRef = useRef<HTMLDivElement>(null);
  const showUndecided = () => {
    const select = bodyRef.current?.querySelector<HTMLSelectElement>(
      "select[data-undecided]",
    );
    if (!select) return;
    const group = select.closest("details");
    if (group) group.open = true;
    select.scrollIntoView({ block: "center" });
    select.focus({ preventScroll: true });
  };

  return (
    <SidePanel label="Excel'den yükle" size="lg" onClose={onClose}>
      <div ref={bodyRef} className="flex flex-col">
        <div className="flex flex-col gap-4 p-5">
          <div className="pr-10">
            <h2 className="text-lg font-semibold">Excel&apos;den yükle</h2>
            <p className="text-sm text-muted-foreground">
              Excel&apos;de hazırlanmış aylık ziyaret programını takvime
              aktarır. Önce ne olacağı gösterilir, siz onaylamadan kayıt
              yapılmaz.
              {onFiles &&
                " Birden çok dosya seçerseniz hepsi kendi uzmanına tek seferde yüklenir."}
            </p>
          </div>

          <div className="flex min-w-0 items-center gap-3">
            <label
              className={cn(
                "flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-secondary px-3 text-sm font-medium focus-within:ring-3 focus-within:ring-ring/50",
                busy && "pointer-events-none opacity-50",
              )}
            >
              <FileUp className="size-4" aria-hidden />
              {file ? "Başka dosya seç" : "Dosya seç"}
              <input
                type="file"
                accept=".xlsx"
                multiple={!!onFiles}
                aria-label="Excel dosyası"
                disabled={busy}
                onChange={(event) => {
                  const picked = [...(event.target.files ?? [])];
                  if (picked.length > 1 && onFiles) onFiles(picked);
                  else if (picked[0]) void open(picked[0]);
                  // Aynı dosya düzeltilip yeniden seçilebilsin
                  event.target.value = "";
                }}
                className="sr-only"
              />
            </label>
            <span className="min-w-0 truncate text-sm text-muted-foreground">
              {file?.name ?? "Excel dosyası (.xlsx)"}
            </span>
            {!file && (
              <a
                href="/ornekler/ziyaret-programi-bos.xlsx"
                download
                className="ml-auto shrink-0 text-sm font-medium text-primary underline underline-offset-2"
              >
                Boş örnek indir
              </a>
            )}
          </div>

          {busy && (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
              {preview ? "Takvime aktarılıyor…" : "Dosya okunuyor…"}
            </p>
          )}
          {error && !preview && <ErrorLine text={error} />}

          {preview && (
            <>
              {preview.otherExpert && (
                <p className="flex items-start gap-2 rounded-lg border border-amber-500/50 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/60">
                  <CircleAlert
                    className="mt-0.5 size-4 shrink-0 text-amber-600"
                    aria-hidden
                  />
                  <span>
                    Dosyanın başlığında <b>{preview.expertName}</b> adı
                    geçmiyor: “{preview.title}”. Doğru uzmanı seçtiğinizden emin
                    olun.
                  </span>
                </p>
              )}

              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Uzman" value={preview.expertName} />
                <Stat label="Ziyaret" value={preview.visits} />
                <Stat label="Ofis, eğitim, izin" value={preview.dayWorks} />
                <Stat label="Kontrol satırı" value={preview.checks} />
              </dl>

              <p className="text-xs text-muted-foreground">
                Ziyaretler “Planlandı” olarak gelir, gidilenleri takvimde
                işaretlersiniz. Firmalar takvimde Excel&apos;de yazan adla
                görünür; elle verdiğiniz kısa adlar değişmez.
                {preview.existing > 0 &&
                  ` Bu ay takvimde ${preview.existing} kayıt var; onlar değişmez, yalnız eksikler eklenir.`}
              </p>

              <label className="flex items-start gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={list}
                  onChange={(event) => setList(event.target.checked)}
                  className="mt-0.5 size-4 shrink-0"
                />
                <span>
                  {own
                    ? "Firmaları listeme ekle"
                    : `Firmaları ${preview.expertName} adlı uzmanın listesine ekle`}
                  <span className="block text-xs text-muted-foreground">
                    Firmaların atalı uzmanı değişmez. Excel&apos;de “farklı
                    uzmanda” işaretli firmalar listeye eklenmez, ziyaretleri
                    takvimde görünür.
                  </span>
                </span>
              </label>

              {/* Excel'de kontrol tablosu yoksa uzman onları takvimde doldurur */}
              {preview.checks === 0 && (
                <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  Excel&apos;de iptal, bulunamayan gibi firmaların listesi yok.
                  Varsa aktardıktan sonra takvimin altındaki tablolara
                  ekleyebilirsiniz.
                </p>
              )}

              <ColorSummary names={preview.names} />

              {preview.warnings.length > 0 && (
                <details
                  // Atlanan firma varsa kapalı kalıp gözden kaçmasın
                  open={preview.warnings.some((item) =>
                    item.includes("tarih yazmıyor"),
                  )}
                  className="rounded-lg border border-border px-3 py-2 text-sm"
                >
                  <summary className="cursor-pointer font-medium">
                    Dosyayla ilgili notlar ({preview.warnings.length})
                  </summary>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                    {preview.warnings.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                </details>
              )}

              {GROUPS.map((group) => {
                const rows = preview.names.filter(
                  (row) => row.state === group.state,
                );
                if (!rows.length) return null;
                return (
                  <details
                    key={group.state}
                    open={group.open}
                    className={cn(
                      "rounded-lg border border-border",
                      group.state === "CHOOSE" && "border-amber-500/60",
                    )}
                  >
                    <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                      {group.title} ({rows.length})
                    </summary>
                    <p className="px-3 pb-2 text-xs text-muted-foreground">
                      {group.hint}
                    </p>
                    <ul className="divide-y divide-border border-t border-border">
                      {rows.map((row) => (
                        <NameLine
                          key={row.key}
                          row={row}
                          choice={choices[row.key] ?? null}
                          onChange={(choice) =>
                            setChoices((current) => ({
                              ...current,
                              [row.key]: choice,
                            }))
                          }
                        />
                      ))}
                    </ul>
                  </details>
                );
              })}
            </>
          )}
        </div>

        {preview && (
          <div className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t border-border bg-card px-5 py-3">
            {error && <ErrorLine text={error} />}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {undecided.length > 0 ? (
                <button
                  type="button"
                  onClick={showUndecided}
                  className="min-w-0 flex-1 text-left text-sm font-medium text-amber-700 underline underline-offset-2 dark:text-amber-400"
                >
                  {undecided.length === 1
                    ? `“${undecided[0].name}” için firma seçin`
                    : `${undecided.length} firma için seçim yapın, sıradaki: “${undecided[0].name}”`}
                </button>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {newCount > 0
                    ? `${newCount} ad yeni firma olarak eklenecek.`
                    : "Bütün firmalar eşleşti."}
                </p>
              )}
              <div className="flex gap-2">
                <Button variant="outline" onClick={onClose} disabled={busy}>
                  Vazgeç
                </Button>
                {preview.names.some((row) => row.state !== "MATCHED") && (
                  <Button
                    variant="outline"
                    onClick={() => void run(true)}
                    disabled={busy}
                    title="Firma sorulmaz. Eşleşmeyenler Excel'deki adıyla uzmanın listesine yazılır, uzman sonra eşleştirir."
                  >
                    Eşleştirmeden aktar
                  </Button>
                )}
                <Button
                  // Seçim eksikse aktarmaz, eksik firmaya götürür
                  onClick={() =>
                    undecided.length > 0 ? showUndecided() : void run()
                  }
                  disabled={busy}
                >
                  {busy && (
                    <LoaderCircle className="animate-spin" aria-hidden />
                  )}
                  Takvime aktar
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </SidePanel>
  );
}

/** Excel'de renkle işaretlenmiş firmalar takvimde hangi renkle görünecek */
function ColorSummary({ names }: { names: IsgImportName[] }) {
  const marks = MARKS.map((mark) => ({
    ...mark,
    count: names.filter((row) => row.marks.includes(mark.category)).length,
  })).filter((mark) => mark.count > 0);
  if (!marks.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="text-muted-foreground">Excel&apos;deki renkler:</span>
      {marks.map((mark) => (
        <span key={mark.category} className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-full", mark.dot)} aria-hidden />
          {mark.label} {mark.count}
        </span>
      ))}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="min-w-0 rounded-lg border border-border px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {text}
    </p>
  );
}

/** "ENKOSAN · Ömer Çiçek": firmanın kimde olduğu seçerken görünsün */
const optionLabel = (option: IsgImportFirmOption) =>
  `${option.displayName} · ${option.own ? "listesinde" : (option.expertName ?? "atanmamış")}`;

/** Excel'deki bir ad ve karşılığı */
function NameLine({
  row,
  choice,
  onChange,
}: {
  row: IsgImportName;
  choice: IsgImportChoice | null;
  onChange: (choice: IsgImportChoice) => void;
}) {
  const [searching, setSearching] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // Aramayla seçilen firma da seçeneklere eklenir
  const [found, setFound] = useState<IsgImportFirmOption[]>([]);
  const options = useMemo(
    () => [
      ...row.options,
      ...found.filter(
        (item) => !row.options.some((option) => option.id === item.id),
      ),
    ],
    [row.options, found],
  );

  const value = !choice
    ? ""
    : choice.action === "firm"
      ? `firm:${choice.firmId}`
      : choice.action === "same"
        ? `same:${choice.as}`
        : choice.action;
  const picked =
    choice?.action === "firm"
      ? options.find((option) => option.id === choice.firmId)
      : undefined;

  const select = (next: string) => {
    if (next === "search") {
      setSearching(true);
      return;
    }
    setSearching(false);
    if (next.startsWith("firm:"))
      onChange({ key: row.key, action: "firm", firmId: Number(next.slice(5)) });
    else if (next.startsWith("same:"))
      onChange({ key: row.key, action: "same", as: next.slice(5) });
    else if (next === "new") onChange({ key: row.key, action: "new" });
    else if (next === "skip") onChange({ key: row.key, action: "skip" });
  };

  return (
    <li
      className={cn(
        "grid gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-2",
        !choice && "bg-amber-50 dark:bg-amber-950/40",
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium break-words">
          {MARKS.filter((mark) => row.marks.includes(mark.category)).map(
            (mark) => (
              <span
                key={mark.category}
                title={mark.label}
                className={cn(
                  "mr-1.5 inline-block size-2.5 rounded-full",
                  mark.dot,
                )}
              >
                <span className="sr-only">{mark.label}: </span>
              </span>
            ),
          )}
          {row.name}
        </p>
        <p className="text-xs text-muted-foreground">
          {row.dates.map(shortDate).join(", ")}
          {row.reason && ` · ${row.reason}`}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <select
          value={value}
          onChange={(event) => select(event.target.value)}
          aria-label={`${row.name} hangi firma`}
          data-undecided={choice ? undefined : ""}
          className={cn(ISG_SELECT_CLASS, !choice && "border-amber-500")}
        >
          {!choice && (
            <option value="" disabled>
              Seçin…
            </option>
          )}
          {options.map((option) => (
            <option key={option.id} value={`firm:${option.id}`}>
              {optionLabel(option)}
            </option>
          ))}
          {row.sameAs.map((other) => (
            <option key={other.key} value={`same:${other.key}`}>
              “{other.name}” ile aynı firma
            </option>
          ))}
          {row.canCreate && <option value="new">Yeni firma olarak ekle</option>}
          <option value="search">Listede ara…</option>
          <option value="skip">Atla, takvime ekleme</option>
        </select>
        {picked && picked.name !== picked.displayName && (
          <p className="truncate text-xs text-muted-foreground">
            {picked.name}
          </p>
        )}
        {choice?.action === "new" &&
          !searching &&
          (renaming || choice.name ? (
            <Input
              autoFocus={renaming}
              value={choice.name ?? row.name}
              onChange={(event) =>
                onChange({
                  key: row.key,
                  action: "new",
                  name: event.target.value,
                })
              }
              maxLength={200}
              aria-label={`${row.name} için yeni firmanın adı`}
              className="h-8 text-sm"
            />
          ) : (
            <button
              type="button"
              onClick={() => setRenaming(true)}
              className="self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Adı düzelt
            </button>
          ))}
        {searching && (
          <FirmSearch
            onPick={(option) => {
              setFound((current) => [...current, option]);
              setSearching(false);
              onChange({ key: row.key, action: "firm", firmId: option.id });
            }}
          />
        )}
      </div>
    </li>
  );
}

function FirmSearch({
  onPick,
}: {
  onPick: (option: IsgImportFirmOption) => void;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{
    query: string;
    firms: IsgImportFirmOption[];
    error: string | null;
  } | null>(null);
  const text = query.trim();

  useEffect(() => {
    if (text.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchIsgFirms(text)
        .then((firms) => {
          if (cancelled) return;
          setResult({
            query: text,
            firms: firms.map((firm) => ({
              id: firm.id,
              displayName: firm.displayName,
              name: firm.name,
              expertName: firm.expertName,
              own: false,
            })),
            error: null,
          });
        })
        .catch(
          (reason) =>
            !cancelled &&
            setResult({ query: text, firms: [], error: errorText(reason) }),
        );
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text]);

  const current = text.length >= 2 && result?.query === text ? result : null;

  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        <Search
          className="absolute top-2 left-2 size-4 text-muted-foreground"
          aria-hidden
        />
        <Input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Firma adının bir kısmını yazın"
          aria-label="Listede firma ara"
          className="h-8 pl-8 text-sm"
        />
      </div>
      {current?.error && <ErrorLine text={current.error} />}
      {current && !current.error && current.firms.length === 0 && (
        <p className="text-xs text-muted-foreground">Bu adla firma yok.</p>
      )}
      {current && current.firms.length > 0 && (
        <ul className="max-h-44 overflow-y-auto rounded-lg border border-border">
          {current.firms.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                onClick={() => onPick(option)}
                className="w-full px-2.5 py-1.5 text-left text-sm hover:bg-muted"
              >
                <span className="block truncate">{option.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {option.expertName ?? "Atanmamış"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
