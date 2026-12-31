"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createAdjustmentType,
  deleteAdjustmentType,
  fetchAdjustmentTypes,
  FIS_CATEGORY_LABELS,
  updateAdjustmentType,
  type AdjustmentType,
  type AdjustmentTypeInput,
  type FisCategory,
} from "@/lib/payroll";

import { errorText, FormField, Notice, selectClass } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

const EMPTY: AdjustmentTypeInput = { category: "EARNING", code: "", name: "", isNet: false, isActive: true };

/** Kazanç / kesinti / yardım türleri (fişteki "İşlem Kodu") */
export function FisTypesPanel({ onClose, onChanged }: { onClose: () => void; onChanged?: (types: AdjustmentType[]) => void }) {
  const [confirmDialog, ask] = useConfirm();
  const [types, setTypes] = useState<AdjustmentType[] | null>(null);
  const [editing, setEditing] = useState<{ id: number | null; form: AdjustmentTypeInput } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchAdjustmentTypes().then(setTypes).catch((err) => setError(errorText(err)));
  }, []);

  async function apply(action: () => Promise<AdjustmentType[]>) {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      setTypes(next);
      onChanged?.(next);
      setEditing(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const body = { ...editing.form, code: editing.form.code.trim(), name: editing.form.name.trim() };
    void apply(() => (editing.id ? updateAdjustmentType(editing.id, body) : createAdjustmentType(body)));
  }

  const set = (patch: Partial<AdjustmentTypeInput>) => setEditing((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e));

  return (
    <SidePanel label="Kazanç / kesinti / yardım türleri" onClose={onClose} size="lg">
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">Kazanç / Kesinti / Yardım Türleri</h2>
          <p className="text-sm text-muted-foreground">Fişteki işlem kodu. Net/Brüt, yeni fişte varsayılan olarak gelir.</p>
        </div>
        {error && <Notice tone="error">{error}</Notice>}

        {editing ? (
          <form onSubmit={submit} className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2">
            <FormField label="Tür">
              <select className={selectClass} value={editing.form.category} onChange={(e) => set({ category: e.target.value as FisCategory })}>
                {(Object.keys(FIS_CATEGORY_LABELS) as FisCategory[]).map((key) => (
                  <option key={key} value={key}>{FIS_CATEGORY_LABELS[key]}</option>
                ))}
              </select>
            </FormField>
            <FormField label="İşlem kodu">
              <Input value={editing.form.code} maxLength={20} onChange={(e) => set({ code: e.target.value })} required />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="İşlem açıklaması">
                <Input value={editing.form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} required />
              </FormField>
            </div>
            <FormField label="Net/Brüt (varsayılan)">
              <select className={selectClass} value={editing.form.isNet ? "net" : "brut"} onChange={(e) => set({ isNet: e.target.value === "net" })}>
                <option value="brut">Brüt</option>
                <option value="net">Net</option>
              </select>
            </FormField>
            <FormField label="Durum">
              <select className={selectClass} value={editing.form.isActive ? "1" : "0"} onChange={(e) => set({ isActive: e.target.value === "1" })}>
                <option value="1">Aktif</option>
                <option value="0">Pasif</option>
              </select>
            </FormField>
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" disabled={busy}>Kaydet</Button>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>Vazgeç</Button>
            </div>
          </form>
        ) : (
          <div>
            <Button onClick={() => setEditing({ id: null, form: EMPTY })}>
              <Plus aria-hidden />
              Yeni tür
            </Button>
          </div>
        )}

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-1.5 font-medium">Tür</th>
              <th className="py-1.5 font-medium">Kod</th>
              <th className="py-1.5 font-medium">Açıklama</th>
              <th className="py-1.5 font-medium">Net/Brüt</th>
              <th className="py-1.5 text-right font-medium">Fiş</th>
              <th className="w-20" />
            </tr>
          </thead>
          <tbody>
            {types === null ? (
              <tr><td colSpan={6} className="py-4 text-muted-foreground">Yükleniyor…</td></tr>
            ) : (
              types.map((type) => (
                <tr key={type.id} className={type.isActive ? "border-b border-border/50" : "border-b border-border/50 text-muted-foreground line-through"}>
                  <td className="py-1.5">{FIS_CATEGORY_LABELS[type.category]}</td>
                  <td className="py-1.5 tabular-nums">{type.code}</td>
                  <td className="py-1.5">{type.name}</td>
                  <td className="py-1.5">{type.isNet ? "Net" : "Brüt"}</td>
                  <td className="py-1.5 text-right tabular-nums">{type.usage}</td>
                  <td className="py-1 text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`${type.name} düzenle`}
                      onClick={() => setEditing({ id: type.id, form: { category: type.category, code: type.code, name: type.name, isNet: type.isNet, isActive: type.isActive } })}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`${type.name} sil`}
                      disabled={busy || type.usage > 0}
                      title={type.usage > 0 ? "Fişlerde kullanılıyor; pasif yapabilirsiniz." : undefined}
                      onClick={async () => {
                        if (await ask({ title: `${type.code} ${type.name} silinsin mi?`, confirmLabel: "Sil", tone: "danger" })) {
                          void apply(() => deleteAdjustmentType(type.id));
                        }
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {confirmDialog}
    </SidePanel>
  );
}
