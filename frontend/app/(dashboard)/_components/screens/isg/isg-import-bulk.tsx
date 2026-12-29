"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleAlert, LoaderCircle } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  previewIsgImport,
  runIsgImport,
  undoIsgImport,
  type IsgExpert,
  type IsgImportPreview,
  type IsgImportResult,
  type IsgImportUndo,
} from "@/lib/isg";
import { cn } from "@/lib/utils";

import { ISG_SELECT_CLASS } from "./isg-shared";

/**
 * Birçok uzmanın Excel'ini tek seferde yükler. Uzman dosya adından bulunur,
 * yönetici listeye bakıp onaylar. Firma sorulmaz: kesin eşleşenler bağlanır,
 * kalanlar Excel'deki adıyla uzmanın kendi listesine girer.
 */

type Row = {
  id: number;
  file: File;
  expertId: number | null;
  selected: boolean;
  preview: IsgImportPreview | null;
  state: "wait" | "read" | "ready" | "save" | "done" | "undone";
  error: string | null;
  result: IsgImportResult | null;
};

const errorText = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Bir hata oluştu, tekrar deneyin.";

/** Dosya adında geçen ama uzmanın adı olmayan kelimeler */
const NOT_NAMES = new Set(["bey", "hanim", "uzm", "uzman"]);

/** "1-YASEMİN ÖZGÜNER ARALIK.xlsx" → ["yasemin", "ozguner", "aralik"] */
const wordsOf = (text: string) =>
  text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z]+/)
    .filter((word) => word.length > 2 && !NOT_NAMES.has(word));

