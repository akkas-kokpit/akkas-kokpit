"use client";

import { useState } from "react";
import { ArrowLeft, Loader2, TriangleAlert, Upload } from "lucide-react";

import {
  CASE_TYPE_LABELS,
  caseTitle,
  importLegalCases,
  lawyerCovers,
  moneyLabel,
  ownerChoiceKey,
  ownerInput,
  previewLegalCaseImport,
  type LegalCaseImportRow,
  type LegalCasePreview,
  type LegalCasePreviewRow,
  type LegalCompany,
  type LegalLawyer,
  type LegalOwner,
} from "@/lib/legal";
import { cn } from "@/lib/utils";

import {
  FormError,
  buttonClass,
  inputClass,
  primaryButtonClass,
} from "@/app/(dashboard)/_components/assets/asset-ui";

import { LegalOwnerField } from "./legal-owner-field";
import {
  CaseStatusBadge,
  Field,
  FollowStateBadge,
  PASSIVE_ROW_CLASS,
  dateLabel,
  iconButtonClass,
  readableError,
  tdClass,
  thClass,
} from "./legal-ui";

const NO_LAWYER = "none";

type DraftRow = LegalCasePreviewRow & { picked: boolean };
/** Excel sekmesi için seçilen firma / müşteri ve avukat */
type SheetChoice = { owner: LegalOwner; lawyer: string };
const NO_CHOICE: SheetChoice = { owner: { name: "" }, lawyer: "" };

