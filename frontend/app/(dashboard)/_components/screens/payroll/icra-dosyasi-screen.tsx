"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Save, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createGarnishment,
  fetchGarnishment,
  fetchWageCards,
  formatAmount,
  GARNISHMENT_TYPE_LABELS,
  MONTH_NAMES,
  parseAmount,
  personName,
  updateGarnishment,
  type Garnishment,
  type GarnishmentType,
  type PayrollPerson,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { FormRow, Lookup } from "./lookup-field";
import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";

type Form = {
  type: GarnishmentType;
  isClosed: boolean;
  fileNo: string;
  sequence: string;
  userId: number | null;
  date: string;
  office: string;
  bankName: string;
  accountNo: string;
  creditor: string;
  iban: string;
  note: string;
  totalAmount: string;
  previouslyPaid: string;
  monthlyAmount: string;
  ratio: string;
};

const DAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function empty(type: GarnishmentType): Form {
  return {
    type,
    isClosed: false,
    fileNo: "",
    sequence: "1",
    userId: null,
    date: today(),
    office: "",
    bankName: "",
    accountNo: "",
    creditor: "",
    iban: "",
    note: "",
    totalAmount: "0,00",
    previouslyPaid: "0,00",
    monthlyAmount: "0,00",
    ratio: type === "ICRA" ? "1/4" : "",
  };
}

function fromRow(row: Garnishment, copy: boolean): Form {
  return {
    type: row.type,
    isClosed: copy ? false : row.isClosed,
    fileNo: copy ? "" : row.fileNo,
    sequence: String(copy ? row.sequence + 1 : row.sequence),
    userId: row.person.id,
    date: copy ? today() : row.date,
    office: row.office ?? "",
    bankName: row.bankName ?? "",
    accountNo: row.accountNo ?? "",
    creditor: row.creditor ?? "",
    iban: row.iban ?? "",
    note: row.note ?? "",
    totalAmount: copy ? "0,00" : formatAmount(row.totalAmount),
    previouslyPaid: copy ? "0,00" : formatAmount(row.previouslyPaid),
    monthlyAmount: formatAmount(row.monthlyAmount),
    ratio: row.ratio,
  };
}

