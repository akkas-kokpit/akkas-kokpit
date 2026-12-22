"use client";

import { useState, type FormEvent } from "react";

import { PayrollSidePanel as SidePanel } from "./payroll-side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SGK_BELGE_TIPLERI,
  SGK_DOCUMENT_STATUSES,
  setSgkDocumentStatus,
  type SgkDocumentStatus,
  type SgkDocumentStatusInput,
  type SgkScreen,
} from "@/lib/payroll";

import { errorText, FormField, Notice } from "./payroll-shared";

type Doc = SgkScreen["documents"][number];

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Belgenin SGK'daki durumu: dosyaya kaydedildi → SGK'ya verildi → tahakkuk etti */
export function SgkDocumentStatusPanel({ document, onClose, onSaved }: { document: Doc; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<SgkDocumentStatusInput>({
    status: document.status,
    submittedAt: document.submittedAt ?? (document.status === "SAVED" ? today() : null),
    accrualDate: document.accrualDate,
    note: document.statusNote,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<SgkDocumentStatusInput>) => setForm((f) => ({ ...f, ...patch }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await setSgkDocumentStatus(document.id, form);
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <SidePanel label="Belge durumu" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">Belge durumu</h2>
          <p className="text-sm text-muted-foreground">
            {SGK_BELGE_TIPLERI[document.documentType]} belge · belge türü {document.belgeTuru} · kanun {document.kanunNo}
            {document.workplace ? ` · ${document.workplace}` : ""} · {document.totals.people} kişi
          </p>
        </div>
        <fieldset className="flex flex-col gap-2">
          {(Object.keys(SGK_DOCUMENT_STATUSES) as SgkDocumentStatus[]).map((status) => (
            <label key={status} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="status"
                className="accent-teal-600"
                checked={form.status === status}
                onChange={() => set({ status, submittedAt: status !== "SAVED" ? (form.submittedAt ?? today()) : form.submittedAt })}
              />
              {SGK_DOCUMENT_STATUSES[status]}
            </label>
          ))}
        </fieldset>
        {form.status !== "SAVED" && (
          <FormField label="SGK'ya verildiği gün" hint="e-Bildirge'den ya da Muhtasar ve Prim Hizmet Beyannamesi ile">
            <Input type="date" value={form.submittedAt ?? ""} onChange={(e) => set({ submittedAt: e.target.value || null })} required />
          </FormField>
        )}
        {form.status === "ACCRUED" && (
          <FormField label="Tahakkuk günü">
            <Input type="date" value={form.accrualDate ?? ""} onChange={(e) => set({ accrualDate: e.target.value || null })} required />
          </FormField>
        )}
        <FormField label="Not (tahakkuk fiş no vb.)">
          <Input value={form.note ?? ""} maxLength={300} onChange={(e) => set({ note: e.target.value || null })} />
        </FormField>
        {document.statusBy && document.statusAt && (
          <p className="text-xs text-muted-foreground">
            Son değiştiren {document.statusBy} · {new Date(document.statusAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          SGK&apos;ya verilen belge silinmez; düzeltme için Ek ya da İptal belge hazırlanır.
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>Kaydet</Button>
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
        </div>
      </form>
    </SidePanel>
  );
}
