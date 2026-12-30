"use client";

import { useEffect, useState, type FormEvent } from "react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchWorkplaces, saveWorkplace, type SlipDetail, type Workplace, type WorkplaceInfo } from "@/lib/payroll";

import { errorText, FormField, Notice, selectClass } from "./payroll-shared";

const DEFAULT_LABEL = "Firması girilmemiş personel";

/** Firma kaydında eksik olanlar (İşyeri bilgileri) */
export function missingEmployerFields(info: Partial<WorkplaceInfo> | null | undefined) {
  const missing: string[] = [];
  if (!info?.tradeName) missing.push("ticari unvan");
  if (!info?.taxOffice || !info?.taxNumber) missing.push("vergi dairesi / no");
  if (!info?.address) missing.push("adres");
  return missing;
}

/** Bordroda boş kalan zorunlu bilgiler (indirdikten sonra uyarı olarak) */
export function bordroGaps(details: SlipDetail[]) {
  const parts: string[] = [];
  const employers = new Map<string, string[]>();
  for (const detail of details) {
    const name = detail.employer?.tradeName ?? detail.employer?.companyName ?? "İşveren";
    // Adres SGK işyerinden de gelebilir; burada yalnız firmaya ait olanlar sorulur
    const missing = missingEmployerFields(detail.employer).filter((item) => item !== "adres" || !detail.employer?.address);
    if (missing.length) employers.set(name, missing);
  }
  for (const [name, missing] of employers) parts.push(`${name}: ${missing.join(", ")} (Bordrolama › İşyeri bilgileri).`);
  const noSgk = details.filter((d) => !d.employer?.sgkWorkplaceNo).length;
  if (noSgk) {
    parts.push(
      `${noSgk} kişinin SGK işyeri (şubesi) belli değil; SGK işyeri sicil no boş kaldı (E-Bildirge Hazırlama › İşyerleri ve Personel SGK Bilgileri).`,
    );
  }
  if (details.some((d) => !d.period.paymentDate)) parts.push("Maaş ödeme tarihi girilmedi.");
  const noTc = details.filter((d) => !d.identity?.tcNo).length;
  if (noTc) parts.push(`${noTc} kişinin TC kimlik no'su Kişi Kartı'nda yok.`);
  const noStart = details.filter((d) => !d.slip.person.startDate).length;
  if (noStart) parts.push(`${noStart} kişinin işe giriş tarihi yok.`);
  const noJob = details.filter((d) => !d.identity?.jobTitle).length;
  if (noJob) parts.push(`${noJob} kişinin görevi (unvanı) yok.`);
  return parts.join(" ");
}

const keyOf = (companyId: number | null) => (companyId === null ? "default" : String(companyId));

/** SGK işyeri sicil no gruplu yazılır: mahiyet, işkolu, ünite, eski ünite, sıra no, il, ilçe, kontrol, aracı */
export function formatSgkWorkplaceNo(value: string | null | undefined) {
  if (!value) return "";
  const v = value.replace(/\s+/g, "");
  if (v.length !== 26) return v;
  return [v.slice(0, 1), v.slice(1, 5), v.slice(5, 7), v.slice(7, 9), v.slice(9, 16), v.slice(16, 19), v.slice(19, 21), v.slice(21, 23), v.slice(23, 26)].join(" ");
}

/**
 * Bordro işyeri bilgileri: grup şirketi başına ticari unvan, SGK işyeri sicil
 * no, vergi dairesi/no ve adres. Personelin firması hangisiyse bordrosunda o yazar.
 */
