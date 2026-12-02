"use client";

import { useRef, useState } from "react";
import { CircleCheck, FileSpreadsheet, RotateCcw, TriangleAlert, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  applyMovementImport,
  formatDate,
  formatMoney,
  monthLong,
  previewMovementImport,
  type MovementPreview,
} from "@/lib/receivables";

import { ConfirmDialog } from "../../confirm-dialog";
import { ErrorNote } from "../offers/offer-ui";

/**
 * Tahsilat hareketleri yükleme (DİA cari hareket / tahsilat listesi).
 * Firma panelindeki ödeme takvimini kesin bilgiyle doldurur. Dosyadaki ilk ve
 * son tarih arasındaki eski hareketlerin yerine geçer; aynı ay iki kez sayılmaz.
 */

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

export function MovementUpload({ groupCompanies, onDone }: { groupCompanies: string[]; onDone: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [unit, setUnit] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<MovementPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [confirming, setConfirming] = useState(false);

  function reset() {
    setFile(null);
    setPreview(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function check(selected: File, forUnit: string = unit) {
    setFile(selected);
    setPreview(null);
    setError(null);
    setBusy("preview");
    try {
      setPreview(await previewMovementImport(selected, forUnit || null));
    } catch (err) {
      setError(errorText(err, "Dosya kontrol edilemedi."));
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    if (!file) return;
    setBusy("apply");
    setError(null);
    try {
      await applyMovementImport(file, unit || null);
      onDone();
    } catch (err) {
      setError(errorText(err, "Yükleme yapılamadı."));
      setBusy(null);
      setConfirming(false);
    }
  }

  const maxMonth = Math.max(1, ...(preview?.months.map((m) => m.paid) ?? [0]));

  return (
    <>
      {error && <ErrorNote>{error}</ErrorNote>}

      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <FileSpreadsheet className="size-5" aria-hidden />
            </span>
            <div className="flex flex-col">
              <span className="text-sm font-semibold">{file ? file.name : "Tahsilat Excel'i seçin (.xlsx)"}</span>
              <span className="text-xs text-muted-foreground">
                {busy === "preview"
                  ? "Kontrol ediliyor…"
                  : preview
                    ? `${preview.sheetName} sayfası · başlık ${preview.headerRow}. satırda · ${preview.rows} hareket`
                    : "En fazla 20 MB"}
              </span>
            </div>
          </div>
          <div className="flex gap-2">
            {file && (
              <Button variant="outline" className="h-10 px-4" onClick={reset} disabled={!!busy}>
                <RotateCcw aria-hidden />
                Vazgeç
              </Button>
            )}
            <Button
              variant={file ? "outline" : "default"}
              className="h-10 px-4 font-semibold"
              onClick={() => inputRef.current?.click()}
              disabled={!!busy}
            >
              <Upload aria-hidden />
              {file ? "Başka dosya" : "Dosya seç"}
            </Button>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(event) => {
              const selected = event.target.files?.[0];
              if (selected) void check(selected);
            }}
          />
        </div>
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Bu dosya hangi grup şirketine ait?</span>
          <select
            value={unit}
            disabled={!!busy}
            onChange={(e) => {
              setUnit(e.target.value);
              if (file) void check(file, e.target.value);
            }}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
          >
            <option value="">Dosyada grup şirketi sütunu var / bütün liste</option>
            {groupCompanies.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
        {!preview && (
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            <p>
              <b className="text-foreground">Zorunlu sütunlar:</b> Ünvan, Tarih ve Alacak (ya da Tahsilat / Tutar).
            </p>
            <p>
              <b className="text-foreground">Olursa iyi olur:</b> Borç (fatura), Fiş Türü, Grup Şirketleri, Cari Kodu,
              Vergi No. Tek &quot;Tutar&quot; sütunu varsa fiş türü &quot;fatura&quot; olan satırlar fatura, diğerleri
              tahsilat sayılır. Aynı tarih aralığını yeniden yüklerseniz eskisinin yerine geçer.
            </p>
          </div>
        )}
      </section>

      {preview && (
        <>
          {preview.warnings.length > 0 && (
            <section className="flex flex-col gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950 sm:p-6">
              <h2 className="flex items-center gap-2 font-semibold">
                <TriangleAlert className="size-4" aria-hidden />
                Kontrol edin
              </h2>
              <ul className="ml-6 list-disc space-y-1">
                {preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Tarih aralığı" value={`${formatDate(preview.fromDate)} – ${formatDate(preview.toDate)}`} />
            <Stat label="Toplam tahsilat" value={formatMoney(preview.totalPaid)} hint={`${preview.rows} hareket`} />
            <Stat
              label="Kesilen fatura"
              value={preview.totalInvoiced ? formatMoney(preview.totalInvoiced) : "Yok"}
            />
            <Stat
              label="Eşleşen firma"
              value={`${preview.linkedFirms} / ${preview.firms}`}
              hint={
                preview.linkedFirms < preview.firms
                  ? `${preview.firms - preview.linkedFirms} firma bakiye listesinde ve Kokpit'te yok`
                  : "Hepsi bakiye listesindeki firmalarla eşleşti"
              }
            />
            <Stat
              label="Yerine geçecek eski hareket"
              value={String(preview.replaced)}
              hint={preview.replaced ? "Aynı tarih aralığı daha önce yüklenmiş" : "İlk kez yükleniyor"}
            />
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
              <h2 className="text-base font-semibold">Aylara göre tahsilat</h2>
              <ul className="flex flex-col gap-1.5 text-sm">
                {preview.months.map((m) => (
                  <li key={m.month} className="grid grid-cols-[7rem_1fr_7rem] items-center gap-2">
                    <span className="text-muted-foreground">{monthLong(m.month)}</span>
                    <span className="h-2 rounded-full bg-muted">
                      <span
                        className="block h-2 rounded-full bg-emerald-500"
                        style={{ width: `${Math.round((m.paid / maxMonth) * 100)}%` }}
                      />
                    </span>
                    <span className="text-right font-medium tabular-nums">{formatMoney(m.paid)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Okunan sütunlar: {preview.columns.map((c) => `${c.label} ← ${c.header}`).join(" · ")}
              </p>
            </div>
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
              <h2 className="text-base font-semibold">En çok ödeyen 20 firma</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-1.5 font-medium">Ünvan</th>
                    <th className="py-1.5 text-right font-medium">Tahsilat</th>
                    <th className="py-1.5 text-right font-medium">Fatura</th>
                  </tr>
                </thead>
                <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:py-1.5">
                  {preview.top.map((f) => (
                    <tr key={f.title}>
                      <td>
                        <div className="font-medium">{f.title}</div>
                        {!f.linked && (
                          <div className="text-xs text-amber-700">Bakiye listesinde ve Kokpit&apos;te yok</div>
                        )}
                      </td>
                      <td className="text-right tabular-nums">{formatMoney(f.paid)}</td>
                      <td className="text-right text-muted-foreground tabular-nums">
                        {f.invoiced ? formatMoney(f.invoiced) : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 shadow-sm sm:px-6">
            <p className="text-sm text-muted-foreground">
              {preview.rows} hareket kaydedilecek ({formatDate(preview.fromDate)} – {formatDate(preview.toDate)}),
              toplam tahsilat {formatMoney(preview.totalPaid)}.
            </p>
            <Button className="h-10 px-5 font-semibold" disabled={!!busy} onClick={() => setConfirming(true)}>
              <CircleCheck aria-hidden />
              Yükle
            </Button>
          </section>
        </>
      )}

      <ConfirmDialog
        open={confirming}
        tone="default"
        title="Tahsilat hareketleri yüklensin mi?"
        confirmLabel="Yükle"
        busyLabel="Yükleniyor…"
        isBusy={busy === "apply"}
        onConfirm={() => void apply()}
        onCancel={() => setConfirming(false)}
      >
        {preview && (
          <>
            {preview.firms} firmanın {preview.rows} hareketi yüklenecek.
            {preview.replaced > 0 && ` Bu tarih aralığındaki ${preview.replaced} eski hareketin yerine geçer.`} Firma
            panellerindeki ödeme takvimi bu tarihler için kesin bilgiyle dolar.
          </>
        )}
      </ConfirmDialog>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl border border-border bg-card px-4 py-3">
      <span className="text-lg font-semibold tabular-nums">{value}</span>
      <span className="text-xs font-medium">{label}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}