/** Avukatların dosya listesini toplu yükler: okunur, gözden geçirilir, sonra kaydedilir */
export function LegalCaseImport({
  companies,
  lawyers,
  typed,
  onClose,
  onImported,
}: {
  companies: LegalCompany[];
  lawyers: LegalLawyer[];
  /** Daha önce elle yazılmış firma adları (typedNames) */
  typed: string[];
  onClose: () => void;
  onImported: (result: { count: number; skipped: number }) => void;
}) {
  const [preview, setPreview] = useState<LegalCasePreview | null>(null);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [choices, setChoices] = useState<Record<string, SheetChoice>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const loaded = await previewLegalCaseImport(file);
      setPreview(loaded);
      setRows(loaded.rows.map((row) => ({ ...row, picked: !row.exists })));
      setChoices(
        Object.fromEntries(
          loaded.sheets.map(({ name, companyId, isClient }) => [
            name,
            {
              owner: { name: companies.find((c) => c.id === companyId)?.name ?? (isClient ? name : ""), companyId },
              lawyer: "",
            },
          ]),
        ),
      );
    } catch (e) {
      setError(readableError(e));
    } finally {
      setBusy(false);
    }
  }

  const change = (source: string, patch: Partial<DraftRow>) =>
    setRows((current) => current.map((row) => (row.source === source ? { ...row, ...patch } : row)));
  const selected = rows.filter((row) => row.picked);

  function lawyersOf(owner: LegalOwner): LegalLawyer[] {
    return lawyers.filter(
      (lawyer) => lawyer.selectable && (!owner.name.trim() || lawyerCovers(lawyer, ownerChoiceKey(owner))),
    );
  }

  async function submit() {
    const missing = [...new Set(selected.map((row) => row.sheet))].filter(
      (sheet) => !choices[sheet]?.owner.name.trim() || !choices[sheet]?.lawyer,
    );
    if (missing.length) {
      setError(`Şu sekmeler için firma ve avukat seçin: ${missing.join(", ")}`);
      return;
    }
    const input = selected.map((row): LegalCaseImportRow => {
      const { owner, lawyer } = choices[row.sheet]!;
      return {
        ...ownerInput(owner),
        lawyerId: lawyer === NO_LAWYER ? null : Number(lawyer),
        type: row.type,
        status: row.status,
        court: row.court,
        fileNo: row.fileNo,
        openedAt: row.openedAt,
        counterparty: row.counterparty,
        partyRole: row.partyRole,
        subject: row.subject,
        amount: row.amount,
        paidAmount: row.paidAmount,
        paidAt: row.paidAt,
        followState: row.followState,
        isPassive: row.isPassive,
        description: row.description,
        notes: row.notes,
      };
    });
    setBusy(true);
    setError(null);
    try {
      onImported(await importLegalCases(input));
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
          <h2 className="text-lg font-semibold">Hukuki dosyaları Excel&apos;den yükle</h2>
          <p className="text-sm text-muted-foreground">
            {preview
              ? "Her sekmenin kime ait olduğunu ve avukatını seçin. Alttaki düğmeye basana kadar hiçbir şey kaydedilmez."
              : "Avukatların listesi: her sekme bir firma ya da müşteri, sütunlarda en az Birim ve Dosya No olan .xlsx dosyası. Gri satırlar pasif gelir."}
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
          <div className="flex flex-col gap-3">
            {preview.sheets.map(({ name }) => {
              const choice = choices[name] ?? NO_CHOICE;
              const inSheet = rows.filter((row) => row.sheet === name);
              return (
                <div key={name} className="grid items-start gap-3 rounded-lg border border-border p-3 sm:grid-cols-3">
                  <div>
                    <p className="font-medium">{name}</p>
                    <p className="text-xs text-muted-foreground">
                      {inSheet.length} dosya, {inSheet.filter((row) => row.isPassive).length} pasif
                    </p>
                  </div>
                  <LegalOwnerField
                    label="Kimin dosyaları?"
                    value={choice.owner}
                    groups={[{ label: "Firmalarımız", items: companies.map((c) => ({ name: c.name, companyId: c.id })) }]}
                    typed={typed}
                    disabled={busy}
                    onChange={(owner) => {
                      // Avukat yeni firmaya bakmıyor olabilir: yeniden seçilir
                      const covers = lawyersOf(owner).some((lawyer) => String(lawyer.id) === choice.lawyer);
                      setChoices({
                        ...choices,
                        [name]: { owner, lawyer: covers || choice.lawyer === NO_LAWYER ? choice.lawyer : "" },
                      });
                    }}
                  />
                  <Field label="Avukat" required>
                    <select
                      className={inputClass}
                      aria-label={`${name} sekmesinin avukatı`}
                      value={choice.lawyer}
                      disabled={busy}
                      onChange={(e) => setChoices({ ...choices, [name]: { ...choice, lawyer: e.target.value } })}
                    >
                      <option value="">Seçin</option>
                      {lawyersOf(choice.owner).map((lawyer) => (
                        <option key={lawyer.id} value={lawyer.id}>
                          {lawyer.name}
                        </option>
                      ))}
                      <option value={NO_LAWYER}>Şimdilik belirlenmedi</option>
                    </select>
                  </Field>
                </div>
              );
            })}
          </div>
          {preview.skippedSheets.length > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              Okunmayan sekmeler: {preview.skippedSheets.join(", ")}
            </p>
          )}

          <div className="max-h-[70vh] overflow-auto rounded-lg border border-border">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="sticky top-0 z-10 border-b border-border bg-secondary">
                <tr>
                  <th className={thClass}>
                    <input
                      type="checkbox"
                      aria-label="Hepsini seç"
                      checked={selected.length === rows.length}
                      disabled={busy}
                      onChange={(e) => {
                        const picked = e.target.checked;
                        setRows((current) => current.map((row) => ({ ...row, picked: picked && !row.exists })));
                      }}
                    />
                  </th>
                  <th className={thClass}>Karşı taraf</th>
                  <th className={thClass}>Birim / dosya no</th>
                  <th className={thClass}>Durum</th>
                  <th className={thClass}>Açılış tarihi</th>
                  <th className={thClass}>Dosya borcu</th>
                  <th className={thClass}>Pasif</th>
                  <th className={thClass}>Notlar ve kontrol</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => {
                  const title = caseTitle({ ...row, id: 0 });
                  return (
                    <tr key={row.source} className={cn(row.isPassive && PASSIVE_ROW_CLASS, !row.picked && "opacity-50")}>
                      <td className={tdClass}>
                        <input
                          type="checkbox"
                          aria-label={`${title} seç`}
                          checked={row.picked}
                          disabled={busy || row.exists}
                          onChange={(e) => change(row.source, { picked: e.target.checked })}
                        />
                      </td>
                      <td className={cn(tdClass, "max-w-72")}>
                        <p>{title}</p>
                        <p className="text-xs text-muted-foreground">{row.source}</p>
                      </td>
                      <td className={cn(tdClass, "max-w-56")}>
                        <p>{row.court ?? "—"}</p>
                        <p className="text-xs text-muted-foreground">
                          {[CASE_TYPE_LABELS[row.type], row.fileNo].filter(Boolean).join(" · ")}
                        </p>
                      </td>
                      <td className={tdClass}>
                        <div className="flex flex-col items-start gap-1">
                          <CaseStatusBadge status={row.status} />
                          {row.followState && <FollowStateBadge state={row.followState} />}
                        </div>
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>{dateLabel(row.openedAt)}</td>
                      <td className={cn(tdClass, "whitespace-nowrap tabular-nums")}>
                        <p>{moneyLabel(row.amount)}</p>
                        {row.paidAmount !== null && (
                          <p className="text-xs text-muted-foreground">Yatan: {moneyLabel(row.paidAmount)}</p>
                        )}
                      </td>
                      <td className={tdClass}>
                        <input
                          type="checkbox"
                          aria-label={`${title} pasif`}
                          checked={row.isPassive}
                          disabled={busy || row.exists}
                          onChange={(e) => change(row.source, { isPassive: e.target.checked })}
                        />
                      </td>
                      <td className={cn(tdClass, "max-w-80 text-xs")}>
                        {row.exists && <p className="font-medium text-red-700 dark:text-red-300">Zaten kayıtlı</p>}
                        {row.notes.map((note) => (
                          <p key={note} className="line-clamp-2" title={note}>
                            {note}
                          </p>
                        ))}
                        {row.warnings.map((warning) => (
                          <p key={warning} className="flex items-start gap-1 text-amber-700 dark:text-amber-300">
                            <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                            {warning}
                          </p>
                        ))}
                      </td>
                    </tr>
                  );
                })}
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
            {selected.length} dosyayı yükle
          </button>
        </div>
      )}
    </section>
  );
}
