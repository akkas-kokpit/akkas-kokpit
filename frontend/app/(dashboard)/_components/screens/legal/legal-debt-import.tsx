"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, TriangleAlert, Upload } from "lucide-react";

import { moneyInput, parseMoney } from "@/lib/legal";
import {
  DEBT_STAGE_LABELS,
  fetchLegalDebtOptions,
  importLegalDebts,
  parseSignedMoney,
  previewLegalDebtImport,
  type LegalDebtImportRow,
  type LegalDebtOptions,
  type LegalDebtPreview,
  type LegalDebtPreviewRow,
  type LegalDebtStage,
} from "@/lib/legal-debt";
import { cn } from "@/lib/utils";

import {
  FormError,
  buttonClass,
  inputClass,
  primaryButtonClass,
} from "@/app/(dashboard)/_components/assets/asset-ui";

import { Field, LabelOptions, iconButtonClass, readableError, tdClass, thClass } from "./legal-ui";

/** Ekranda düzeltilebilen satır: tutarlar yazıldığı gibi durur */
type DraftRow = LegalDebtPreviewRow & {
  /** null = kullanıcı dokunmadı: kayıtlı olmayanlar seçili gelir */
  picked: boolean | null;
  noticeText: string;
  balanceText: string;
};

/** Excel'den toplu yükleme: dosya okunur, satırlar gözden geçirilir, sonra kaydedilir */
export function LegalDebtImport({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (count: number) => void;
}) {
  const [options, setOptions] = useState<LegalDebtOptions | null>(null);
  const [preview, setPreview] = useState<LegalDebtPreview | null>(null);
  const [rows, setRows] = useState<DraftRow[]>([]);
  /** Excel'deki "Hizmet veren" → grup firması */
  const [companyByUnit, setCompanyByUnit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLegalDebtOptions()
      .then((loaded) => !cancelled && setOptions(loaded))
      .catch((e) => !cancelled && setError(readableError(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const loaded = await previewLegalDebtImport(file);
      setPreview(loaded);
      setCompanyByUnit(Object.fromEntries(loaded.units.map((u) => [u.unit, String(u.companyId ?? "")])));
      setRows(
        loaded.rows.map((row) => ({
          ...row,
          picked: null,
          noticeText: moneyInput(row.noticeAmount),
          balanceText: moneyInput(row.balance),
        })),
      );
    } catch (e) {
      setError(readableError(e));
    } finally {
      setBusy(false);
    }
  }

  const change = (index: number, patch: Partial<DraftRow>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const exists = (row: DraftRow) => row.existingCompanyIds.includes(Number(companyByUnit[row.unit]));
  const isPicked = (row: DraftRow) => row.picked ?? !exists(row);
  const selected = rows.filter(isPicked);

  async function submit() {
    const problems: string[] = [];
    const input: LegalDebtImportRow[] = selected.map((row) => {
      const noticeAmount = parseMoney(row.noticeText);
      const balance = parseSignedMoney(row.balanceText);
      if (!companyByUnit[row.unit]) problems.push(`"${row.unit || "(boş)"}" için firma seçin.`);
      if (!row.debtorName.trim()) problems.push(`${row.source}: müşteri adı boş.`);
      if (noticeAmount === undefined || balance === undefined) problems.push(`${row.source}: tutar okunamadı.`);
      return {
        stage: row.stage,
        companyId: Number(companyByUnit[row.unit]),
        customerId: row.customerId,
        debtorName: row.debtorName.trim(),
        date: row.date || null,
        noticeAmount: noticeAmount ?? null,
        balance: balance ?? null,
        contact: row.contact,
        customerStatus: row.customerStatus,
        note: row.note,
        noteDate: row.noteDate,
        previousNotes: row.previousNotes,
      };
    });
    if (problems.length) {
      setError([...new Set(problems)].slice(0, 5).join(" "));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onImported(await importLegalDebts(input));
    } catch (e) {
      setError(readableError(e));
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-start gap-2">
        <button type="button" className={iconButtonClass} aria-label="Listeye dön" disabled={busy} onClick={onClose}>
          <ArrowLeft className="size-4" />
        </button>
        <div>
          <h2 className="text-lg font-semibold">Excel&apos;den yükle</h2>
          <p className="text-sm text-muted-foreground">
            {preview
              ? "Satırları gözden geçirin, gerekiyorsa düzeltin. Alttaki düğmeye basana kadar hiçbir şey kaydedilmez."
              : "Sayfa adları İHTAR, İCRA, ARABULUCU ya da KAPANANLAR; sütunlar FİRMA, GÜNCEL BAKİYESİ, İHTAR ÇEKİLEN TUTAR olan .xlsx dosyası."}
          </p>
        </div>
      </div>

      {!preview ? (
        <div>
          <label className={cn(primaryButtonClass, "cursor-pointer", busy && "pointer-events-none opacity-60")}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />}
            {busy ? "Okunuyor…" : "Dosya seç"}
            <input
              type="file"
              accept=".xlsx"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                void read(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {preview.units.map(({ unit }) => (
              <Field key={unit} label={`Excel'deki "${unit || "(boş)"}"`} required>
                <select
                  className={inputClass}
                  value={companyByUnit[unit] ?? ""}
                  disabled={busy || !options}
                  onChange={(e) => setCompanyByUnit({ ...companyByUnit, [unit]: e.target.value })}
                >
                  <option value="">Hangi firmanız? Seçin</option>
                  {options?.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
          {preview.skippedSheets.length > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              Okunmayan sayfalar: {preview.skippedSheets.join(", ")}
            </p>
          )}

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[1040px] text-sm">
              <thead className="border-b border-border bg-secondary/40">
                <tr>
                  <th className={thClass}>
                    <input
                      type="checkbox"
                      aria-label="Hepsini seç"
                      checked={selected.length === rows.length}
                      disabled={busy}
                      onChange={(e) => {
                        const picked = e.target.checked;
                        setRows((current) => current.map((row) => ({ ...row, picked })));
                      }}
                    />
                  </th>
                  <th className={thClass}>Müşteri</th>
                  <th className={thClass}>Liste</th>
                  <th className={thClass}>Tarih</th>
                  <th className={thClass}>İhtar tutarı</th>
                  <th className={thClass}>Güncel bakiye</th>
                  <th className={thClass}>Kontrol</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row, index) => (
                  <tr key={row.source} className={cn(!isPicked(row) && "opacity-60")}>
                    <td className={tdClass}>
                      <input
                        type="checkbox"
                        aria-label={`${row.debtorName} seç`}
                        checked={isPicked(row)}
                        disabled={busy}
                        onChange={(e) => change(index, { picked: e.target.checked })}
                      />
                    </td>
                    <td className={cn(tdClass, "min-w-72")}>
                      <input
                        className={inputClass}
                        aria-label="Müşteri adı"
                        value={row.debtorName}
                        maxLength={300}
                        disabled={busy}
                        onChange={(e) => change(index, { debtorName: e.target.value, customerId: null })}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">
                        {row.source} · {row.unit}
                      </p>
                    </td>
                    <td className={tdClass}>
                      <select
                        className={cn(inputClass, "w-36")}
                        aria-label="Liste"
                        value={row.stage}
                        disabled={busy}
                        onChange={(e) => change(index, { stage: e.target.value as LegalDebtStage })}
                      >
                        <LabelOptions labels={DEBT_STAGE_LABELS} />
                      </select>
                    </td>
                    <td className={tdClass}>
                      <input
                        type="date"
                        className={cn(inputClass, "w-36")}
                        aria-label="Tarih"
                        value={row.date ?? ""}
                        disabled={busy}
                        onChange={(e) => change(index, { date: e.target.value || null })}
                      />
                    </td>
                    <td className={tdClass}>
                      <input
                        className={cn(inputClass, "w-32")}
                        aria-label="İhtar tutarı"
                        value={row.noticeText}
                        disabled={busy}
                        onChange={(e) => change(index, { noticeText: e.target.value })}
                      />
                    </td>
                    <td className={tdClass}>
                      <input
                        className={cn(inputClass, "w-32")}
                        aria-label="Güncel bakiye"
                        value={row.balanceText}
                        disabled={busy}
                        onChange={(e) => change(index, { balanceText: e.target.value })}
                      />
                    </td>
                    <td className={cn(tdClass, "max-w-64 text-xs")}>
                      {exists(row) && <p className="font-medium text-red-700 dark:text-red-300">Zaten kayıtlı</p>}
                      {row.customerId !== null && (
                        <p className="text-emerald-700 dark:text-emerald-300">Müşteri listesiyle eşleşti</p>
                      )}
                      {row.warnings.map((warning) => (
                        <p key={warning} className="flex items-start gap-1 text-amber-700 dark:text-amber-300">
                          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                          {warning}
                        </p>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <FormError message={error} />
      {preview && (
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
            Vazgeç
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy || selected.length === 0}
            onClick={() => void submit()}
          >
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {selected.length} kaydı yükle
          </button>
        </div>
      )}
    </section>
  );
}
