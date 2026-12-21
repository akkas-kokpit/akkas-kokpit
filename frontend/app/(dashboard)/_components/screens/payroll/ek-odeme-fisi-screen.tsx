"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Save, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createFis,
  fetchAdjustmentTypes,
  fetchFis,
  fetchWageCards,
  FIS_CATEGORY_LABELS,
  FIS_UNIT_LABELS,
  formatAmount,
  parseAmount,
  personName,
  updateFis,
  type AdjustmentType,
  type Fis,
  type FisCategory,
  type FisPaymentUnit,
  type PayrollPerson,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { FisTypesPanel } from "./fis-types-panel";
import { errorText, Notice, selectClass } from "./payroll-shared";

type Form = {
  category: FisCategory;
  date: string;
  userId: number | null;
  code: string;
  note: string;
  quantity: string;
  paymentUnit: FisPaymentUnit;
  amount: string;
  isNet: boolean;
  includeInPayroll: boolean;
};

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const DAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

function fromFis(fis: Fis, copy: boolean): Form {
  return {
    category: fis.category,
    date: copy ? today() : (fis.date ?? today()),
    userId: fis.person.id,
    code: fis.code ?? "",
    note: fis.note ?? "",
    quantity: fis.quantity ? String(fis.quantity).replace(".", ",") : "0,0",
    paymentUnit: fis.paymentUnit,
    amount: formatAmount(fis.amount),
    isNet: fis.isNet,
    includeInPayroll: fis.includeInPayroll,
  };
}

const EMPTY: Form = {
  category: "EARNING",
  date: today(),
  userId: null,
  code: "",
  note: "",
  quantity: "0,0",
  paymentUnit: "AY",
  amount: "0,00",
  isNet: false,
  includeInPayroll: true,
};