/** Adı en çok tutan tek uzman; iki uzman eşit tutuyorsa seçimi kullanıcı yapar */
function guessExpert(text: string, experts: IsgExpert[]): number | null {
  const words = new Set(wordsOf(text));
  const scored = experts
    .map((expert) => ({
      id: expert.id,
      score: wordsOf(expert.name).filter((word) => words.has(word)).length,
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score === scored[1]?.score) return null;
  return scored[0].id;
}

/** Uzmanın adı tutuyor ama soyadı dosyada hiç geçmiyor: aynı adlı başka biri olabilir */
function surnameMissing(row: Row, experts: IsgExpert[]): boolean {
  const name = experts.find((expert) => expert.id === row.expertId)?.name;
  if (!name || !row.preview) return false;
  const words = new Set(wordsOf(`${row.file.name} ${row.preview.title}`));
  const surname = wordsOf(name).at(-1);
  return !!surname && !words.has(surname);
}

export function IsgImportBulk({
  files,
  month,
  experts,
  onSaved,
  onClose,
}: {
  files: File[];
  month: string;
  experts: IsgExpert[];
  /** Takvimdeki "Geri al" düğmesi için; geri alınınca null gelir */
  onSaved: (expertId: number, undo: IsgImportUndo | null) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    files.map((file, id) => ({
      id,
      file,
      expertId: guessExpert(file.name, experts),
      selected: false,
      preview: null,
      state: "wait",
      error: null,
      result: null,
    })),
  );
  const [saving, setSaving] = useState(false);

  const update = (id: number, change: Partial<Row>) =>
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...change } : row)),
    );

  /** Dosyayı okur, hiçbir şey yazmaz. Uzman bulunamadıysa Excel'in başlığına bakar */
  const read = async (id: number, file: File, expertId: number | null) => {
    update(id, { state: "read", error: null, expertId });
    try {
      let preview = await previewIsgImport({ expertId, month, file });
      let owner = expertId;
      if (!owner) {
        owner = guessExpert(preview.title, experts);
        if (owner)
          preview = await previewIsgImport({ expertId: owner, month, file });
      }
      update(id, {
        state: "ready",
        preview,
        expertId: owner,
        // Takvimi dolu olan uzman kendiliğinden seçilmez
        selected: !!owner && preview.existing === 0,
      });
    } catch (reason) {
      update(id, {
        state: "ready",
        preview: null,
        selected: false,
        error: errorText(reason),
      });
    }
  };

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      for (const row of rows) await read(row.id, row.file, row.expertId);
    })();
    // Yalnız açılışta bir kez okunur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Aynı uzman için ikinci dosya: aynı takvime iki kez yazılmasın */
  const twin = (row: Row) =>
    row.expertId !== null &&
    rows.some((other) => other.id < row.id && other.expertId === row.expertId);
  const ready = rows.filter(
    (row) =>
      row.state === "ready" &&
      row.selected &&
      row.preview &&
      row.expertId &&
      !twin(row),
  );
  const reading = rows.some(
    (row) => row.state === "wait" || row.state === "read",
  );
  const done = rows.filter((row) => row.state === "done");
  const failed = rows.filter((row) => row.preview && row.error).length;
  const visits = done.reduce((sum, row) => sum + (row.result?.visits ?? 0), 0);

  const save = async () => {
    setSaving(true);
    for (const row of ready) {
      update(row.id, { state: "save", error: null });
      try {
        const result = await runIsgImport({
          expertId: row.expertId,
          month,
          file: row.file,
          choices: [],
          list: false,
          quick: true,
        });
        onSaved(row.expertId!, result.undo);
        update(row.id, { state: "done", result });
      } catch (reason) {
        // Biri olmazsa ötekiler yine yüklenir
        update(row.id, { state: "ready", error: errorText(reason) });
      }
    }
    setSaving(false);
  };

  const undo = async (row: Row) => {
    setSaving(true);
    try {
      await undoIsgImport({
        expertId: row.expertId,
        month,
        undo: row.result!.undo,
      });
      onSaved(row.expertId!, null);
      update(row.id, { state: "undone", error: null });
    } catch (reason) {
      update(row.id, { error: errorText(reason) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SidePanel
      label="Toplu Excel yükle"
      size="lg"
      onClose={() => {
        // Yükleme sürerken kapanmasın, yarım kalmasın
        if (!saving) onClose();
      }}
    >
      <div className="flex flex-col">
        <div className="flex flex-col gap-4 p-5">
          <div className="pr-10">
            <h2 className="text-lg font-semibold">
              Toplu Excel yükle ({files.length} dosya)
            </h2>
            <p className="text-sm text-muted-foreground">
              Her dosyanın uzmanını kontrol edin. Firma sorulmaz: adı birebir
              tutanlar Kokpit firmasına bağlanır, kalanlar Excel&apos;deki
              adıyla uzmanın kendi listesine girer. Uzman sonra takvimden
              eşleştirir.
            </p>
          </div>

          <ul className="divide-y divide-border rounded-lg border border-border">
            {rows.map((row) => {
              const editable = row.state === "ready" && !saving;
              const matched =
                row.preview?.names.filter((name) => name.state === "MATCHED")
                  .length ?? 0;
              const names = row.preview?.names.length ?? 0;
              return (
                <li
                  key={row.id}
                  className={cn(
                    "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-3 py-2.5",
                    row.state === "ready" &&
                      !row.expertId &&
                      "bg-amber-50 dark:bg-amber-950/40",
                  )}
                >
                  <span className="flex h-9 w-4 items-center">
                    {row.state === "read" || row.state === "save" ? (
                      <LoaderCircle
                        className="size-4 animate-spin text-muted-foreground"
                        aria-label="Bekleyin"
                      />
                    ) : row.state === "done" ? (
                      <Check
                        className="size-4 text-emerald-600"
                        aria-label="Yüklendi"
                      />
                    ) : (
                      <input
                        type="checkbox"
                        checked={row.selected && !twin(row)}
                        disabled={
                          !editable ||
                          !row.preview ||
                          !row.expertId ||
                          twin(row)
                        }
                        onChange={(event) =>
                          update(row.id, { selected: event.target.checked })
                        }
                        aria-label={`${row.file.name} yüklensin`}
                        className="size-4"
                      />
                    )}
                  </span>
                  <div className="grid min-w-0 gap-x-3 gap-y-1 sm:grid-cols-2">
                    <div className="min-w-0">
                      <p
                        className="truncate text-sm font-medium"
                        title={row.file.name}
                      >
                        {row.file.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {row.state === "wait" && "Sırada"}
                        {row.state === "read" && "Okunuyor…"}
                        {row.state === "save" && "Takvime aktarılıyor…"}
                        {row.state === "undone" && "Geri alındı"}
                        {row.state === "ready" &&
                          row.preview &&
                          `${row.preview.visits} ziyaret · ${names} firmanın ${matched} tanesi eşleşti`}
                        {row.state === "done" &&
                          row.result &&
                          [
                            `${row.result.visits} ziyaret eklendi`,
                            row.result.createdFirms &&
                              `${row.result.createdFirms} firma Excel'deki adıyla`,
                            row.result.existing &&
                              `${row.result.existing} kayıt zaten vardı`,
                            row.result.skipped &&
                              `${row.result.skipped} ziyaret atlandı`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                      </p>
                    </div>
                    {row.state === "done" ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-sm">
                          {row.preview?.expertName}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={saving}
                          onClick={() => void undo(row)}
                        >
                          Geri al
                        </Button>
                      </div>
                    ) : (
                      <select
                        value={row.expertId ?? ""}
                        disabled={!editable}
                        onChange={(event) =>
                          void read(
                            row.id,
                            row.file,
                            Number(event.target.value),
                          )
                        }
                        aria-label={`${row.file.name} hangi uzmanın`}
                        className={cn(
                          ISG_SELECT_CLASS,
                          row.state === "ready" &&
                            !row.expertId &&
                            "border-amber-500",
                        )}
                      >
                        <option value="" disabled>
                          Uzman seçin…
                        </option>
                        {experts.map((expert) => (
                          <option key={expert.id} value={expert.id}>
                            {expert.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {row.state === "ready" && surnameMissing(row, experts) && (
                      <Note>
                        Uzmanın soyadı dosyada yazmıyor, doğru kişi mi? Excel
                        başlığı: “{row.preview?.title}”
                      </Note>
                    )}
                    {row.state === "ready" && twin(row) && (
                      <Note>
                        Bu uzman için yukarıda başka dosya var, bu yüklenmez.
                      </Note>
                    )}
                    {row.state === "ready" &&
                      !twin(row) &&
                      !!row.preview?.existing &&
                      !!row.expertId && (
                        <Note>
                          Takvimde zaten {row.preview.existing} kayıt var.
                          Eksikleri eklemek için kutuyu işaretleyin; elle
                          eşleştirilmiş firmalar ikinci kez yazılabilir.
                        </Note>
                      )}
                    {row.state === "ready" &&
                      !!row.preview?.warnings.length && (
                        <details className="text-xs text-muted-foreground sm:col-span-2">
                          <summary className="cursor-pointer">
                            Dosyayla ilgili notlar (
                            {row.preview.warnings.length})
                          </summary>
                          <ul className="mt-1 list-disc space-y-0.5 pl-5">
                            {row.preview.warnings.map((item, index) => (
                              <li key={index}>{item}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    {row.error && (
                      <p
                        role="alert"
                        className="text-sm text-destructive sm:col-span-2"
                      >
                        {row.error}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="sticky bottom-0 mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-5 py-3">
          <p role="status" className="text-sm text-muted-foreground">
            {reading
              ? "Dosyalar okunuyor…"
              : saving
                ? "Yükleniyor, sayfayı kapatmayın…"
                : done.length
                  ? `${done.length} uzmana ${visits} ziyaret eklendi.${failed ? ` ${failed} dosya yüklenemedi.` : ""}`
                  : `${ready.length} dosya seçili.`}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              {done.length ? "Kapat" : "Vazgeç"}
            </Button>
            {(ready.length > 0 || !done.length) && (
              <Button
                onClick={() => void save()}
                disabled={saving || reading || !ready.length}
              >
                {saving && (
                  <LoaderCircle className="animate-spin" aria-hidden />
                )}
                {ready.length} dosyayı takvime aktar
              </Button>
            )}
          </div>
        </div>
      </div>
    </SidePanel>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-amber-700 sm:col-span-2 dark:text-amber-400">
      <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