/** Dosya Bilgileri (DİA PER1090 → Ekle / Değiştir / İncele) */
export function IcraDosyasiScreen() {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const search = useSearchParams();
  const id = params.id && params.id !== "yeni" ? Number(params.id) : null;
  const copyId = search.get("kopya") ? Number(search.get("kopya")) : null;
  const readOnly = search.get("incele") === "1";
  const initialType: GarnishmentType = search.get("tur") === "NAFAKA" ? "NAFAKA" : "ICRA";

  const [form, setForm] = useState<Form | null>(id || copyId ? null : empty(initialType));
  const [row, setRow] = useState<Garnishment | null>(null);
  const [people, setPeople] = useState<PayrollPerson[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchWageCards()
      .then((cards) => setPeople(cards.map((card) => card.person)))
      .catch((err) => setError(errorText(err)));
    const source = id ?? copyId;
    if (source) {
      fetchGarnishment(source)
        .then((data) => {
          if (id) setRow(data);
          setForm(fromRow(data, !id));
        })
        .catch((err) => setError(errorText(err, "Dosya bulunamadı.")));
    }
  }, [id, copyId]);

  const companies = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of people) if (p.companyId) map.set(p.companyId, p.company ?? "");
    return [...map].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [people]);

  if (!form) {
    return <div className="p-6 text-sm text-muted-foreground">{error ? <Notice tone="error">{error}</Notice> : "Yükleniyor…"}</div>;
  }

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const person = people.find((p) => p.id === form.userId) ?? (row?.person.id === form.userId ? row.person : null);
  const choices = people.filter((p) => (companyId === "all" || String(p.companyId) === companyId) && (p.isActive || p.id === form.userId));
  const amountField = (key: "totalAmount" | "previouslyPaid" | "monthlyAmount", label: string) => (
    <Input
      className="h-8 w-44 text-right tabular-nums"
      inputMode="decimal"
      aria-label={label}
      value={form[key]}
      onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)}
      onBlur={() => {
        const parsed = parseAmount(form[key] || "0");
        if (parsed) set({ [key]: formatAmount(parsed) } as Partial<Form>);
      }}
    />
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form || readOnly) return;
    if (!form.userId) return setError("Personel seçin.");
    const total = parseAmount(form.totalAmount);
    const previous = parseAmount(form.previouslyPaid || "0");
    const monthly = parseAmount(form.monthlyAmount || "0");
    if (!total || Number(total) <= 0) return setError("Toplam tutarı girin (ör. 85.000,00).");
    if (previous === null || monthly === null) return setError("Tutarlar geçersiz (ör. 9.000,00).");
    const sequence = Number(form.sequence);
    if (!Number.isInteger(sequence) || sequence < 1) return setError("Sıra no 1 ya da daha büyük olmalı.");
    setBusy(true);
    setError(null);
    try {
      const body = {
        type: form.type,
        isClosed: form.isClosed,
        fileNo: form.fileNo,
        sequence,
        userId: form.userId,
        date: form.date,
        office: form.office || null,
        bankName: form.bankName || null,
        accountNo: form.accountNo || null,
        creditor: form.creditor || null,
        iban: form.iban || null,
        note: form.note || null,
        totalAmount: total,
        previouslyPaid: previous,
        monthlyAmount: monthly,
        ratio: form.ratio,
      };
      if (id) await updateGarnishment(id, body);
      else await createGarnishment(body);
      router.push("/bordrolama/icra-nafaka");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const weekday = form.date ? DAYS[new Date(`${form.date}T12:00:00`).getDay()] : "";
  const label = "md:w-36";

  return (
    <form onSubmit={submit} className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader back={{ href: "/bordrolama/icra-nafaka", label: "Personel İcra/Nafaka Takibi" }} title={row ? `Dosya ${row.fileNo}` : "Yeni İcra/Nafaka Dosyası"} description={readOnly ? "İnceleme: dosya değiştirilemez." : "Kesinti bordroda otomatik yapılır: önce nafaka, sonra icra dosyaları sırayla."} />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 pt-2">
      <div className="flex items-center gap-2 text-sm">
        <span className="font-medium">Firma</span>
        <select className={cn(selectClass, "h-8 w-56")} value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={readOnly}>
          <option value="all">GENEL</option>
          {companies.map(([cid, name]) => (
            <option key={cid} value={cid}>{name}</option>
          ))}
        </select>
      </div>

      <fieldset className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-4" disabled={readOnly}>
        <legend className="px-1 text-sm">
          Dosya Bilgileri
          {readOnly && <span className="ml-2 text-xs text-muted-foreground">(inceleme)</span>}
        </legend>

        <FormRow label="Türü" labelClass={label}>
          <select
            className={cn(selectClass, "h-8 w-52")}
            value={form.type}
            onChange={(e) => {
              const type = e.target.value as GarnishmentType;
              set({ type, ratio: type === "ICRA" && !form.ratio ? "1/4" : form.ratio });
            }}
            aria-label="Türü"
          >
            {(Object.keys(GARNISHMENT_TYPE_LABELS) as GarnishmentType[]).map((key) => (
              <option key={key} value={key}>{GARNISHMENT_TYPE_LABELS[key]}</option>
            ))}
          </select>
          <label className="ml-auto flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-teal-600" checked={form.isClosed} onChange={(e) => set({ isClosed: e.target.checked })} />
            Kapatıldı Olarak İşaretle
          </label>
        </FormRow>

        <FormRow label="Dosya No" labelClass={label}>
          <Input className="h-8 w-52" value={form.fileNo} maxLength={40} onChange={(e) => set({ fileNo: e.target.value })} aria-label="Dosya No" required />
          <span className="ml-1 text-sm">Sıra No</span>
          <Input
            className="h-8 w-48 text-right tabular-nums"
            inputMode="numeric"
            value={form.sequence}
            onChange={(e) => set({ sequence: e.target.value.replace(/\D/g, "") })}
            aria-label="Sıra No"
          />
        </FormRow>

        <FormRow label="Personel" labelClass={label}>
          <Lookup
            label="Personel"
            code={person?.sicilNo ?? ""}
            name={person ? personName(person) : ""}
            items={choices.map((p) => ({ key: p.id, code: p.sicilNo, name: personName(p), hint: p.branch ?? p.company ?? "" }))}
            onPick={(key) => set({ userId: Number(key) })}
            disabled={readOnly}
          />
        </FormRow>

        <FormRow label="İşlem Tarihi" labelClass={label}>
          <Input type="date" className="h-8 w-44" value={form.date} onChange={(e) => set({ date: e.target.value })} aria-label="İşlem Tarihi" required />
          <span className="w-8 text-xs text-muted-foreground">{weekday}</span>
        </FormRow>

        <FormRow label="İcra Müdürlüğü" labelClass={label}>
          <Input className="h-8 flex-1" value={form.office} maxLength={120} onChange={(e) => set({ office: e.target.value })} aria-label="İcra Müdürlüğü" />
        </FormRow>
        <FormRow label="Banka Adı" labelClass={label}>
          <Input className="h-8 flex-1" value={form.bankName} maxLength={80} onChange={(e) => set({ bankName: e.target.value })} aria-label="Banka Adı" />
        </FormRow>
        <FormRow label="Hesap No" labelClass={label}>
          <Input className="h-8 w-52" value={form.accountNo} maxLength={40} onChange={(e) => set({ accountNo: e.target.value })} aria-label="Hesap No" />
          <span className="ml-1 text-sm">Alacaklı</span>
          <Input className="h-8 min-w-0 flex-1" value={form.creditor} maxLength={120} onChange={(e) => set({ creditor: e.target.value })} aria-label="Alacaklı" />
        </FormRow>
        <FormRow label="IBAN No" labelClass={label}>
          <Input className="h-8 flex-1" value={form.iban} maxLength={40} placeholder="TR.." onChange={(e) => set({ iban: e.target.value })} aria-label="IBAN No" />
        </FormRow>
        <FormRow label="Açıklama" labelClass={label}>
          <Input className="h-8 flex-1" value={form.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} aria-label="Açıklama" />
        </FormRow>

        <FormRow label="Toplam Tutar" labelClass={label}>
          {amountField("totalAmount", "Toplam Tutar")}
          <span className="ml-auto text-sm">Önceki Kesilen Tutar</span>
          {amountField("previouslyPaid", "Önceki Kesilen Tutar")}
        </FormRow>
        <FormRow label="Aylık Kesinti Tutarı" labelClass={label}>
          {amountField("monthlyAmount", "Aylık Kesinti Tutarı")}
          <span className="ml-auto text-sm">Oran</span>
          <Input
            className="h-8 w-44"
            value={form.ratio}
            maxLength={10}
            placeholder={form.type === "NAFAKA" ? "boş: aylık tutar" : "1/4"}
            onChange={(e) => set({ ratio: e.target.value })}
            aria-label="Oran"
          />
        </FormRow>

        <p className="text-xs text-muted-foreground md:pl-36">
          {form.type === "NAFAKA"
            ? "Nafaka icradan önce kesilir. Aylık tutar girilmişse o, yoksa net ücretin oranı kesilir."
            : "Net ücretin oranı (yasal sınır 1/4) kadar kesilir; aylık tutar girilmişse o tutarı aşmaz. Aynı kişinin birden çok icrası varsa İşlem Tarihi ve Sıra No sırasıyla, önceki dosya bitince sonrakine geçilir."}{" "}
          İşlem Tarihi&apos;nin ayından başlar, toplam tutar dolunca durur.
        </p>
      </fieldset>

      {error && <Notice tone="error">{error}</Notice>}


      {row && (
        <section className="rounded-lg border border-border bg-card p-4 text-sm">
          <h2 className="mb-2 font-medium">Kesinti hareketleri</h2>
          <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground">
            <span>Tahsil edilen: <b className="text-foreground tabular-nums">{formatAmount(row.collected)}</b></span>
            <span>Ödenen: <b className="text-foreground tabular-nums">{formatAmount(row.paid)}</b></span>
            <span>Kalan: <b className="text-foreground tabular-nums">{formatAmount(row.remaining)}</b></span>
            {row.endDate && <span>Bitiş: {row.endDate.split("-").reverse().join(".")}</span>}
          </div>
          {row.deductions.length === 0 ? (
            <p className="text-muted-foreground">Henüz bordrodan kesinti yapılmadı.</p>
          ) : (
            <table className="w-full max-w-md">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-1 font-medium">Bordro ayı</th>
                  <th className="py-1 text-right font-medium">Kesilen</th>
                </tr>
              </thead>
              <tbody>
                {row.deductions.map((d) => (
                  <tr key={`${d.year}-${d.month}`} className="border-b border-border/50">
                    <td className="py-1">
                      {MONTH_NAMES[d.month - 1]} {d.year}
                      {d.closed && <span className="ml-2 text-xs text-muted-foreground">(kapalı)</span>}
                    </td>
                    <td className="py-1 text-right tabular-nums">{formatAmount(d.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Ekleyen: {row.createdBy ?? "—"} · Son değiştiren: {row.updatedBy ?? "—"}</p>
        </section>
      )}
      </div>

      <PayrollActionBar>
        {!readOnly && (
          <Button type="submit" disabled={busy}>
            <Save aria-hidden />
            Kaydet
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={() => router.push("/bordrolama/icra-nafaka")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
    </form>
  );
}
