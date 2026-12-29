"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Plus, Save, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createParameterSet,
  fetchParameterSet,
  fetchParameterSets,
  INSURANCE_GROUP_LABELS,
  updateParameterSet,
  type AllowanceValues,
  type InsuranceRow,
  type ParameterListData,
  type ParameterSet,
  type ParameterSetInput,
  type ParameterValues,
  type SocialValues,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";
import { EngelliDurumu } from "./engelli-durumu";

/* ------------------------------------------------------------------------ */
/* Sayı alanı: ekranda Türkçe (33.030,00 / 0,00759), kayıtta "33030.00"      */
/* ------------------------------------------------------------------------ */

/** "33.030,00" ya da "33030.00" → "33030.00"; geçersizse null */
function parseNumber(text: string): string | null {
  let t = text.replace(/\s/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(t) ? t : null;
}

function showNumber(value: string | null, money: boolean) {
  if (value === null || value === "") return "";
  if (!money) return value.replace(".", ",");
  return Number(value).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function NumField({
  value,
  onChange,
  money = false,
  nullable = false,
  disabled,
  label,
  className,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  money?: boolean;
  nullable?: boolean;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      className={cn("h-7 min-w-0 text-right tabular-nums", className)}
      inputMode="decimal"
      aria-label={label}
      disabled={disabled}
      value={draft ?? showNumber(value, money)}
      onFocus={() => setDraft(showNumber(value, money))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const text = draft ?? "";
        setDraft(null);
        if (!text.trim()) return onChange(nullable ? null : "0");
        const parsed = parseNumber(text);
        if (parsed !== null) onChange(parsed);
      }}
    />
  );
}

/** Hesapta şu an kullanılan alanların işareti */
function Used() {
  return <span className="ml-1 inline-block size-1.5 shrink-0 rounded-full bg-teal-600" title="Kokpit bordro / kıdem-ihbar hesabında kullanılıyor" />;
}

/* ------------------------------------------------------------------------ */
/* Form                                                                     */
/* ------------------------------------------------------------------------ */

type Form = ParameterSetInput;

/** Kokpit hesabında kullanılan alanlar (diğerleri saklanır, ileride puantaj/bordroya bağlanır) */
const USED = new Set<keyof ParameterValues>([
  "minimumWageH1",
  "minimumWageH2",
  "stampTaxRate",
  "sgkCeilingH1",
  "sgkCeilingH2",
  "severanceCeilingH1",
  "severanceCeilingH2",
  "besRate",
  "treasuryDiscountRate",
  "treasuryDiscountRateManufacturing",
  // Puantaj ve ek ödeme (gün/saat) hesabı
  "dailyWorkHours",
  "monthDays",
  "overtime1Factor",
  "overtime2Factor",
  "nightOvertimeFactor",
  "weekendOvertimeFactor",
  "holidayOvertimeFactor",
  // Puantajda girilmemişse rapor gününden işverenin ödeyeceği gün
  "employerPaidSickDays",
]);

/** Sosyal yardımlardan hesapta kullanılanlar (Ek Ödeme → Yardım: 71 Yemek, 73 Çocuk, 74 Aile; muhtasar özel sağlık sigortası) */
const USED_SOCIAL = new Set<keyof SocialValues>([
  "mealSgkDaily",
  "mealGvDaily",
  "mealDvDaily",
  "childSgkMonthly",
  "childGvUnderSix",
  "childGvMonthly",
  "familySgkMonthly",
  "kresGvMonthly",
  "employerHealthInsuranceGvPercent",
]);

type NumKey = { [K in keyof ParameterValues]: ParameterValues[K] extends string ? K : never }[keyof ParameterValues];
type FlagKey = { [K in keyof ParameterValues]: ParameterValues[K] extends boolean ? K : never }[keyof ParameterValues];
type Cell = { label: string } & ({ key: NumKey; money?: boolean } | { key: FlagKey; flag: true });

/** DİA PER3001 "Tanımlama": üç sütun, aynı sıra */
const COLUMNS: Cell[][] = [
  [
    { key: "dailyWorkHours", label: "Günlük Çalışma Saati" },
    { key: "monthDays", label: "Ay Gün Sayısı" },
    { key: "overtimeLimitHours", label: "Fazla Mesai Limiti (Saat)" },
    { key: "hazardClass", label: "Firma Tehlike Derecesi" },
    { key: "minimumWageH1", label: "Asgari Ücret (Ocak-Haziran)", money: true },
    { key: "minimumWageH2", label: "Asgari Ücret (Temmuz-Aralık)", money: true },
    { key: "minimumWageUnder16", label: "16 Yaşından Küçükler İçin A.Ü.", money: true },
    { key: "stampTaxRate", label: "Damga Vergisi Oranı" },
    { key: "employerPaidSickDays", label: "İşv. Ödeyeceği Rapor Gün" },
  ],
  [
    { key: "sgkCeilingH1", label: "SSK Tavan (Ocak-Haziran)", money: true },
    { key: "severanceCeilingH1", label: "Kıdem Tazminatı Tavanı (Ocak-Haziran)", money: true },
    { key: "holidayOvertimeFactor", label: "Resmi Tatil Mesaisi = Günlük Kazanç X" },
    { key: "weekendOvertimeFactor", label: "Hafta Sonu Mesaisi = Saatlik Kazanç X" },
    { key: "nightOvertimeFactor", label: "Gece Mesaisi = Saatlik Kazanç X" },
    { key: "overtime1Factor", label: "Fazla Mesai 1 = Saatlik Kazanç X" },
    { key: "argeMinimumWageMultiple", label: "Arge Brüt 7555 Sy. Kanun As.Üct.İst. Katı" },
    { key: "holidayOvertimeAddsToOvertime", label: "Resmi tatil mesaisi fazlamesaiye eklensin mi?", flag: true },
    { key: "shortTermRateFromBranch", label: "Kısa vadeli SK oranı şube tanımından alınsın mı?", flag: true },
  ],
  [
    { key: "sgkCeilingH2", label: "SSK Tavan (Temmuz-Aralık)", money: true },
    { key: "severanceCeilingH2", label: "Kıdem Tazminatı Tavanı (Temmuz-Aralık)", money: true },
    { key: "besRate", label: "BES Kesinti Oranı" },
    { key: "yearlyOvertimeLimitHours", label: "Yıllık Fazla Mesai Limiti (Saat)" },
    { key: "overtimeBy4691", label: "Fazla Mesai 4691'e Göre Hesaplansın", flag: true },
    { key: "overtime2Factor", label: "Fazla Mesai 2 = Saatlik Kazanç X" },
    { key: "weekendAddsToOvertime", label: "Hafta Sonu Mesaisi Fazla Mesaiye Eklensin mi?", flag: true },
    { key: "nightAddsToOvertime", label: "Gece Mesaisi Fazla Mesaiye Eklensin mi?", flag: true },
    { key: "minimumWageExemptionByArgeDays", label: "Asgari Ücret İstisnasını Arge Gününe Oranla", flag: true },
  ],
];

const INSURANCE_COLUMNS: [keyof Omit<InsuranceRow, "group">, string][] = [
  ["employeeUnemployment", "İşç. İşsizlik"],
  ["employerUnemployment", "İşv. İşsizlik"],
  ["shortTerm", "Kısa Vadeli"],
  ["longTermEmployer", "Uzun Vadeli (İşveren)"],
  ["longTermEmployee", "Uzun Vadeli (İşçi)"],
  ["longTermState", "U.V.S.K Devlet"],
  ["gssEmployer", "G.S.S (İşveren)"],
  ["gssEmployee", "G.S.S (İşçi)"],
  ["gssState", "G.S.S Devlet"],
  ["stateIncentive", "+ Devlet Teşvik"],
];

const ALLOWANCES: { title: string; fields: [keyof AllowanceValues, string, boolean?][] }[] = [
  {
    title: "Asgari Geçim İndirimi",
    fields: [
      ["agiSelf", "Kendisi İçin %"],
      ["agiSpouse", "Eşi İçin %"],
      ["agiFirstTwoChildren", "İlk 2 Çocuk İçin %"],
      ["agiThirdChild", "3.Çocuk"],
      ["agiFourthChild", "4.Çocuk"],
    ],
  },
  {
    title: "Sakatlık İndirim Tutarları",
    fields: [
      ["disability1", "1.Derece Sakatlık İnd.(%80)", true],
      ["disability2", "2.Derece Sakatlık İnd.(%60)", true],
      ["disability3", "3.Derece Sakatlık İnd.(%40)", true],
    ],
  },
  { title: "Eğitim Tazminatı", fields: [["educationAllowanceCeiling", "Tavan"]] },
  {
    title: "Engelli Çalıştırma (İş K. md. 30)",
    fields: [
      ["disabledQuotaPercent", "Kontenjan Oranı %", true],
      ["disabledQuotaThreshold", "Zorunlu Olduğu İşçi Sayısı (aynı il)", true],
      ["disabledPenalty", "Eksik Kişi Başı Aylık İdari Para Cezası", true],
    ],
  },
];

const SOCIAL: [keyof SocialValues, string, string?][][] = [
  [
    ["mealSgkDaily", "Yemek Parası SSK Muafiyet Tutarı (Günlük)", "(Fiilen Çalışılan Gün; Nakit ve Kart)"],
    ["childSgkMonthly", "Çocuk Zammı SSK Muafiyet Tutarı (1 Çck / Aylık)", "(2 Çocuğa Kadar İstisna Uygulanır)"],
    ["familySgkMonthly", "Aile Zammı SSK Muafiyet Tutarı (Aylık)"],
    ["besGvPercent", "Bireysel Emeklilik GV Muafiyet Oranı %"],
    ["lifeInsuranceGvPercent", "Özel Hayat Sigortası GV Muafiyet Oranı %"],
    ["healthInsuranceGvPercent", "Özel Sağlık Sigortası GV Muafiyet Oranı %"],
  ],
  [
    ["mealGvDaily", "Yemek Parası GV Muafiyet Tutarı (Günlük)", "(KDV Hariç; Kartla Ödemede KDV Dahil %10 Fazlası)"],
    ["mealDvDaily", "Yemek Parası DV Muafiyet Tutarı (Günlük)"],
    ["childGvUnderSix", "Çocuk Zammı GV Muafiyet Tutarı (0-6 Yaş/Aylık)", "(Yaş Özlük Bilgisindeki Doğum Tarihinden; 2 Çocuğa Kadar)"],
    ["childGvMonthly", "Çocuk Zammı GV Muafiyet Tutarı (1 Çck/Aylık)", "(6 Yaş Üstü; Doğum Tarihi Yoksa Bu Uygulanır)"],
    ["kresGvMonthly", "Kreş Yardımı GV Muafiyet Tutarı (1 Çck/Aylık)", "(Bedel Doğrudan Kreşe Ödenirse; SGK'ya Tabi Değil)"],
    ["familyGvMonthly", "Aile Zammı GV Muafiyet Tutarı (Aylık)", "(Sadece Kamu Çalışanları İçin)"],
    ["employerHealthInsuranceGvPercent", "İşv Özel Sağlık Sig. GV Muafiyet Oranı"],
  ],
];

const TABS = ["Gelir Vergisi Dilimleri", "Sigorta Matrah ve Oranları", "İhbar Tazminat Süreleri", "AGİ, Sakatlık İnd, Engelli, Eğitim Tazm.", "Sosyal Yardım Parametreleri"];

const DISABLED_DEFAULTS = { disabledQuotaPercent: "3", disabledQuotaThreshold: "50", disabledPenalty: "37748" };
const SOCIAL_DEFAULTS = { kresGvMonthly: "16515" };

function fromSet(set: ParameterSet, copy: boolean, year?: number): Form {
  return {
    year: year ?? set.year,
    companyId: set.companyId,
    workplaceId: set.workplaceId,
    department: set.department,
    description: copy ? (year && year !== set.year ? set.description.replace(String(set.year), String(year)) : `${set.description} (kopya)`) : set.description,
    isActive: true,
    values: set.values,
    incomeTax: set.incomeTax,
    insurance: (Object.keys(INSURANCE_GROUP_LABELS) as (keyof typeof INSURANCE_GROUP_LABELS)[]).map(
      (group) =>
        set.insurance.find((r) => r.group === group) ?? {
          group,
          employeeUnemployment: null,
          employerUnemployment: null,
          shortTerm: null,
          longTermEmployer: null,
          longTermEmployee: null,
          longTermState: null,
          gssEmployer: null,
          gssEmployee: null,
          gssState: null,
          stateIncentive: null,
        },
    ),
    notice: set.notice,
    allowances: { ...DISABLED_DEFAULTS, ...set.allowances },
    social: { ...SOCIAL_DEFAULTS, ...set.social },
  };
}

/** Personel Parametresi (DİA PER3001): Ekle / Değiştir / İncele */
export function ParametreScreen() {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const search = useSearchParams();
  const id = params.id && params.id !== "yeni" ? Number(params.id) : null;
  const copyId = search.get("kopya") ? Number(search.get("kopya")) : null;
  const copyYear = search.get("yil") ? Number(search.get("yil")) : undefined;
  const readOnly = search.get("incele") === "1";

  const [form, setForm] = useState<Form | null>(null);
  const [row, setRow] = useState<ParameterSet | null>(null);
  const [lists, setLists] = useState<ParameterListData | null>(null);
  const [tab, setTab] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchParameterSets({ companyId: "all", status: "all" })
      .then((data) => {
        setLists(data);
        const source = id ?? copyId;
        if (source) {
          return fetchParameterSet(source).then((set) => {
            if (id) setRow(set);
            setForm(fromSet(set, !id, copyYear));
          });
        }
        // Yeni: en son yılın GENEL tanımından başlanır (yalnız değişenler düzeltilir)
        const latest = [...data.rows].filter((r) => r.companyId === null && r.workplaceId === null && !r.department).sort((a, b) => b.year - a.year)[0];
        if (!latest) throw new Error("Başlangıç için GENEL tanım bulunamadı.");
        setForm({ ...fromSet(latest, true, latest.year + 1), description: `GENEL ${latest.year + 1}` });
      })
      .catch((err) => setError(errorText(err, "Parametre bulunamadı.")));
  }, [id, copyId, copyYear]);

  const workplaces = useMemo(
    () => (lists?.workplaces ?? []).filter((w) => !form || form.companyId === null || w.companyId === form.companyId),
    [lists, form],
  );

  if (!form) {
    return <div className="p-6 text-sm text-muted-foreground">{error ? <Notice tone="error">{error}</Notice> : "Yükleniyor…"}</div>;
  }

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const setValue = (key: keyof ParameterValues, value: string | boolean) => set({ values: { ...form.values, [key]: value } as ParameterValues });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form || readOnly) return;
    if (!form.description.trim()) return setError("Açıklama girin.");
    setBusy(true);
    setError(null);
    try {
      if (id) await updateParameterSet(id, form);
      else await createParameterSet(form);
      router.push("/bordrolama/parametreler");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const label = "shrink-0 text-left text-[13px] leading-tight md:text-right";
  const tabBody = (index: number): ReactNode => {
    if (index === 0) {
      return (
        <div className="overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="w-8" />
              <th className="px-1 py-1 font-medium">Açıklama</th>
              <th className="px-1 py-1 text-right font-medium">Alt Sınır</th>
              <th className="px-1 py-1 text-right font-medium">Üst Sınır</th>
              <th className="px-1 py-1 text-right font-medium">Vergi Oranı %</th>
            </tr>
          </thead>
          <tbody>
            {form.incomeTax.map((r, i) => {
              const update = (patch: Partial<typeof r>) => set({ incomeTax: form.incomeTax.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <tr key={i}>
                  <td>
                    <button type="button" className="px-2 text-muted-foreground hover:text-destructive disabled:opacity-40" aria-label="Satırı sil" disabled={readOnly} onClick={() => set({ incomeTax: form.incomeTax.filter((_, j) => j !== i) })}>
                      ×
                    </button>
                  </td>
                  <td className="p-0.5"><Input className="h-7 w-40" value={r.label} disabled={readOnly} onChange={(e) => update({ label: e.target.value })} aria-label="Dilim açıklaması" /></td>
                  <td className="p-0.5"><NumField className="w-36" money label="Alt sınır" value={r.from} disabled={readOnly} onChange={(v) => update({ from: v ?? "0" })} /></td>
                  <td className="p-0.5"><NumField className="w-36" money nullable label="Üst sınır" value={r.to} disabled={readOnly} onChange={(v) => update({ to: v })} /></td>
                  <td className="p-0.5"><NumField className="w-24" label="Vergi oranı" value={r.rate} disabled={readOnly} onChange={(v) => update({ rate: v ?? "0" })} /></td>
                </tr>
              );
            })}
          </tbody>
          {!readOnly && (
            <tfoot>
              <tr>
                <td colSpan={5} className="pt-1">
                  <Button type="button" size="sm" variant="outline" onClick={() => set({ incomeTax: [...form.incomeTax, { label: `${form.incomeTax.length + 1}.Grup`, from: form.incomeTax.at(-1)?.to ?? "0", to: null, rate: "0" }] })}>
                    <Plus aria-hidden />
                    Dilim ekle
                  </Button>
                  <span className="ml-3 text-xs text-muted-foreground">Son dilimin üst sınırı boş bırakılır.</span>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        </div>
      );
    }
    if (index === 1) {
      return (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-1 py-1 font-medium">Sigorta Grubu</th>
                  {INSURANCE_COLUMNS.map(([key, text]) => (
                    <th key={key} className="px-1 py-1 text-right font-medium whitespace-nowrap">{text}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {form.insurance.map((r, i) => (
                  <tr key={r.group} className="border-b border-border/50">
                    <td className="px-1 whitespace-nowrap">
                      {INSURANCE_GROUP_LABELS[r.group]}
                      {(r.group === "SIGORTALI" || r.group === "EMEKLI") && <Used />}
                    </td>
                    {INSURANCE_COLUMNS.map(([key, text]) => (
                      <td key={key} className="p-0.5">
                        <NumField
                          className="w-20"
                          nullable
                          label={`${INSURANCE_GROUP_LABELS[r.group]} ${text}`}
                          value={r[key]}
                          disabled={readOnly}
                          onChange={(v) => set({ insurance: form.insurance.map((x, j) => (j === i ? { ...x, [key]: v } : x)) })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span>Hazine İndirimi (5510 md. 81/ı) %</span>
            <Used />
            <span className="ml-2">Genel</span>
            <NumField className="w-20" label="Hazine indirimi" value={form.values.treasuryDiscountRate} disabled={readOnly} onChange={(v) => setValue("treasuryDiscountRate", v ?? "0")} />
            <span className="ml-2">İmalat (NACE C)</span>
            <NumField className="w-20" label="Hazine indirimi imalat" value={form.values.treasuryDiscountRateManufacturing} disabled={readOnly} onChange={(v) => setValue("treasuryDiscountRateManufacturing", v ?? "0")} />
          </div>
          <p className="text-xs text-muted-foreground">
            Oranlar yüzde. Sigortalı: işçi payı = Uzun Vadeli (İşçi) + G.S.S (İşçi), işveren payı = Kısa Vadeli + Uzun Vadeli (İşveren) + G.S.S (İşveren). Emekli (SGDP): G.S.S sütunlarına SGDP payları yazılır, işverene kısa vadeli eklenir.
          </p>
        </div>
      );
    }
    if (index === 2) {
      return (
        <div className="overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="w-8" />
              <th className="px-1 py-1 text-right font-medium">Başlama Ayı</th>
              <th className="px-1 py-1 text-right font-medium">Bitiş Ayı</th>
              <th className="px-1 py-1 text-right font-medium">İhbar Süresi (Gün)</th>
            </tr>
          </thead>
          <tbody>
            {form.notice.map((r, i) => {
              const update = (patch: Partial<typeof r>) => set({ notice: form.notice.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              const int = (key: "fromMonth" | "toMonth" | "days", text: string) => (
                <Input className="h-7 w-28 text-right tabular-nums" inputMode="numeric" aria-label={text} disabled={readOnly} value={String(r[key])} onChange={(e) => update({ [key]: Number(e.target.value.replace(/\D/g, "") || "0") })} />
              );
              return (
                <tr key={i}>
                  <td>
                    <button type="button" className="px-2 text-muted-foreground hover:text-destructive disabled:opacity-40" aria-label="Satırı sil" disabled={readOnly} onClick={() => set({ notice: form.notice.filter((_, j) => j !== i) })}>
                      ×
                    </button>
                  </td>
                  <td className="p-0.5">{int("fromMonth", "Başlama ayı")}</td>
                  <td className="p-0.5">{int("toMonth", "Bitiş ayı")}</td>
                  <td className="p-0.5">{int("days", "İhbar süresi (gün)")}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} className="pt-1 text-xs text-muted-foreground">
                {!readOnly && (
                  <Button type="button" size="sm" variant="outline" className="mr-3" onClick={() => set({ notice: [...form.notice, { fromMonth: form.notice.at(-1)?.toMonth ?? 0, toMonth: 9999, days: 0 }] })}>
                    <Plus aria-hidden />
                    Satır ekle
                  </Button>
                )}
                Hizmet süresi (ay) Başlama Ayı ile Bitiş Ayı arasındaysa (başlama dahil, bitiş hariç) o kadar gün ihbar verilir. Kıdem-İhbar Fişleri bu tabloyu kullanır.
              </td>
            </tr>
          </tfoot>
        </table>
        </div>
      );
    }
    if (index === 3) {
      return (
        <div className="flex flex-col gap-3">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {ALLOWANCES.map((box) => (
            <fieldset key={box.title} className="flex flex-col gap-1.5 rounded-md border border-border p-3">
              <legend className="px-1 text-[13px]">{box.title}</legend>
              {box.fields.map(([key, text, used]) => (
                <div key={key} className="grid grid-cols-[1fr_9rem] items-center gap-1">
                  <span className={label}>
                    {text}
                    {used && <Used />}
                  </span>
                  <NumField label={text} money={key === "disabledPenalty"} value={form.allowances[key] ?? ""} disabled={readOnly} onChange={(v) => set({ allowances: { ...form.allowances, [key]: v ?? "0" } })} />
                </div>
              ))}
            </fieldset>
          ))}
        </div>
        {form.companyId === null && !form.workplaceId && !form.department && <EngelliDurumu />}
        </div>
      );
    }
    return (
      <div className="grid gap-x-6 gap-y-1.5 md:grid-cols-2">
        {SOCIAL.map((column, c) => (
          <div key={c} className="flex flex-col gap-1.5">
            {column.map(([key, text, note]) => (
              <div key={key} className="flex flex-col">
                <div className="grid grid-cols-[1fr_9rem] items-center gap-1">
                  <span className={label}>
                    {text}
                    {USED_SOCIAL.has(key) && <Used />}
                  </span>
                  <NumField label={text} value={form.social[key] ?? ""} disabled={readOnly} onChange={(v) => set({ social: { ...form.social, [key]: v ?? "0" } })} />
                </div>
                {note && <span className="text-xs italic text-muted-foreground md:pr-36 md:text-right">{note}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  };

  return (
    <form onSubmit={submit} className="flex min-h-full flex-1 flex-col gap-2">
      <PayrollHeader
        back={{ href: "/bordrolama/parametreler", label: "Personel Parametre Listesi" }}
        title="Personel Parametresi"
        description={readOnly ? "İnceleme: tanım değiştirilemez." : "Yeşil noktalı alanlar Kokpit hesabında kullanılıyor; diğerleri saklanır, puantaj ve bordroya bağlandıkça kullanılır."}
      />

      <div className="flex flex-col gap-2">
        <label className="flex items-center gap-2 text-sm">
          <span>Firma</span>
          <select
            className={cn(selectClass, "h-8 min-w-0 flex-1 sm:w-64 sm:flex-none")}
            value={form.companyId ?? ""}
            disabled={readOnly}
            onChange={(e) => set({ companyId: e.target.value ? Number(e.target.value) : null, workplaceId: null })}
          >
            <option value="">GENEL</option>
            {(lists?.companies ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>

        <fieldset className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 px-3 pt-1 pb-2" disabled={readOnly}>
          <legend className="px-1 text-sm">Parametre Bilgisi</legend>
          <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 text-[13px] lg:flex lg:flex-wrap">
            <span className="lg:w-20 lg:text-right">Açıklama</span>
            <Input className="h-7 min-w-0 lg:min-w-64 lg:flex-1" value={form.description} maxLength={200} onChange={(e) => set({ description: e.target.value })} aria-label="Açıklama" />
            <span>Yıl</span>
            <Input className="h-7 w-20 text-right tabular-nums" inputMode="numeric" value={String(form.year)} onChange={(e) => set({ year: Number(e.target.value.replace(/\D/g, "").slice(0, 4) || "0") })} aria-label="Yıl" />
            <span>Geçerli Şube</span>
            <select className={cn(selectClass, "h-7 min-w-0 lg:w-56")} value={form.workplaceId ?? ""} onChange={(e) => set({ workplaceId: e.target.value ? Number(e.target.value) : null })} aria-label="Geçerli Şube">
              <option value="">Tüm Şubeler</option>
              {workplaces.map((w) => (
                <option key={w.id} value={w.id}>{w.label}</option>
              ))}
            </select>
            <span>Aktif Parametre Olsun</span>
            <select className={cn(selectClass, "h-7 w-24")} value={form.isActive ? "1" : "0"} onChange={(e) => set({ isActive: e.target.value === "1" })} aria-label="Aktif Parametre Olsun">
              <option value="1">Aktif</option>
              <option value="0">Pasif</option>
            </select>
          </div>
          <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-2 text-[13px] lg:flex">
            <span className="lg:w-20 lg:text-right">Departman</span>
            <Input className="h-7 min-w-0 lg:min-w-64 lg:flex-1" list="parametre-departmanlar" placeholder="Tüm departmanlar" value={form.department ?? ""} maxLength={60} onChange={(e) => set({ department: e.target.value || null })} aria-label="Departman" />
            <datalist id="parametre-departmanlar">
              {(lists?.departments ?? []).map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </div>
        </fieldset>

        <fieldset className="rounded-lg border border-border bg-muted/30 px-3 pt-1 pb-2" disabled={readOnly}>
          <legend className="px-1 text-sm">Tanımlama</legend>
          <div className="grid gap-x-4 gap-y-1 xl:grid-cols-3">
            {COLUMNS.map((column, c) => (
              <div key={c} className="flex flex-col gap-1">
                {column.map((cell) => (
                  <div key={cell.key} className="grid grid-cols-[1fr_8.5rem] items-center gap-1">
                    <span className={label}>
                      {cell.label}
                      {USED.has(cell.key) && <Used />}
                    </span>
                    {"flag" in cell ? (
                      <select
                        className={cn(selectClass, "h-7")}
                        value={form.values[cell.key] ? "1" : "0"}
                        onChange={(e) => setValue(cell.key, e.target.value === "1")}
                        aria-label={cell.label}
                      >
                        <option value="1">Evet</option>
                        <option value="0">Hayır</option>
                      </select>
                    ) : (
                      <NumField label={cell.label} money={cell.money} value={form.values[cell.key]} onChange={(v) => setValue(cell.key, v ?? "0")} />
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </fieldset>

        <div className="rounded-lg border border-border bg-card">
          <div className="flex overflow-x-auto border-b border-border text-[13px] md:flex-wrap" role="tablist">
            {TABS.map((title, index) => (
              <button
                key={title}
                type="button"
                role="tab"
                aria-selected={tab === index}
                onClick={() => setTab(index)}
                className={cn("shrink-0 border-r border-border px-3 py-1.5 whitespace-nowrap", tab === index ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/50")}
              >
                <span className="underline">{index + 1}</span> {title}
                <Used />
              </button>
            ))}
          </div>
          <div className="min-h-56 p-2 md:p-3">{tabBody(tab)}</div>
        </div>

        {error && <Notice tone="error">{error}</Notice>}
        {row && (
          <p className="text-xs text-muted-foreground">
            Ekleyen: {row.createdBy ?? "—"} · Son değiştiren: {row.updatedBy ?? "—"} · {new Date(row.updatedAt).toLocaleString("tr-TR")}
          </p>
        )}
      </div>

      <PayrollActionBar>
        {!readOnly && (
          <Button type="submit" disabled={busy}>
            <Save aria-hidden />
            Kaydet
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={() => router.push("/bordrolama/parametreler")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
    </form>
  );
}