export function WorkplacePanel({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [list, setList] = useState<Workplace[] | null>(null);
  const [selected, setSelected] = useState<string>("default");
  const [form, setForm] = useState<WorkplaceInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchWorkplaces()
      .then((rows) => {
        setList(rows);
        // Personeli olan ilk firmadan başla
        const first = rows.find((row) => row.companyId !== null && row.personCount > 0) ?? rows[0];
        if (first) {
          setSelected(keyOf(first.companyId));
          setForm(pickInfo(first));
        }
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  function pickInfo(row: Workplace): WorkplaceInfo {
    return {
      tradeName: row.tradeName,
      taxOffice: row.taxOffice,
      taxNumber: row.taxNumber,
      address: row.address,
      bankName: row.bankName ?? null,
      bankIban: row.bankIban ?? null,
      bankCorporateCode: row.bankCorporateCode ?? null,
      bankBranchCode: row.bankBranchCode ?? null,
      bankAccountNo: row.bankAccountNo ?? null,
    };
  }

  function choose(key: string) {
    setSelected(key);
    setSaved(false);
    setError(null);
    const row = list?.find((item) => keyOf(item.companyId) === key);
    if (row) setForm(pickInfo(row));
  }

  const current = list?.find((item) => keyOf(item.companyId) === selected) ?? null;

  const field = (key: keyof WorkplaceInfo, label: string, hint?: string, placeholder?: string) => (
    <FormField label={label} hint={hint}>
      <Input
        value={form?.[key] ?? ""}
        placeholder={placeholder}
        onChange={(e) => {
          setSaved(false);
          setForm((f) => (f ? { ...f, [key]: e.target.value || null } : f));
        }}
      />
    </FormField>
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form || !current) return;
    setError(null);
    setSaving(true);
    try {
      const rows = await saveWorkplace({ ...form, companyId: current.companyId });
      setList(rows);
      const row = rows.find((item) => keyOf(item.companyId) === selected);
      if (row) setForm(pickInfo(row));
      setSaved(true);
      onSaved?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SidePanel label="Bordro işyeri bilgileri" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3 p-5">
        <h2 className="text-lg font-semibold">İşyeri Bilgileri</h2>
        <p className="text-sm text-muted-foreground">
          Bordroda ve ücret pusulasında işveren olarak yazar. Personelin Kişi Kartı&apos;ndaki firması hangisiyse o firmanın bilgileri kullanılır.
          SGK işyeri sicil no ve şube adresi şubeye göre verildiği için burada değil, E-Bildirge Hazırlama › İşyerleri&apos;nde tutulur.
        </p>
        {list === null && !error ? (
          <p className="text-sm text-muted-foreground">Yükleniyor…</p>
        ) : (
          list && (
            <>
              <FormField label="Firma">
                <select className={selectClass} value={selected} onChange={(e) => choose(e.target.value)}>
                  {list.map((row) => {
                    const missing = missingEmployerFields(row).length > 0;
                    return (
                      <option key={keyOf(row.companyId)} value={keyOf(row.companyId)}>
                        {row.companyName ?? DEFAULT_LABEL} · {row.personCount} kişi{missing ? " · eksik" : ""}
                      </option>
                    );
                  })}
                </select>
              </FormField>
              {field("tradeName", "İşverenin ticari unvanı", "Ticaret sicilindeki tam unvan", "Akkaş … Ltd. Şti.")}
              <div className="grid grid-cols-2 gap-3">
                {field("taxOffice", "Vergi dairesi")}
                {field("taxNumber", "Vergi no", "10 hane")}
              </div>
              {field("address", "Firma adresi", "Şubenin SGK adresi girilmişse bordroda o yazar")}
              <h3 className="mt-2 text-sm font-semibold">Maaş ödeme hesabı</h3>
              <p className="-mt-2 text-xs text-muted-foreground">Banka ödeme listesinin başlığında yazar.</p>
              <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
                {field("bankName", "Banka", undefined, "Ör. Ziraat Bankası")}
                {field("bankIban", "Firma hesabı IBAN", "TR ile başlayan 26 karakter")}
              </div>
              <div className="grid grid-cols-3 gap-3">
                {field("bankCorporateCode", "Kurum kodu / Firma müşteri no", "Garanti: kurum kodu · Halkbank: firma müşteri no")}
                {field("bankBranchCode", "Şube kodu", "Ödeme yapılan şube")}
                {field("bankAccountNo", "Hesap no", "Ödeme hesabı")}
              </div>
              {current && current.companyId !== null && !current.tradeName && (
                <p className="text-xs text-muted-foreground">Unvan girilmezse bordroda firma adı ({current.companyName}) yazar.</p>
              )}
            </>
          )
        )}
        {error && <Notice tone="error">{error}</Notice>}
        {saved && <Notice tone="success">Kaydedildi.</Notice>}
        <div className="flex gap-2">
          <Button type="submit" disabled={!form || saving}>Kaydet</Button>
          <Button type="button" variant="outline" onClick={onClose}>Kapat</Button>
        </div>
      </form>
    </SidePanel>
  );
}
