"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchWageCardsWithKanun,
  formatAmount,
  INSURANCE_GROUP_OPTIONS,
  MONTH_NAMES,
  PAYMENT_METHOD_LABELS,
  parseAmount,
  type PaymentMethod,
  personName,
  saveWageCard,
  type SgkOption,
  type WageCardRow,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { Cell, errorText, FormField, HeadCell, Notice, PayrollActionBar, PayrollHeader, selectClass, TableCard } from "./payroll-shared";

type Filter = "all" | "with" | "without";

const DISCOUNT_LABELS = { NONE: "Yok", STANDARD: "2 puan", MANUFACTURING: "5 puan" } as const;

/** Listede kısa ad */
const GROUP_SHORT: Record<string, string> = {
  SIGORTALI: "Sürekli",
  KISMI: "Kısmi süreli",
  EMEKLI: "Emekli",
  CIRAK: "Çırak",
  STAJYER: "Stajyer",
  YABANCI: "Yabancı",
};

/** Ücret kartları: kimin bordrosu yapılır, aylık brüt ve ayarlar */
export function WageCardsScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<WageCardRow[] | null>(null);
  const [kanunlar, setKanunlar] = useState<SgkOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState<WageCardRow | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchWageCardsWithKanun();
      setRows(data.cards);
      setKanunlar(data.kanunlar);
      setError(null);
    } catch (err) {
      setError(errorText(err, "Ücret kartları alınamadı."));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return (rows ?? []).filter((row) => {
      if (filter === "with" && !row.card?.isActive) return false;
      if (filter === "without" && row.card?.isActive) return false;
      if (!q) return true;
      return [personName(row.person), row.person.company, row.person.jobTitle]
        .filter(Boolean)
        .some((text) => text!.toLocaleLowerCase("tr-TR").includes(q));
    });
  }, [rows, query, filter]);

  const withCard = (rows ?? []).filter((row) => row.card?.isActive).length;

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="Ücret Kartları" description="Bordrosu yapılacak kişiler ve bordroya esas ücretleri."
      />

      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ad, şirket, unvan ara" className="pl-8" />
        </div>
        <div className="flex gap-1 rounded-xl bg-muted p-1 text-sm">
          {(
            [
              ["all", `Tümü (${rows?.length ?? 0})`],
              ["with", `Kartı olan (${withCard})`],
              ["without", `Kartı olmayan (${(rows?.length ?? 0) - withCard})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={cn("rounded-lg px-3 py-1", filter === key ? "bg-card font-medium shadow-sm" : "text-muted-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <TableCard>
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <thead>
            <tr>
              <HeadCell>Personel</HeadCell>
              <HeadCell>Şirket</HeadCell>
              <HeadCell>Giriş</HeadCell>
              <HeadCell>Sigorta</HeadCell>
              <HeadCell>Yöntem</HeadCell>
              <HeadCell className="text-right">Ücret</HeadCell>
              <HeadCell>BES</HeadCell>
              <HeadCell>Engellilik</HeadCell>
              <HeadCell>Hazine ind.</HeadCell>
              <HeadCell>Kanun</HeadCell>
              <HeadCell>Devreden matrah</HeadCell>
              <HeadCell />
            </tr>
          </thead>
          <tbody>
            {rows === null ? (
              <tr><td colSpan={12} className="py-8 text-center text-muted-foreground">Yükleniyor…</td></tr>
            ) : visible.length === 0 ? (
              <tr><td colSpan={12} className="py-8 text-center text-muted-foreground">Kayıt yok.</td></tr>
            ) : (
              visible.map((row) => (
                <tr
                  key={row.person.id}
                  onClick={() => setEditing(row)}
                  className={cn("cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/50", !row.person.isActive && "opacity-60")}
                >
                  <Cell>
                    <div className="font-medium">{personName(row.person)}</div>
                    <div className="text-xs text-muted-foreground">{row.person.jobTitle ?? "—"}</div>
                  </Cell>
                  <Cell>{row.person.company ?? "—"}</Cell>
                  <Cell className="tabular-nums">{row.person.startDate ? new Date(row.person.startDate).toLocaleDateString("tr-TR") : "—"}</Cell>
                  <Cell>{GROUP_SHORT[row.insuranceGroup ?? "SIGORTALI"] ?? row.insuranceGroup}</Cell>
                  <Cell>{row.card ? PAYMENT_METHOD_LABELS[row.card.paymentMethod] : "—"}</Cell>
                  <Cell className="text-right tabular-nums font-medium">
                    {row.card ? (
                      formatAmount(row.card.paymentMethod === "NET" ? (row.card.monthlyNet ?? "0") : row.card.monthlyGross)
                    ) : (
                      <span className="text-muted-foreground">Kart yok</span>
                    )}
                  </Cell>
                  <Cell>{row.card ? (row.card.besEnrolled ? "Var" : "Yok") : "—"}</Cell>
                  <Cell>{row.card?.disabilityDegree ? `${row.card.disabilityDegree}. derece` : "—"}</Cell>
                  <Cell>{row.card ? DISCOUNT_LABELS[row.card.treasuryDiscount] : "—"}</Cell>
                  <Cell className="tabular-nums">
                    {row.kanunNo ?? (row.card ? (
                      <span className="text-muted-foreground" title="Seçilmedi: hazine indirimine göre">
                        {defaultKanun(row.card.treasuryDiscount)}
                      </span>
                    ) : "—")}
                  </Cell>
                  <Cell className="tabular-nums">
                    {row.card && Number(row.card.openingTaxBase) > 0
                      ? `${formatAmount(row.card.openingTaxBase)} (${MONTH_NAMES[(row.card.openingMonth ?? 1) - 1]} ${row.card.openingYear})`
                      : "—"}
                  </Cell>
                  <Cell>
                    {row.card && !row.card.isActive && (
                      <span className="rounded-full bg-zinc-500/15 px-2 py-0.5 text-xs">Pasif</span>
                    )}
                  </Cell>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableCard>

      {editing && (
        <WageCardPanel
          row={editing}
          kanunlar={kanunlar}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}

      <PayrollActionBar>
        <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
    </div>
  );
}

/** Kanun seçilmemişse E-Bildirge'nin kullandığı: hazine indirimi varsa 05510, yoksa 00000 */
const defaultKanun = (discount: "NONE" | "STANDARD" | "MANUFACTURING") => (discount === "NONE" ? "00000" : "05510");

function WageCardPanel({
  row,
  kanunlar,
  onClose,
  onSaved,
}: {
  row: WageCardRow;
  kanunlar: SgkOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const card = row.card;
  const [method, setMethod] = useState<PaymentMethod>(card?.paymentMethod ?? "GROSS");
  const [gross, setGross] = useState(
    card ? formatAmount(card.paymentMethod === "NET" ? (card.monthlyNet ?? "0") : card.monthlyGross) : "",
  );
  const [bes, setBes] = useState(card?.besEnrolled ?? false);
  const [disability, setDisability] = useState(card?.disabilityDegree ?? 0);
  const [discount, setDiscount] = useState(card?.treasuryDiscount ?? "STANDARD");
  const [kanun, setKanun] = useState(row.kanunNo ?? "");
  const [group, setGroup] = useState(row.insuranceGroup ?? "SIGORTALI");
  const [opening, setOpening] = useState(card && Number(card.openingTaxBase) > 0 ? formatAmount(card.openingTaxBase) : "");
  const [openingYear, setOpeningYear] = useState(card?.openingYear ?? new Date().getFullYear());
  const [openingMonth, setOpeningMonth] = useState(card?.openingMonth ?? Math.max(1, new Date().getMonth()));
  const [note, setNote] = useState(card?.note ?? "");
  const [demo, setDemo] = useState(card?.demoSalary != null ? formatAmount(card.demoSalary) : "");
  const [active, setActive] = useState(card?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amount = parseAmount(gross);
    const openingTaxBase = opening.trim() ? parseAmount(opening) : "0";
    if (!amount || Number(amount) <= 0) return setError(`Aylık ${method === "NET" ? "net" : "brüt"} ücreti yazın (ör. 45.000,00).`);
    if (!openingTaxBase) return setError("Devreden matrah geçerli bir tutar olmalı.");
    const demoSalary = demo.trim() ? parseAmount(demo) : null;
    if (demo.trim() && !demoSalary) return setError("Demo maaş geçerli bir tutar olmalı (ör. 40.000,00).");
    const hasOpening = Number(openingTaxBase) > 0;

    setBusy(true);
    setError(null);
    try {
      await saveWageCard(row.person.id, {
        paymentMethod: method,
        // Net'ten brüte kartta brüt, ilk hesapta bulunur; o zamana kadar eski değer kalır
        monthlyGross: method === "GROSS" ? amount : (card?.monthlyGross ?? "0"),
        monthlyNet: method === "NET" ? amount : null,
        besEnrolled: bes,
        disabilityDegree: disability,
        treasuryDiscount: discount,
        openingTaxBase,
        openingYear: hasOpening ? openingYear : null,
        openingMonth: hasOpening ? openingMonth : null,
        demoSalary,
        note: note.trim() || null,
        isActive: active,
        kanunNo: kanun || null,
        insuranceGroup: group,
      });
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SidePanel label="Ücret kartı" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">{personName(row.person)}</h2>
          <p className="text-sm text-muted-foreground">
            {[row.person.company, row.person.jobTitle].filter(Boolean).join(" · ") || "Ücret kartı"}
          </p>
        </div>

        <FormField
          label="Sigorta grubu"
          hint={
            group === "KISMI"
              ? "Kısmi süreli: ücret çalışılan güne göre (puantajdaki prim günü) hesaplanır; çalışılmayan günlerin eksik gün nedeni kendiliğinden 06 Kısmi istihdam gelir. Personel Kartı ile aynı alan."
              : "Personel Kartı → Sigorta Grubu ile aynı alan. Değişince açık aylardaki bordrolar yeniden hesaplanır."
          }
        >
          <select className={selectClass} value={group} onChange={(e) => setGroup(e.target.value)}>
            {INSURANCE_GROUP_OPTIONS.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </FormField>

        <FormField label="Yöntem">
          <select className={selectClass} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            <option value="GROSS">{PAYMENT_METHOD_LABELS.GROSS}</option>
            <option value="NET">{PAYMENT_METHOD_LABELS.NET}</option>
          </select>
        </FormField>

        <FormField
          label={method === "NET" ? "Aylık net ücret (TL)" : "Aylık brüt ücret (TL)"}
          hint={
            method === "NET"
              ? "Tam ay (30 gün) için anlaşılan net, BES düşülmeden önce. Brüt her ay kümülatif matraha göre bulunur."
              : "Tam ay (30 gün) için brüt. Eksik günlerde kıst hesaplanır."
          }
        >
          <Input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} placeholder="45.000,00" autoFocus />
        </FormField>

        <FormField label="Demo maaş (bilgi amaçlı)" hint="Yalnız bilgi olarak saklanır; bordroya, SGK ve vergi hesabına, ödeme listelerine girmez.">
          <Input inputMode="decimal" value={demo} onChange={(e) => setDemo(e.target.value)} placeholder="Boş bırakılabilir" />
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Engellilik">
            <select className={selectClass} value={disability} onChange={(e) => setDisability(Number(e.target.value))}>
              <option value={0}>Yok</option>
              <option value={1}>1. derece</option>
              <option value={2}>2. derece</option>
              <option value={3}>3. derece</option>
            </select>
          </FormField>
          <FormField label="Hazine indirimi">
            <select className={selectClass} value={discount} onChange={(e) => setDiscount(e.target.value as typeof discount)}>
              <option value="STANDARD">2 puan</option>
              <option value="MANUFACTURING">5 puan (imalat)</option>
              <option value="NONE">Yok</option>
            </select>
          </FormField>
        </div>

        <FormField
          label="SGK kanun no"
          hint={`E-Bildirge'de kişinin belgesi bu kanunla hazırlanır (E-Bildirge → Personel SGK Bilgileri ile aynı alan). Boş: hazine indirimine göre ${defaultKanun(discount)}. 06111 ve 14857 teşviki bordroda hesaplanıp işveren maliyetinden düşer; diğer kanunlarda tutar hesaplanmaz.`}
        >
          <select className={selectClass} value={kanun} onChange={(e) => setKanun(e.target.value)}>
            <option value="">Otomatik ({defaultKanun(discount)})</option>
            {kanunlar.map((option) => (
              <option key={option.code} value={option.code}>{option.name}</option>
            ))}
          </select>
        </FormField>
        {disability > 0 && kanun !== "14857" && (
          <p className="-mt-2 text-xs text-amber-700 dark:text-amber-300">
            Engelli çalışan: kanun no 14857 seçilirse SGK işveren payı teşvikle karşılanır (e-SGK&apos;da tanımlı olmalı).
          </p>
        )}

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={bes} onChange={(e) => setBes(e.target.checked)} className="size-4 accent-teal-600" />
          BES&apos;e dahil (SGK matrahının %3&apos;ü kesilir)
        </label>

        <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
          <legend className="px-1 text-sm font-medium">Devreden kümülatif GV matrahı</legend>
          <p className="text-xs text-muted-foreground">
            Yıl içinde bordrosu başka programda yapılan aylar için. Kokpit&apos;te ilk bordrodan önceki ayın kümülatif matrahını yazın.
          </p>
          <Input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0,00" />
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Yıl">
              <Input inputMode="numeric" value={openingYear} onChange={(e) => setOpeningYear(Number(e.target.value) || 0)} />
            </FormField>
            <FormField label="Son ay">
              <select className={selectClass} value={openingMonth} onChange={(e) => setOpeningMonth(Number(e.target.value))}>
                {MONTH_NAMES.map((name, index) => (
                  <option key={name} value={index + 1}>{name}</option>
                ))}
              </select>
            </FormField>
          </div>
        </fieldset>

        <FormField label="Not">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </FormField>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 accent-teal-600" />
          Bordroya dahil (pasif kart hesaplanmaz)
        </label>

        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</Button>
        </div>
      </form>
    </SidePanel>
  );
}