/** Ödeme-Kesinti-Yardım Fişi (DİA PER1300 → Ekle / Değiştir / İncele) */
export function EkOdemeFisiScreen() {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const search = useSearchParams();
  const id = params.id && params.id !== "yeni" ? Number(params.id) : null;
  const copyId = search.get("kopya") ? Number(search.get("kopya")) : null;
  const readOnly = search.get("incele") === "1";

  const [form, setForm] = useState<Form | null>(id || copyId ? null : EMPTY);
  const [fis, setFis] = useState<Fis | null>(null);
  const [people, setPeople] = useState<PayrollPerson[]>([]);
  const [types, setTypes] = useState<AdjustmentType[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [typesOpen, setTypesOpen] = useState(false);

  useEffect(() => {
    Promise.all([fetchWageCards(), fetchAdjustmentTypes()])
      .then(([cards, list]) => {
        setPeople(cards.map((row) => row.person));
        setTypes(list);
      })
      .catch((err) => setError(errorText(err)));
    const source = id ?? copyId;
    if (source) {
      fetchFis(source)
        .then((row) => {
          if (id) setFis(row);
          setForm(fromFis(row, !id));
        })
        .catch((err) => setError(errorText(err, "Fiş bulunamadı.")));
    }
  }, [id, copyId]);

  const companies = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of people) if (p.companyId) map.set(p.companyId, p.company ?? "");
    return [...map].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [people]);

  if (!form) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {error ? <Notice tone="error">{error}</Notice> : "Yükleniyor…"}
      </div>
    );
  }

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const person = people.find((p) => p.id === form.userId) ?? (fis && fis.person.id === form.userId ? fis.person : null);
  const type = types.find((t) => t.code === form.code) ?? null;
  const locked = readOnly || fis?.periodStatus === "CLOSED";
  const peopleInCompany = people.filter(
    (p) => (companyId === "all" || String(p.companyId) === companyId) && (p.isActive || p.id === form.userId),
  );
  const typesInCategory = types.filter((t) => t.category === form.category && (t.isActive || t.code === form.code));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form || locked) return;
    if (!form.userId) return setError("Personel seçin.");
    if (!type) return setError("Kazanç / kesinti / yardım türünü seçin.");
    const amount = parseAmount(form.amount) ?? "";
    const quantity = Number((form.quantity || "0").replace(/\./g, "").replace(",", "."));
    if (!amount && form.amount.trim() !== "") return setError("Tutar geçersiz (ör. 15.000,00).");
    if (Number.isNaN(quantity)) return setError("Birim geçersiz.");
    if (!(Number(amount) > 0) && !(quantity > 0 && form.paymentUnit !== "AY")) {
      return setError("Tutar girin. Tutarı ücretten hesaplatmak için Ödeme Türü Gün/Saat seçip birim girin.");
    }
    setBusy(true);
    setError(null);
    try {
      const body = {
        category: form.category,
        date: form.date,
        userId: form.userId,
        code: form.code,
        note: form.note.trim() || null,
        quantity,
        paymentUnit: form.paymentUnit,
        amount: amount || "0",
        isNet: form.isNet,
        includeInPayroll: form.includeInPayroll,
      };
      if (id) await updateFis(id, body);
      else await createFis(body);
      router.push("/bordrolama/ek-odeme");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const weekday = form.date ? DAYS[new Date(`${form.date}T12:00:00`).getDay()] : "";

  return (
    <form onSubmit={submit} className="mx-auto flex w-full max-w-4xl flex-col gap-3 pt-6 md:pt-16">
      <div className="flex items-center gap-2 text-sm">
        <span className="font-medium">Firma</span>
        <select className={cn(selectClass, "h-8 w-56")} value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={locked}>
          <option value="all">GENEL</option>
          {companies.map(([cid, name]) => (
            <option key={cid} value={cid}>{name}</option>
          ))}
        </select>
      </div>

      <fieldset className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-4" disabled={locked}>
        <legend className="px-1 text-sm">
          Ödeme-Kesinti-Yardım Fişi
          {readOnly && <span className="ml-2 text-xs text-muted-foreground">(inceleme)</span>}
          {!readOnly && fis?.periodStatus === "CLOSED" && <span className="ml-2 text-xs text-amber-700 dark:text-amber-300">(dönem kapalı, değiştirilemez)</span>}
        </legend>

        <Row label="Kazanç / Kesinti / Yardım">
          <select
            className={cn(selectClass, "h-8 w-40")}
            value={form.category}
            onChange={(e) => set({ category: e.target.value as FisCategory, code: "", isNet: e.target.value !== "EARNING" })}
            aria-label="Kazanç / Kesinti / Yardım"
          >
            {(Object.keys(FIS_CATEGORY_LABELS) as FisCategory[]).map((key) => (
              <option key={key} value={key}>{FIS_CATEGORY_LABELS[key]}</option>
            ))}
          </select>
          <span className="ml-2 text-sm">Tarih</span>
          <Input type="date" className="h-8 w-40" value={form.date} onChange={(e) => set({ date: e.target.value })} aria-label="Tarih" required />
          <span className="w-8 text-xs text-muted-foreground">{weekday}</span>
        </Row>

        <Row label="Personel">
          <Lookup
            label="Personel"
            code={person?.sicilNo ?? ""}
            name={person ? personName(person) : ""}
            items={peopleInCompany.map((p) => ({ key: p.id, code: p.sicilNo, name: personName(p), hint: p.branch ?? p.company ?? "" }))}
            onPick={(key) => set({ userId: Number(key) })}
            disabled={locked}
          />
        </Row>

        <Row label="Kazanç / Kesinti / Yardım Türü">
          <Lookup
            label="Kazanç / Kesinti / Yardım Türü"
            code={form.code}
            name={type?.name ?? ""}
            items={typesInCategory.map((t) => ({ key: t.code, code: t.code, name: t.name, hint: t.isNet ? "Net" : "Brüt" }))}
            onPick={(key) => {
              const picked = types.find((t) => t.code === key);
              set({ code: String(key), ...(picked ? { isNet: picked.isNet } : {}) });
            }}
            footer={
              <button type="button" className="w-full px-3 py-2 text-left text-xs text-teal-700 hover:bg-muted dark:text-teal-300" onClick={() => setTypesOpen(true)}>
                Türleri düzenle…
              </button>
            }
            disabled={locked}
          />
        </Row>

        <Row label="Açıklama">
          <Input className="h-8 flex-1" value={form.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} aria-label="Açıklama" />
        </Row>

        <Row label="Birim">
          <Input
            className="h-8 w-36 text-right tabular-nums"
            inputMode="decimal"
            value={form.quantity}
            onChange={(e) => set({ quantity: e.target.value })}
            aria-label="Birim"
          />
          <span className="ml-6 w-24 text-right text-sm">Ödeme Türü</span>
          <select className={cn(selectClass, "h-8 w-20")} value={form.paymentUnit} onChange={(e) => set({ paymentUnit: e.target.value as FisPaymentUnit })} aria-label="Ödeme Türü">
            {(Object.keys(FIS_UNIT_LABELS) as FisPaymentUnit[]).map((key) => (
              <option key={key} value={key}>{FIS_UNIT_LABELS[key]}</option>
            ))}
          </select>
        </Row>

        <Row label="Tutar">
          <Input
            className="h-8 w-36 text-right tabular-nums"
            inputMode="decimal"
            value={form.amount}
            onChange={(e) => set({ amount: e.target.value })}
            onBlur={() => {
              const parsed = parseAmount(form.amount);
              if (parsed) set({ amount: formatAmount(parsed) });
            }}
            aria-label="Tutar"
          />
          <span className="ml-6 w-24 text-right text-sm">Net/Brüt</span>
          <select className={cn(selectClass, "h-8 w-20")} value={form.isNet ? "net" : "brut"} onChange={(e) => set({ isNet: e.target.value === "net" })} aria-label="Net/Brüt">
            <option value="brut">Brüt</option>
            <option value="net">Net</option>
          </select>
          <span className="ml-2 text-sm">Bordroya Aktar</span>
          <select className={cn(selectClass, "h-8 w-20")} value={form.includeInPayroll ? "1" : "0"} onChange={(e) => set({ includeInPayroll: e.target.value === "1" })} aria-label="Bordroya Aktar">
            <option value="1">Evet</option>
            <option value="0">Hayır</option>
          </select>
        </Row>

        <p className="pl-0 text-xs text-muted-foreground md:pl-56">{explain(form)}</p>
      </fieldset>

      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex justify-center gap-3 md:-ml-40">
        {!locked && (
          <Button type="submit" disabled={busy}>
            <Save aria-hidden />
            Kaydet
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={() => router.push("/bordrolama/ek-odeme")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </div>

      {fis && (
        <p className="text-center text-xs text-muted-foreground">
          Ekleyen: {fis.createdBy ?? "—"} · Son değiştiren: {fis.updatedBy ?? "—"}
        </p>
      )}

      {typesOpen && <FisTypesPanel onClose={() => setTypesOpen(false)} onChanged={setTypes} />}
    </form>
  );
}

/** Fişin bordroya nasıl yansıyacağı (alttaki açıklama satırı) */
function explain(form: Form) {
  if (!form.includeInPayroll) return "Bordroya aktarılmaz; yalnız kayıt olarak durur.";
  const month = form.date ? `${form.date.slice(5, 7)}.${form.date.slice(0, 4)}` : "";
  const unit =
    form.paymentUnit !== "AY" && !(Number(parseAmount(form.amount) ?? 0) > 0)
      ? ` Tutar boş: ${form.paymentUnit === "GUN" ? "aylık brüt / 30" : "aylık brüt / 225"} × birim olarak hesaplanır.`
      : "";
  const how =
    form.category === "DEDUCTION"
      ? form.isNet
        ? "Netten düşülür."
        : "Brütten düşülür (SGK ve vergi matrahı azalır)."
      : form.category === "AID" && form.isNet
        ? "Vergisiz olarak nete eklenir."
        : form.isNet
          ? "Net tutar kişinin eline geçecek şekilde brütleştirilir (SGK ve vergiye tabi)."
          : "Brüte eklenir (SGK ve vergiye tabi).";
  return `${month} bordrosuna yansır. ${how}${unit}`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 md:flex-row md:items-center md:gap-1">
      <span className="text-sm md:w-56 md:shrink-0 md:text-right">{label}</span>
      <div className="flex flex-1 flex-wrap items-center gap-1">{children}</div>
    </div>
  );
}

type LookupItem = { key: string | number; code: string; name: string; hint?: string };

/** DİA'daki kod + büyüteç + ad kutusu: koda yazıp Enter, ya da büyüteçle listeden seçim */
function Lookup({
  label,
  code,
  name,
  items,
  onPick,
  footer,
  disabled,
}: {
  label: string;
  code: string;
  name: string;
  items: LookupItem[];
  onPick: (key: string | number) => void;
  footer?: ReactNode;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const q = query.trim().toLocaleLowerCase("tr-TR");
  const shown = items.filter((item) => !q || `${item.code} ${item.name}`.toLocaleLowerCase("tr-TR").includes(q)).slice(0, 200);

  function resolve() {
    if (text === null) return;
    const value = text.trim();
    setText(null);
    if (!value) return;
    const exact = items.find((item) => item.code === value || item.code.replace(/^0+/, "") === value.replace(/^0+/, ""));
    if (exact) onPick(exact.key);
    else {
      setQuery(value);
      setOpen(true);
    }
  }

  return (
    <div ref={box} className="relative flex flex-1 items-center gap-1">
      <div className="relative">
        <Input
          className="h-8 w-36 pr-8"
          aria-label={`${label} kodu`}
          value={text ?? code}
          onChange={(e) => setText(e.target.value)}
          onBlur={resolve}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              resolve();
            }
          }}
          disabled={disabled}
        />
        <button
          type="button"
          className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-sky-700 hover:bg-muted disabled:opacity-50 dark:text-sky-300"
          aria-label={`${label} listesini aç`}
          onClick={() => {
            setQuery("");
            setOpen((v) => !v);
          }}
          disabled={disabled}
        >
          <Search className="size-4" />
        </button>
      </div>
      <Input className="h-8 min-w-0 flex-1 bg-muted/50" value={name} readOnly tabIndex={-1} aria-label={`${label} adı`} />

      {open && (
        <div className="absolute left-0 top-9 z-40 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-xl">
          <div className="border-b border-border p-2">
            <Input autoFocus className="h-8" placeholder="Kod ya da ad ile ara" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={`${label} ara`} />
          </div>
          <ul className="max-h-72 overflow-auto text-sm" role="listbox" aria-label={label}>
            {shown.length === 0 ? (
              <li className="px-3 py-2 text-muted-foreground">Kayıt yok.</li>
            ) : (
              shown.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={item.code === code}
                    className={cn("flex w-full gap-3 px-3 py-1.5 text-left hover:bg-muted", item.code === code && "bg-teal-500/10")}
                    onClick={() => {
                      onPick(item.key);
                      setOpen(false);
                    }}
                  >
                    <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{item.code}</span>
                    <span className="flex-1">{item.name}</span>
                    {item.hint && <span className="text-xs text-muted-foreground">{item.hint}</span>}
                  </button>
                </li>
              ))
            )}
          </ul>
          {footer && <div className="border-t border-border">{footer}</div>}
        </div>
      )}
    </div>
  );
}
