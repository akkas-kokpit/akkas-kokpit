"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { PayrollSidePanel as SidePanel } from "./payroll-side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createSgkWorkplace,
  deleteSgkWorkplace,
  fetchSgkWorkplaces,
  updateSgkWorkplace,
  workplaceLabel,
  type SgkWorkplace,
  type SgkWorkplaceInput,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { errorText, FormField, Notice, selectClass } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

const EMPTY: SgkWorkplaceInput = {
  companyId: null,
  name: "MERKEZ",
  sicilNo: "",
  kontrolNo: "",
  araciNo: "000",
  unvan: "",
  adres: "",
  vergiNo: null,
  isActive: true,
};

/** Yalnız rakam, en fazla n hane */
const onlyDigits = (value: string, max: number) => value.replace(/\D/g, "").slice(0, max);

/**
 * SGK işyeri tanımları (DİA'da şube kartındaki SGK bilgileri). E-Bildirge belgesi
 * işyeri sicil numarasına göre verilir: 21 hane sicil + 2 hane kontrol + 3 hane aracı.
 */
export function SgkWorkplacesPanel({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [confirmDialog, ask] = useConfirm();
  const [rows, setRows] = useState<SgkWorkplace[] | null>(null);
  const [companies, setCompanies] = useState<{ id: number; name: string }[]>([]);
  const [editing, setEditing] = useState<SgkWorkplace | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await fetchSgkWorkplaces();
      setRows(result.workplaces);
      setCompanies(result.companies);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function remove(row: SgkWorkplace) {
    if (!(await ask({ title: `"${workplaceLabel(row)}" işyeri silinsin mi?`, confirmLabel: "Sil", tone: "danger" }))) return;
    try {
      await deleteSgkWorkplace(row.id);
      await load();
      onChanged();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <SidePanel label="SGK işyerleri" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">SGK işyerleri</h2>
          <p className="text-sm text-muted-foreground">
            Aylık prim ve hizmet belgesi işyeri sicil numarasına göre verilir. Kişi, Kişiler panelinde seçilen işyerine; seçilmemişse firmasının
            tek işyerine (firması boşsa GENEL&apos;deki tek işyerine) düşer.
          </p>
        </div>
        {error && <Notice tone="error">{error}</Notice>}

        {editing ? (
          <WorkplaceForm
            row={editing === "new" ? null : editing}
            companies={companies}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await load();
              onChanged();
            }}
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="px-3 py-1.5 font-medium">Firma · Şube</th>
                    <th className="px-3 py-1.5 font-medium">İşyeri sicil no</th>
                    <th className="px-3 py-1.5 text-right font-medium">Seçili kişi</th>
                    <th className="px-3 py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {rows === null ? (
                    <tr><td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">Yükleniyor…</td></tr>
                  ) : rows.length === 0 ? (
                    <tr><td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">Henüz SGK işyeri yok.</td></tr>
                  ) : (
                    rows.map((row) => (
                      <tr key={row.id} className={cn("border-b border-border/50", !row.isActive && "text-muted-foreground")}>
                        <td className="px-3 py-1.5">
                          {workplaceLabel(row)}
                          {!row.isActive && <span className="ml-1 text-xs">(pasif)</span>}
                          <div className="text-xs text-muted-foreground">{row.unvan}</div>
                        </td>
                        <td className="px-3 py-1.5 font-mono text-xs tabular-nums">{row.fullSicil}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{row.cardCount}</td>
                        <td className="px-3 py-1.5 text-right whitespace-nowrap">
                          <Button size="sm" variant="ghost" onClick={() => setEditing(row)} aria-label="Değiştir">
                            <Pencil aria-hidden />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => void remove(row)} aria-label="Sil" disabled={row.documentCount > 0} title={row.documentCount > 0 ? "Bu işyeriyle belge kaydedilmiş; pasif yapın." : undefined}>
                            <Trash2 aria-hidden />
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex justify-between gap-2">
              <Button onClick={() => setEditing("new")}>
                <Plus aria-hidden />
                İşyeri Ekle
              </Button>
              <Button variant="secondary" onClick={onClose}>Kapat</Button>
            </div>
          </>
        )}
      </div>
      {confirmDialog}
    </SidePanel>
  );
}

function WorkplaceForm({
  row,
  companies,
  onCancel,
  onSaved,
}: {
  row: SgkWorkplace | null;
  companies: { id: number; name: string }[];
  onCancel: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState<SgkWorkplaceInput>(() =>
    row
      ? {
          companyId: row.companyId,
          name: row.name,
          sicilNo: row.sicilNo,
          kontrolNo: row.kontrolNo,
          araciNo: row.araciNo,
          unvan: row.unvan,
          adres: row.adres,
          vergiNo: row.vergiNo,
          isActive: row.isActive,
        }
      : EMPTY,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<SgkWorkplaceInput>) => setForm((f) => ({ ...f, ...patch }));
  const full = form.sicilNo.length + form.kontrolNo.length + form.araciNo.length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (row) await updateSgkWorkplace(row.id, form);
      else await createSgkWorkplace(form);
      await onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Firma">
          <select className={selectClass} value={form.companyId ?? ""} onChange={(e) => set({ companyId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">GENEL (firmasız)</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </FormField>
        <FormField label="Şube adı">
          <Input value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} required />
        </FormField>
        <div className="sm:col-span-2">
          <FormField label="İşyeri sicil no (21 hane)" hint={`26 hanenin ilk 21'i. Kontrol ve aracı no ile birlikte ${full}/26 hane.`}>
            <Input
              inputMode="numeric"
              className="font-mono tabular-nums"
              value={form.sicilNo}
              onChange={(e) => set({ sicilNo: onlyDigits(e.target.value, 21) })}
              required
              pattern="\d{21}"
              title="21 haneli rakam"
            />
          </FormField>
        </div>
        <FormField label="Kontrol no (2 hane)">
          <Input inputMode="numeric" className="font-mono" value={form.kontrolNo} onChange={(e) => set({ kontrolNo: onlyDigits(e.target.value, 2) })} required pattern="\d{2}" title="2 haneli rakam" />
        </FormField>
        <FormField label="Aracı no (3 hane)" hint="Alt işveren (taşeron) yoksa 000">
          <Input inputMode="numeric" className="font-mono" value={form.araciNo} onChange={(e) => set({ araciNo: onlyDigits(e.target.value, 3) })} required pattern="\d{3}" title="3 haneli rakam" />
        </FormField>
        <div className="sm:col-span-2">
          <FormField label="İşyeri ünvanı">
            <Input value={form.unvan} maxLength={100} onChange={(e) => set({ unvan: e.target.value })} required />
          </FormField>
        </div>
        <div className="sm:col-span-2">
          <FormField label="İşyeri adresi" hint={`SGK belgesinde en fazla 50 karakter (${form.adres.length}/50)`}>
            <Input value={form.adres} maxLength={50} onChange={(e) => set({ adres: e.target.value })} required />
          </FormField>
        </div>
        <FormField label="Vergi no (isteğe bağlı)">
          <Input inputMode="numeric" value={form.vergiNo ?? ""} onChange={(e) => set({ vergiNo: onlyDigits(e.target.value, 11) || null })} />
        </FormField>
        <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
          <input type="checkbox" className="size-4 accent-teal-600" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
          Aktif
        </label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Vazgeç</Button>
        <Button type="submit" disabled={busy}>{row ? "Kaydet" : "Ekle"}</Button>
      </div>
    </form>
  );
}
