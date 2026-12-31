"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { MoreHorizontal, Plus, Save, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ADJUSTMENT_KIND_LABELS,
  createRecurring,
  deleteRecurring,
  fetchPersonnelCard,
  formatAmount,
  MONTH_NAMES,
  PAYMENT_METHOD_LABELS,
  parseAmount,
  saveWageCard,
  savePersonnelCard,
  type AdjustmentKind,
  type ListItem,
  type PaymentMethod,
  type PersonnelCardData,
  type PersonnelCardFields,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { MenuButton } from "./menu-button";
import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

/* ------------------------------------------------------------------------ */
/* Seçenek listeleri                                                          */
/* ------------------------------------------------------------------------ */

const INSURANCE_GROUPS: [string, string][] = [
  ["SIGORTALI", "Sigortalı"],
  ["EMEKLI", "Emekli (SGDP)"],
  ["CIRAK", "Çırak (MESEM)"],
  ["STAJYER", "Stajyer (3308)"],
  ["YABANCI", "Yabancı"],
  ["KISMI", "Kısmi süreli"],
];

const MILITARY = ["Yapıldı", "Muaf", "Tecilli", "Yapılmadı", "Yükümlü değil"];
const EDUCATION = ["Bilinmeyen", "Okur-yazar değil", "İlkokul", "Ortaokul", "Lise", "Ön lisans", "Yüksek O. veya Fakülte", "Yüksek lisans", "Doktora"];

/** SGK işten ayrılış nedenleri */
const EXIT_REASONS: [string, string][] = [
  ["01", "Deneme süreli iş sözleşmesinin işverence feshi"],
  ["02", "Deneme süreli iş sözleşmesinin işçi tarafından feshi"],
  ["03", "Belirsiz süreli iş sözleşmesinin işçi tarafından feshi (istifa)"],
  ["04", "Belirsiz süreli iş sözleşmesinin işveren tarafından haklı sebep bildirilmeden feshi"],
  ["05", "Belirli süreli iş sözleşmesinin sona ermesi"],
  ["08", "Emeklilik (yaşlılık) veya toptan ödeme"],
  ["09", "Malulen emeklilik"],
  ["10", "Ölüm"],
  ["11", "İş kazası sonucu ölüm"],
  ["12", "Askerlik"],
  ["13", "Kadın işçinin evlenmesi"],
  ["14", "Emeklilik için yaş dışındaki şartların tamamlanması"],
  ["15", "Toplu işçi çıkarma"],
  ["16", "Aynı işverene ait diğer işyerine nakil"],
  ["17", "İşyerinin kapanması"],
  ["18", "İşin sona ermesi"],
  ["22", "Diğer nedenler"],
  ["23", "İşçi tarafından zorunlu nedenle fesih"],
  ["24", "İşçi tarafından sağlık nedeniyle fesih"],
  ["25", "İşçi tarafından işverenin ahlak ve iyi niyet kurallarına aykırı davranışı nedeniyle fesih"],
  ["26", "Disiplin kurulu kararı ile fesih"],
  ["27", "İşveren tarafından zorunlu nedenlerle ve tutukluluk nedeniyle fesih"],
  ["28", "İşveren tarafından sağlık nedeniyle fesih"],
  ["32", "4046 sayılı Kanun 21. madde (özelleştirme) nedeniyle fesih"],
  ["34", "İşyerinin devri, işin veya işyerinin niteliğinin değişmesi nedeniyle fesih"],
  ["42", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-a)"],
  ["43", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-b)"],
  ["44", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-c)"],
  ["45", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-d)"],
  ["46", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-e)"],
  ["47", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-f)"],
  ["48", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-g)"],
  ["49", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-h)"],
  ["50", "İşveren tarafından ahlak ve iyi niyet kurallarına aykırılık (25/II-ı)"],
];

const DISABILITY = ["Sağlam", "1. derece (%80+)", "2. derece (%60–79)", "3. derece (%40–59)"];

/** Çalışma gücü kaybı oranından engellilik derecesi (GVK md. 31) */
const degreeOfRate = (rate: number) => (rate >= 80 ? 1 : rate >= 60 ? 2 : rate >= 40 ? 3 : 0);

const GENDER = { FEMALE: "Kadın", MALE: "Erkek" } as const;
const MARITAL = { SINGLE: "Bekar", MARRIED: "Evli" } as const;
const BLOOD: Record<string, string> = {
  A_POS: "A Rh+", A_NEG: "A Rh−", B_POS: "B Rh+", B_NEG: "B Rh−", AB_POS: "AB Rh+", AB_NEG: "AB Rh−", O_POS: "0 Rh+", O_NEG: "0 Rh−",
};
const WORK_TYPE: Record<string, string> = { FULL_TIME: "Tam zamanlı", PART_TIME: "Yarı zamanlı", CONSULTANT: "Danışman" };
const WORK_LOCATION: Record<string, string> = { OFFICE: "Tam ofis", REMOTE: "Home office", HYBRID: "Hibrit", FIELD: "Tam saha" };

const dateText = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("tr-TR") : "");

/* ------------------------------------------------------------------------ */
/* Form parçaları (DİA düzeni: etiket solda, alan sağda)                     */
/* ------------------------------------------------------------------------ */

/** Bugün itibarıyla 6 yaşını doldurmamış çocuk sayısı (bordroda her ayın başına göre hesaplanır) */
function underSixCount(children: { birthDate: string | null }[]) {
  const limit = new Date();
  limit.setFullYear(limit.getFullYear() - 6);
  return children.filter((c) => c.birthDate && new Date(c.birthDate) > limit).length;
}

function Row({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid grid-cols-[10.5rem_minmax(0,1fr)] items-center gap-2 text-sm", className)}>
      <span className="text-right text-[13px] text-slate-700 dark:text-slate-300">{label}</span>
      <span className="flex min-w-0 items-center gap-2">{children}</span>
    </label>
  );
}

function Text({ value, onChange, placeholder, maxLength = 120 }: { value: string | null; onChange: (value: string | null) => void; placeholder?: string; maxLength?: number }) {
  return (
    <Input
      value={value ?? ""}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => onChange(e.target.value || null)}
      className="h-8 min-w-0 flex-1"
    />
  );
}

function DateBox({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  return <Input type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className="h-8 min-w-0 flex-1" />;
}

function Select({ value, onChange, options, empty }: { value: string | null; onChange: (value: string | null) => void; options: [string, string][]; empty?: string }) {
  return (
    <select className={cn(selectClass, "min-w-0 flex-1")} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  );
}

function YesNo({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  return (
    <select className={cn(selectClass, "min-w-0 flex-1")} value={value ? "1" : "0"} onChange={(e) => onChange(e.target.value === "1")}>
      <option value="1">Evet</option>
      <option value="0">Hayır</option>
    </select>
  );
}

function ReadOnly({ value, hint }: { value: ReactNode; hint?: string }) {
  return (
    <span title={hint} className="flex h-8 min-w-0 flex-1 items-center truncate rounded-lg border border-input bg-muted/50 px-2.5 text-sm">
      {value || <span className="text-muted-foreground">—</span>}
    </span>
  );
}

/** H, İ sekmeleri ve benzeri satır listeleri */
function ListEditor({
  columns,
  rows,
  onChange,
  emptyText,
}: {
  columns: { key: string; label: string; type?: "date" }[];
  rows: ListItem[];
  onChange: (rows: ListItem[]) => void;
  emptyText: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            {columns.map((column) => <th key={column.key} className="py-1 pr-2 text-left font-medium">{column.label}</th>)}
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={columns.length + 1} className="py-6 text-center text-muted-foreground">{emptyText}</td></tr>
          ) : (
            rows.map((row, index) => (
              <tr key={index} className="border-t border-border/50">
                {columns.map((column) => (
                  <td key={column.key} className="py-1 pr-2">
                    <Input
                      type={column.type ?? "text"}
                      aria-label={column.label}
                      value={row[column.key] ?? ""}
                      maxLength={200}
                      onChange={(e) => onChange(rows.map((item, i) => (i === index ? { ...item, [column.key]: e.target.value } : item)))}
                      className="h-8"
                    />
                  </td>
                ))}
                <td className="py-1 text-right">
                  <Button type="button" variant="ghost" size="icon" aria-label="Satırı sil" onClick={() => onChange(rows.filter((_, i) => i !== index))}>
                    <Trash2 className="size-4" />
                  </Button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      <div>
        <Button type="button" variant="outline" onClick={() => onChange([...rows, {}])}>
          <Plus aria-hidden /> Satır ekle
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Ücret (B sekmesi)                                                          */
/* ------------------------------------------------------------------------ */

type WageForm = {
  method: PaymentMethod;
  amount: string;
  bes: boolean;
  disability: number;
  discount: "NONE" | "STANDARD" | "MANUFACTURING";
  opening: string;
  openingYear: number;
  openingMonth: number;
  note: string;
  active: boolean;
};

function wageFrom(data: PersonnelCardData): WageForm {
  const w = data.wageCard;
  return {
    method: w?.paymentMethod ?? "GROSS",
    amount: w ? formatAmount(w.paymentMethod === "NET" ? (w.monthlyNet ?? "0") : w.monthlyGross) : "",
    bes: w?.besEnrolled ?? false,
    disability: w?.disabilityDegree ?? 0,
    discount: w?.treasuryDiscount ?? "STANDARD",
    opening: w && Number(w.openingTaxBase) > 0 ? formatAmount(w.openingTaxBase) : "",
    openingYear: w?.openingYear ?? new Date().getFullYear(),
    openingMonth: w?.openingMonth ?? Math.max(1, new Date().getMonth()),
    note: w?.note ?? "",
    active: w?.isActive ?? true,
  };
}

/* ------------------------------------------------------------------------ */
/* Ekran                                                                      */
/* ------------------------------------------------------------------------ */

type Tab = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I";

const TABS: { key: Tab; letter: string; label: string }[] = [
  { key: "A", letter: "A", label: "Genel Bilgiler" },
  { key: "B", letter: "B", label: "Çalışma Bilgileri" },
  { key: "C", letter: "C", label: "Kimlik Bilgileri" },
  { key: "D", letter: "D", label: "SGK İşe Giriş - Çıkış" },
  { key: "E", letter: "E", label: "Diğer Bilgiler" },
  { key: "F", letter: "F", label: "Sabit Kazanç-Kesintiler" },
  { key: "G", letter: "G", label: "Jandarma KBS" },
  { key: "H", letter: "H", label: "Eğitim Bilgileri" },
  { key: "I", letter: "İ", label: "Deneyim Bilgileri" },
];

/** Personel Kartı (DİA PER1001): Toplu Puantaj Girişi'nde çift tıklayınca açılır */
export function PersonelKartiScreen() {
  const [confirmDialog, ask] = useConfirm();
  const params = useParams<{ userId: string }>();
  const router = useRouter();
  const userId = Number(params.userId);
  const [data, setData] = useState<PersonnelCardData | null>(null);
  const [form, setForm] = useState<PersonnelCardFields | null>(null);
  const [wage, setWage] = useState<WageForm | null>(null);
  const [wageDirty, setWageDirty] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>("A");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((next: PersonnelCardData) => {
    setData(next);
    const fields: PersonnelCardFields & { updatedAt?: string | null } = { ...next.card };
    delete fields.updatedAt;
    setForm(fields);
    setWage(wageFrom(next));
    setDirty(false);
    setWageDirty(false);
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await fetchPersonnelCard(userId));
      setError(null);
    } catch (err) {
      setError(errorText(err, "Personel kartı açılamadı."));
    }
  }, [userId, apply]);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("sekme")?.toUpperCase();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (requested && TABS.some((item) => item.key === requested)) setTab(requested as Tab);
    void load();
  }, [load]);

  if (error && !data) {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="error">{error}</Notice>
        <Link href="/bordrolama/toplu-puantaj" className="text-sm underline">Toplu Puantaj Girişi&apos;ne dön</Link>
      </div>
    );
  }
  if (!data || !form || !wage) return <p className="p-6 text-sm text-muted-foreground">Yükleniyor…</p>;

  const p = data.person;
  const pr = data.profile;
  const set = <K extends keyof PersonnelCardFields>(key: K) => (value: PersonnelCardFields[K]) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
    setDirty(true);
  };
  const setW = (patch: Partial<WageForm>) => {
    setWage((current) => (current ? { ...current, ...patch } : current));
    setWageDirty(true);
  };

  async function save(next: "stay" | "back") {
    if (!form || !wage) return;
    setBusy(true);
    setError(null);
    try {
      if (wageDirty) {
        const amount = parseAmount(wage.amount);
        const opening = wage.opening.trim() ? parseAmount(wage.opening) : "0";
        if (!amount || Number(amount) <= 0) throw new Error(`B sekmesi: aylık ${wage.method === "NET" ? "net" : "brüt"} ücreti yazın.`);
        if (!opening) throw new Error("B sekmesi: devreden matrah geçerli bir tutar olmalı.");
        await saveWageCard(userId, {
          paymentMethod: wage.method,
          monthlyGross: wage.method === "GROSS" ? amount : (data?.wageCard?.monthlyGross ?? "0"),
          monthlyNet: wage.method === "NET" ? amount : null,
          besEnrolled: wage.bes,
          disabilityDegree: wage.disability,
          treasuryDiscount: wage.discount,
          openingTaxBase: opening,
          openingYear: Number(opening) > 0 ? wage.openingYear : null,
          openingMonth: Number(opening) > 0 ? wage.openingMonth : null,
          note: wage.note.trim() || null,
          isActive: wage.active,
        });
      }
      const saved = await savePersonnelCard(userId, form);
      if (next === "back") router.push("/bordrolama/toplu-puantaj");
      else {
        apply(saved);
        setNotice("Personel kartı kaydedildi.");
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const go = async (id: number | null) => {
    if (!id) return;
    if ((dirty || wageDirty) && !(await ask({ title: "Kaydedilmemiş değişiklikler silinsin mi?", confirmLabel: "Değişiklikleri sil", tone: "danger" }))) return;
    router.push(`/bordrolama/personel/${id}?sekme=${tab}`);
  };

  const cancel = async () => {
    if ((dirty || wageDirty) && !(await ask({ title: "Kaydedilmemiş değişiklikler silinsin mi?", confirmLabel: "Değişiklikleri sil", tone: "danger" }))) return;
    router.push("/bordrolama/toplu-puantaj");
  };

  const startDate = pr.officialStartDate ?? pr.actualStartDate;
  const left = pr.employmentStatus === "LEFT" || Boolean(pr.leaveDate);

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        back={{ href: "/bordrolama/toplu-puantaj", label: "Toplu Puantaj Girişi" }}
        title={`Personel Kartı · ${p.firstName} ${p.lastName}`}
        description={`Sicil ${p.sicilNo}${p.company ? ` · ${p.company}` : ""}${p.jobTitle ? ` · ${p.jobTitle}` : ""}`}
      />

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-3">
        {/* Firma */}
        <div className="flex items-center gap-2 text-sm">
          <span>
            <span className="underline underline-offset-2">F</span>irma
          </span>
          <span className="flex h-8 min-w-56 items-center rounded-lg border border-input bg-card px-2.5">{p.company ?? "GENEL"}</span>
        </div>

        {/* Personel kart bilgileri */}
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">Personel Kart Bilgileri</h2>
          <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Row label="Sicil No"><ReadOnly value={<span className="font-semibold">{p.sicilNo}</span>} /></Row>
            <div className="grid grid-cols-2 gap-2">
              <Row label="Yetki Kodu" className="grid-cols-[6rem_minmax(0,1fr)]"><Text value={form.authCode} onChange={set("authCode")} /></Row>
              <Row label="Şube" className="grid-cols-[4rem_minmax(0,1fr)]"><ReadOnly value={p.department ?? "MERKEZ"} /></Row>
            </div>
            <Row label="Adı"><ReadOnly value={p.firstName} hint="Ad ve soyad Kişi Kartı'ndan değiştirilir" /></Row>
            <Row label="Soyadı"><ReadOnly value={p.lastName} hint="Ad ve soyad Kişi Kartı'ndan değiştirilir" /></Row>
            <Row label="Departmanı">
              <span className="w-28 shrink-0"><Text value={form.departmentCode} onChange={set("departmentCode")} placeholder="001.01" maxLength={20} /></span>
              <ReadOnly value={p.department} />
            </Row>
            <Row label="Görevi"><ReadOnly value={p.jobTitle} hint="Görev Kişi Kartı'ndan değiştirilir" /></Row>
          </div>
        </section>

        {/* Sekmeler */}
        <div className="rounded-2xl border border-border bg-card">
          <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border px-2 pt-2">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => setTab(item.key)}
                className={cn(
                  "-mb-px shrink-0 rounded-t-lg border border-b-0 px-3 py-2 text-sm",
                  tab === item.key ? "border-border bg-card font-semibold" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="underline underline-offset-2">{item.letter}</span> {item.label}
                {item.key === "F" && data.recurring.length > 0 && (
                  <span className="ml-1.5 rounded-full bg-teal-500/15 px-1.5 text-xs">{data.recurring.length}</span>
                )}
              </button>
            ))}
          </div>

          <div className="p-4">
            {/* A Genel Bilgiler */}
            {tab === "A" && (
              <div className="grid gap-x-8 gap-y-2 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <div className="flex flex-col gap-2">
                  <div className="grid gap-2 lg:grid-cols-2">
                    <Row label="Vergi Dairesi"><Text value={form.taxOffice} onChange={set("taxOffice")} /></Row>
                    <Row label="Vergi Numarası" className="lg:grid-cols-[7.5rem_minmax(0,1fr)]">
                      <Text value={form.taxNumber} onChange={set("taxNumber")} placeholder="__________" maxLength={11} />
                    </Row>
                  </div>
                  <Row label="Mesleği"><Text value={form.profession} onChange={set("profession")} /></Row>
                  <Row label="Sigorta No">
                    <Text value={form.sgkNumber} onChange={set("sgkNumber")} placeholder="__-__-_________" maxLength={30} />
                    <span className="w-40 shrink-0">
                      <Select value={form.insuranceGroup} onChange={(v) => set("insuranceGroup")(v ?? "SIGORTALI")} options={INSURANCE_GROUPS} />
                    </span>
                  </Row>
                  <Row label="İşe Başlama Tarihi">
                    <ReadOnly value={dateText(startDate)} hint="Kişi Kartı'ndan değiştirilir" />
                    <span className="w-40 shrink-0"><ReadOnly value={left ? "Ayrıldı" : "Çalışıyor"} /></span>
                  </Row>
                  <Row label="İ.G. Bildirgesi Barkod No"><Text value={form.entryBarcode} onChange={set("entryBarcode")} maxLength={40} /></Row>
                  <Row label="İşten Ayrılış Tarihi">
                    <ReadOnly value={dateText(pr.leaveDate)} hint="Kişi Kartı'ndan değiştirilir" />
                  </Row>
                  <Row label="İ.A. Nedeni (SGK)">
                    <Select
                      value={form.exitReasonSgk}
                      onChange={set("exitReasonSgk")}
                      empty=""
                      options={EXIT_REASONS.map(([code, label]) => [code, `${code} · ${label}`])}
                    />
                  </Row>
                  <Row label="İ.A. Bildirgesi Barkod No"><Text value={form.exitBarcode} onChange={set("exitBarcode")} maxLength={40} /></Row>
                  <Row label="İ.A. Nedeni (İŞKUR)"><Text value={form.exitReasonIskur} onChange={set("exitReasonIskur")} /></Row>
                  <div className="grid gap-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
                    <Row label="Mezun Olduğu Okul"><Text value={form.school} onChange={set("school")} /></Row>
                    <Row label="Bölümü" className="grid-cols-[4rem_minmax(0,1fr)]"><Text value={form.schoolDepartment} onChange={set("schoolDepartment")} /></Row>
                    <Row label="Mezuniyet Tarihi" className="grid-cols-[7rem_minmax(0,1fr)]"><DateBox value={form.graduationDate} onChange={set("graduationDate")} /></Row>
                  </div>
                  <Row label="Grup Kodu">
                    <span className="w-36 shrink-0"><Text value={form.groupCode} onChange={set("groupCode")} maxLength={20} /></span>
                    <ReadOnly value={form.groupCode} />
                  </Row>
                  <Row label="Özel Kodu">
                    <span className="w-36 shrink-0"><Text value={form.specialCode} onChange={set("specialCode")} maxLength={20} /></span>
                    <ReadOnly value={form.specialCode} />
                  </Row>
                  <Row label="Cari Kodu"><span className="w-36 shrink-0"><Text value={form.accountCode} onChange={set("accountCode")} maxLength={20} /></span></Row>
                  <Row label="Acente Cari"><span className="w-36 shrink-0"><Text value={form.agencyAccount} onChange={set("agencyAccount")} maxLength={20} /></span></Row>
                  <label className="ml-[11rem] flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.kvkkConsent} onChange={(e) => set("kvkkConsent")(e.target.checked)} className="size-4 accent-teal-600" />
                    Kişisel Bilgilerimin Kullanılmasına İzin Veriyorum
                  </label>
                </div>

                <div className="flex flex-col gap-2">
                  <Row label="Askerlik Durumu"><Select value={form.militaryStatus} onChange={set("militaryStatus")} empty="" options={MILITARY.map((v) => [v, v])} /></Row>
                  <Row label="Öğrenim Durumu"><Select value={form.educationLevel} onChange={set("educationLevel")} empty="" options={EDUCATION.map((v) => [v, v])} /></Row>
                  <Row label="Engellilik Oranı (%)">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={form.disabilityRate ?? ""}
                      placeholder="Sağlık kurulu raporundaki oran"
                      onChange={(e) => {
                        const value = e.target.value === "" ? null : Math.max(0, Math.min(100, Math.round(Number(e.target.value))));
                        set("disabilityRate")(value);
                        // Derece orandan: ≥80 1., 60–79 2., 40–59 3.
                        if (value != null && (data.wageCard || wageDirty)) setW({ disability: degreeOfRate(value) });
                      }}
                      className="h-8 min-w-0 flex-1"
                    />
                  </Row>
                  <Row label="Sakatlık Derecesi">
                    {data.wageCard || wageDirty ? (
                      <Select
                        value={String(form.disabilityRate != null ? degreeOfRate(form.disabilityRate) : wage.disability)}
                        onChange={(v) => setW({ disability: Number(v ?? 0) })}
                        options={DISABILITY.map((label, index) => [String(index), label])}
                      />
                    ) : (
                      <ReadOnly value="Sağlam" hint="Önce B sekmesinden ücret girin" />
                    )}
                  </Row>
                  {(form.disabilityRate ?? 0) > 0 || wage.disability > 0 ? (
                    <>
                      <Row label="Rapor Tarihi"><DateBox value={form.disabilityReportDate} onChange={set("disabilityReportDate")} /></Row>
                      <Row label="Rapor Geçerlilik Sonu"><DateBox value={form.disabilityReportUntil} onChange={set("disabilityReportUntil")} /></Row>
                      <p className="ml-[11rem] text-xs text-muted-foreground">
                        Süresiz raporda boş bırakın. Süreli rapor bitince bordroda engellilik indirimi uygulanmaz. Engelli çalışanda Ücret
                        Kartı&apos;nda kanun no 14857 seçilirse SGK işveren payı teşviki de hesaplanır.
                      </p>
                    </>
                  ) : null}
                  <Row label="Engelli Yakını (bakmakla yükümlü)">
                    <Select
                      value={String(form.dependentDisabilityDegree ?? 0)}
                      onChange={(v) => set("dependentDisabilityDegree")(Number(v ?? 0))}
                      options={[["0", "Yok"], ...DISABILITY.slice(1).map((label, index) => [String(index + 1), label] as [string, string])]}
                    />
                  </Row>
                  <Row label="Engelli / Süreğen Hastalıklı Çocuk (%70+)">
                    <YesNo value={form.disabledChildCare ?? false} onChange={set("disabledChildCare")} />
                  </Row>
                  {form.disabledChildCare && (
                    <p className="ml-[11rem] text-xs text-muted-foreground">
                      Hastalık raporuyla yılda 10 güne kadar ücretli izin (İş K. ek md. 2); ebeveynlerden yalnız biri kullanır. İzin,
                      İzinler&apos;de &quot;Engelli / Süreğen Hastalıklı Çocuk İzni&quot; türüyle girilir, puantajda ayrı sayılır.
                    </p>
                  )}
                  <Row label="Sakatlık indirimi uygulansın mı?"><YesNo value={form.applyDisabilityDeduction} onChange={set("applyDisabilityDeduction")} /></Row>
                  <Row label="Eski Hükümlü"><YesNo value={form.exConvict} onChange={set("exConvict")} /></Row>
                  <Row label="Terör Mağduru"><YesNo value={form.terrorVictim} onChange={set("terrorVictim")} /></Row>
                  <Row label="Sözleşme Şekli">
                    <Select
                      value={form.contractType}
                      onChange={(v) => set("contractType")(v ?? "INDEFINITE")}
                      options={[["INDEFINITE", "Belirsiz Süreli"], ["FIXED", "Belirli Süreli"]]}
                    />
                  </Row>
                  <Row label="Sözleşme Bitiş Tarihi"><DateBox value={form.contractEndDate} onChange={set("contractEndDate")} /></Row>
                  <Row label="Devreden Personel"><Text value={form.transferredFrom} onChange={set("transferredFrom")} /></Row>
                  <Row label="Aday"><Text value={form.candidate} onChange={set("candidate")} /></Row>
                  <Row label="Kıdem Tarihi"><DateBox value={form.seniorityDate} onChange={set("seniorityDate")} /></Row>
                  <Row label="İzin Kıdem Tarihi"><DateBox value={form.leaveSeniorityDate} onChange={set("leaveSeniorityDate")} /></Row>
                  <Row label="Roller"><Text value={form.roles} onChange={set("roles")} /></Row>
                  <Row label="Pozisyon"><Text value={form.position} onChange={set("position")} /></Row>
                  <Row label="Yer Tanımı"><Text value={form.location} onChange={set("location")} /></Row>
                </div>
              </div>
            )}

            {/* B Çalışma Bilgileri: ücret kartı */}
            {tab === "B" && (
              <div className="grid gap-x-8 gap-y-2 xl:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Ücret</h3>
                  <Row label="Yöntem">
                    <Select
                      value={wage.method}
                      onChange={(v) => setW({ method: (v ?? "GROSS") as PaymentMethod })}
                      options={[["GROSS", PAYMENT_METHOD_LABELS.GROSS], ["NET", PAYMENT_METHOD_LABELS.NET]]}
                    />
                  </Row>
                  <Row label={wage.method === "NET" ? "Aylık Net Ücret" : "Aylık Brüt Ücret"}>
                    <Input inputMode="decimal" value={wage.amount} onChange={(e) => setW({ amount: e.target.value })} placeholder="45.000,00" className="h-8 text-right tabular-nums" />
                  </Row>
                  <Row label="Para Birimi · Ödeme Türü"><ReadOnly value="TL · Ay" /></Row>
                  <Row label="BES">
                    <Select value={wage.bes ? "1" : "0"} onChange={(v) => setW({ bes: v === "1" })} options={[["1", "Dahil (%3)"], ["0", "Dahil değil"]]} />
                  </Row>
                  <Row label="Kanun No / Hazine İndirimi">
                    <Select
                      value={wage.discount}
                      onChange={(v) => setW({ discount: (v ?? "STANDARD") as WageForm["discount"] })}
                      options={[["STANDARD", "05510 · 2 puan"], ["MANUFACTURING", "05510 · 5 puan (imalat)"], ["NONE", "Yok"]]}
                    />
                  </Row>
                  <Row label="Bordroya Dahil">
                    <Select value={wage.active ? "1" : "0"} onChange={(v) => setW({ active: v === "1" })} options={[["1", "Evet"], ["0", "Hayır (pasif)"]]} />
                  </Row>
                  <Row label="Not"><Input value={wage.note} maxLength={500} onChange={(e) => setW({ note: e.target.value })} className="h-8" /></Row>
                  {!data.wageCard && !wageDirty && (
                    <p className="ml-[11rem] text-xs text-amber-700 dark:text-amber-300">Bu kişinin ücret kartı yok. Ücret yazıp Kaydet&apos;e basınca açılır.</p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Devreden kümülatif GV matrahı</h3>
                  <Row label="Tutar">
                    <Input inputMode="decimal" value={wage.opening} onChange={(e) => setW({ opening: e.target.value })} placeholder="0,00" className="h-8 text-right tabular-nums" />
                  </Row>
                  <Row label="Yıl / Son Ay">
                    <Input inputMode="numeric" value={wage.openingYear} onChange={(e) => setW({ openingYear: Number(e.target.value) || 0 })} className="h-8 w-24" />
                    <Select
                      value={String(wage.openingMonth)}
                      onChange={(v) => setW({ openingMonth: Number(v ?? 1) })}
                      options={MONTH_NAMES.map((name, index) => [String(index + 1), name])}
                    />
                  </Row>
                  <p className="ml-[11rem] text-xs text-muted-foreground">Yıl içinde bordrosu başka programda yapılan aylar için.</p>
                  <h3 className="mt-2 text-sm font-semibold">Çalışma</h3>
                  <Row label="Çalışma Şekli"><ReadOnly value={pr.workType ? WORK_TYPE[pr.workType] : ""} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="Çalışma Modeli"><ReadOnly value={pr.workLocation ? WORK_LOCATION[pr.workLocation] : ""} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="Son Bordro">
                    <ReadOnly value={data.lastPayroll ? `${MONTH_NAMES[Number(data.lastPayroll.slice(5)) - 1]} ${data.lastPayroll.slice(0, 4)}` : ""} />
                  </Row>
                </div>
              </div>
            )}

            {/* C Kimlik Bilgileri */}
            {tab === "C" && (
              <div className="grid gap-x-8 gap-y-2 xl:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Row label="T.C. Kimlik No">
                    <ReadOnly value={pr.hasTcNo ? "Kayıtlı (Kişi Kartı'nda şifreli)" : "Girilmemiş"} />
                  </Row>
                  <Row label="Uyruğu"><Text value={form.nationality} onChange={set("nationality")} maxLength={40} /></Row>
                  <Row label="Kimlik Seri No"><Text value={form.idSerialNo} onChange={set("idSerialNo")} maxLength={20} /></Row>
                  <Row label="Baba Adı"><Text value={form.fatherName} onChange={set("fatherName")} /></Row>
                  <Row label="Ana Adı"><Text value={form.motherName} onChange={set("motherName")} /></Row>
                  <Row label="Doğum Yeri"><Text value={form.birthPlace} onChange={set("birthPlace")} /></Row>
                </div>
                <div className="flex flex-col gap-2">
                  <Row label="Doğum Tarihi"><ReadOnly value={dateText(pr.birthDate)} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="Cinsiyet"><ReadOnly value={pr.gender ? GENDER[pr.gender] : ""} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="Medeni Hali"><ReadOnly value={pr.maritalStatus ? MARITAL[pr.maritalStatus] : ""} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="Kan Grubu"><ReadOnly value={pr.bloodType ? BLOOD[pr.bloodType] : ""} hint="Kişi Kartı'ndan" /></Row>
                  <p className="ml-[11rem] text-xs text-muted-foreground">
                    T.C. kimlik no, doğum tarihi, cinsiyet, medeni hal ve kan grubu{" "}
                    <Link href={`/kisiler/${p.id}`} className="underline">Kişi Kartı</Link>&apos;ndan değiştirilir.
                  </p>
                </div>
              </div>
            )}

            {/* D SGK İşe Giriş - Çıkış */}
            {tab === "D" && (
              <div className="grid gap-x-8 gap-y-2 xl:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">İşe giriş</h3>
                  <Row label="İşe Başlama (Resmi)"><ReadOnly value={dateText(pr.officialStartDate)} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="İşe Başlama (Gerçek)"><ReadOnly value={dateText(pr.actualStartDate)} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="Sigorta No"><Text value={form.sgkNumber} onChange={set("sgkNumber")} maxLength={30} /></Row>
                  <Row label="Sigorta Grubu">
                    <Select value={form.insuranceGroup} onChange={(v) => set("insuranceGroup")(v ?? "SIGORTALI")} options={INSURANCE_GROUPS} />
                  </Row>
                  {(form.insuranceGroup === "CIRAK" || form.insuranceGroup === "STAJYER") && (
                    <p className="text-xs text-muted-foreground">
                      3308 sayılı Kanun: işyeri SGK primi ödemez (okul / MEB öder), ücretin brüt asgari ücreti aşmayan
                      kısmından vergi kesilmez. Ücret en az net asgari ücretin %30&apos;u olmalı (kalfa %50; 20&apos;den az
                      çalışanlı işyerinde stajyer %15). Ücret Kartı&apos;na net tutar girilir.
                    </p>
                  )}
                  <Row label="İ.G. Bildirgesi Barkod No"><Text value={form.entryBarcode} onChange={set("entryBarcode")} maxLength={40} /></Row>
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">İşten çıkış</h3>
                  <Row label="İşten Ayrılış Tarihi"><ReadOnly value={dateText(pr.leaveDate)} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="Ayrılış Açıklaması"><ReadOnly value={pr.leaveReason} hint="Kişi Kartı'ndan" /></Row>
                  <Row label="İ.A. Nedeni (SGK)">
                    <Select
                      value={form.exitReasonSgk}
                      onChange={set("exitReasonSgk")}
                      empty=""
                      options={EXIT_REASONS.map(([code, label]) => [code, `${code} · ${label}`])}
                    />
                  </Row>
                  <Row label="İ.A. Nedeni (İŞKUR)"><Text value={form.exitReasonIskur} onChange={set("exitReasonIskur")} /></Row>
                  <Row label="İ.A. Bildirgesi Barkod No"><Text value={form.exitBarcode} onChange={set("exitBarcode")} maxLength={40} /></Row>
                  <p className="ml-[11rem] text-xs text-muted-foreground">
                    Çıkışta kıdem ve ihbar hesabı için <Link href="/bordrolama/kidem-ihbar" className="underline">Kıdem-İhbar Fişleri</Link>.
                  </p>
                </div>
              </div>
            )}

            {/* E Diğer Bilgiler */}
            {tab === "E" && (
              <div className="grid gap-x-8 gap-y-2 xl:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Aile</h3>
                  <Row label="Eş Çalışıyor mu?"><YesNo value={form.spouseWorking} onChange={set("spouseWorking")} /></Row>
                  <Row label="Eşi"><ReadOnly value={pr.spouse} hint="Kişi Kartı'ndaki yakınlar" /></Row>
                  <Row label="Çocuk Sayısı">
                    <Input
                      inputMode="numeric"
                      value={form.childrenCount}
                      onChange={(e) => set("childrenCount")(Math.max(0, Math.min(20, Number(e.target.value) || 0)))}
                      className="h-8 w-24 text-right"
                    />
                    <span className="text-xs text-muted-foreground">
                      Kişi Kartı&apos;nda {pr.children.length} çocuk kayıtlı
                      {pr.children.length > 0 && (
                        <>
                          {" "}· 0-6 yaş: {underSixCount(pr.children)}
                          {pr.children.some((c) => !c.birthDate) && " · doğum tarihi eksik olan 6 yaş üstü sayılır"}
                        </>
                      )}
                    </span>
                  </Row>
                  <p className="ml-[11rem] text-xs text-muted-foreground">
                    Çocuk yardımında SGK ve gelir vergisi muafiyeti en çok 2 çocuk için; 0-6 yaş ve 6 yaş üstü tutarları Personel
                    Parametreleri&apos;nden. Yaş, Kişi Kartı&apos;ndaki doğum tarihinden bulunur.
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">İletişim ve banka</h3>
                  <Row label="E-posta"><ReadOnly value={p.email} /></Row>
                  <Row label="Şirket Telefonu"><ReadOnly value={p.phone} /></Row>
                  <Row label="Şahsi Telefon"><ReadOnly value={pr.personalPhone} /></Row>
                  <Row label="Adres"><ReadOnly value={pr.address} /></Row>
                  <Row label="IBAN"><ReadOnly value={pr.hasIban ? "Kayıtlı (Kişi Kartı'nda şifreli)" : "Girilmemiş"} /></Row>
                </div>
              </div>
            )}

            {/* F Sabit Kazanç-Kesintiler */}
            {tab === "F" && <RecurringTab data={data} onChange={apply} onError={setError} />}

            {/* G Jandarma KBS */}
            {tab === "G" && (
              <div className="grid gap-x-8 gap-y-2 xl:grid-cols-2">
                {(
                  [
                    ["belgeTuru", "Kimlik Belgesi Türü"],
                    ["belgeNo", "Belge Seri / No"],
                    ["verildigiYer", "Verildiği Yer"],
                    ["konaklamaYeri", "Konaklama Yeri"],
                    ["odaNo", "Oda No"],
                    ["girisTarihi", "Giriş Tarihi"],
                    ["cikisTarihi", "Çıkış Tarihi"],
                    ["aciklama", "Açıklama"],
                  ] as const
                ).map(([key, label]) => (
                  <Row key={key} label={label}>
                    <Input
                      type={key.endsWith("Tarihi") ? "date" : "text"}
                      value={form.kbs?.[key] ?? ""}
                      maxLength={200}
                      onChange={(e) => set("kbs")({ ...(form.kbs ?? {}), [key]: e.target.value })}
                      className="h-8"
                    />
                  </Row>
                ))}
                <p className="text-xs text-muted-foreground xl:col-span-2">
                  Şirkete ait yerde konaklayan personel için Jandarma / Emniyet Kimlik Bildirme Sistemi bilgileri.
                </p>
              </div>
            )}

            {/* H Eğitim Bilgileri */}
            {tab === "H" && (
              <ListEditor
                columns={[
                  { key: "okul", label: "Okul" },
                  { key: "bolum", label: "Bölüm" },
                  { key: "derece", label: "Derece" },
                  { key: "baslangic", label: "Başlangıç", type: "date" },
                  { key: "mezuniyet", label: "Mezuniyet", type: "date" },
                ]}
                rows={form.education}
                onChange={(rows) => set("education")(rows)}
                emptyText="Eğitim bilgisi yok."
              />
            )}

            {/* İ Deneyim Bilgileri */}
            {tab === "I" && (
              <ListEditor
                columns={[
                  { key: "firma", label: "Firma" },
                  { key: "gorev", label: "Görev" },
                  { key: "baslangic", label: "Başlangıç", type: "date" },
                  { key: "bitis", label: "Bitiş", type: "date" },
                  { key: "ayrilmaNedeni", label: "Ayrılma Nedeni" },
                ]}
                rows={form.experience}
                onChange={(rows) => set("experience")(rows)}
                emptyText="Deneyim bilgisi yok."
              />
            )}
          </div>
        </div>
      </fieldset>

      {(dirty || wageDirty) && <p className="text-center text-xs text-amber-700 dark:text-amber-300">Kaydedilmemiş değişiklik var.</p>}

      <PayrollActionBar>
        <Button onClick={() => void save("back")} disabled={busy}>
          <Save aria-hidden />
          {busy ? "Kaydediliyor…" : "Kaydet"}
        </Button>
        <MenuButton
          label="Diğer"
          icon={MoreHorizontal}
          items={[
            { label: "Kaydet ve kartta kal", onSelect: () => void save("stay") },
            { label: "Önceki personel", disabled: !data.previousId, onSelect: () => go(data.previousId) },
            { label: "Sonraki personel", disabled: !data.nextId, onSelect: () => go(data.nextId) },
            { label: "Kişi Kartı'nı aç", onSelect: () => router.push(`/kisiler/${p.id}`) },
            { label: "Personel Puantaj Listesi", onSelect: () => router.push("/bordrolama/puantaj") },
          ]}
        />
        <Button variant="ghost" onClick={cancel}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
      {confirmDialog}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* F Sabit Kazanç-Kesintiler                                                  */
/* ------------------------------------------------------------------------ */

function RecurringTab({
  data,
  onChange,
  onError,
}: {
  data: PersonnelCardData;
  onChange: (data: PersonnelCardData) => void;
  onError: (message: string | null) => void;
}) {
  const [confirmDialog, ask] = useConfirm();
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const [kind, setKind] = useState<AdjustmentKind>("NET_EARNING");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState(thisMonth);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const monthLabel = (key: string | null) => (key ? `${MONTH_NAMES[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}` : "Süresiz");

  async function add() {
    const parsed = parseAmount(amount);
    if (!title.trim()) return onError("Kalem adını yazın.");
    if (!parsed || Number(parsed) <= 0) return onError("Tutarı yazın (ör. 3.000,00).");
    setBusy(true);
    onError(null);
    try {
      onChange(await createRecurring(data.person.id, { kind, title: title.trim(), amount: parsed, fromMonth: from, toMonth: to || null, note: note.trim() || null }));
      setTitle("");
      setAmount("");
      setNote("");
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number, label: string) {
    if (
      !(await ask({
        title: `"${label}" sabit kalemi silinsin mi?`,
        body: "Daha önce fişlere eklenmiş tutarlar kalır, yeni aylara eklenmez.",
        confirmLabel: "Sil",
        tone: "danger",
      }))
    ) {
      return;
    }
    try {
      onChange(await deleteRecurring(data.person.id, id));
    } catch (err) {
      onError(errorText(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Buradaki kalemler her ay puantaj fişi oluşturulurken (Toplu Puantaj Girişi, Ekle) fişe kendiliğinden eklenir. Brüt kalemler SGK ve vergiye tabidir,
        sosyal yardımlar nete eklenir, kesintiler netten düşülür.
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-1 text-left font-medium">Kalem</th>
            <th className="py-1 text-left font-medium">Tür</th>
            <th className="py-1 text-right font-medium">Tutar</th>
            <th className="py-1 pl-4 text-left font-medium">Başlangıç</th>
            <th className="py-1 text-left font-medium">Bitiş</th>
            <th className="py-1 text-left font-medium">Açıklama</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {data.recurring.length === 0 ? (
            <tr><td colSpan={7} className="py-6 text-center text-muted-foreground">Sabit kazanç ya da kesinti yok.</td></tr>
          ) : (
            data.recurring.map((item) => (
              <tr key={item.id} className="border-t border-border/50">
                <td className="py-1.5 font-medium">{item.title}</td>
                <td className="py-1.5">{ADJUSTMENT_KIND_LABELS[item.kind]}</td>
                <td className="py-1.5 text-right tabular-nums">{item.kind === "NET_DEDUCTION" ? "−" : ""}{formatAmount(item.amount)}</td>
                <td className="py-1.5 pl-4">{monthLabel(item.fromMonth)}</td>
                <td className="py-1.5">{monthLabel(item.toMonth)}</td>
                <td className="py-1.5 text-muted-foreground">{item.note ?? ""}</td>
                <td className="py-1 text-right">
                  <Button type="button" variant="ghost" size="icon" aria-label="Sil" onClick={() => void remove(item.id, item.title)}>
                    <Trash2 className="size-4" />
                  </Button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <fieldset disabled={busy} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2 xl:grid-cols-6">
        <legend className="px-1 text-sm font-semibold">Yeni sabit kalem</legend>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground xl:col-span-2">
          Kalem
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Yemek yardımı" className="h-8" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Tür
          <select className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as AdjustmentKind)}>
            {(Object.keys(ADJUSTMENT_KIND_LABELS) as AdjustmentKind[]).map((key) => <option key={key} value={key}>{ADJUSTMENT_KIND_LABELS[key]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Tutar (aylık)
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="3.000,00" className="h-8 text-right" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Başlangıç ayı
          <Input type="month" value={from} onChange={(e) => setFrom(e.target.value || thisMonth)} className="h-8" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Bitiş ayı (boş: süresiz)
          <Input type="month" value={to} onChange={(e) => setTo(e.target.value)} className="h-8" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground xl:col-span-5">
          Açıklama
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="h-8" />
        </label>
        <div className="flex items-end">
          <Button type="button" onClick={() => void add()} className="w-full">
            <Plus aria-hidden /> Ekle
          </Button>
        </div>
      </fieldset>
      {confirmDialog}
    </div>
  );
}
