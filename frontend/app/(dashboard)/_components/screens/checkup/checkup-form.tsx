"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";

import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import {
  createCheckup,
  deleteCheckup,
  findSimilarCheckups,
  HAZARD_LABELS,
  QUALITY_CERTIFICATES,
  updateCheckup,
  type CheckupData,
  type CheckupPartner,
  type HazardClass,
  type QualityCertificate,
  type YesNo,
} from "@/lib/checkups";
import {
  CHECKUP_SECTIONS,
  getCompletion,
  getSectionProgress,
} from "@/lib/checkup-completion";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../../_lib/permissions";
import { FormSection, TextField, YesNoToggle } from "./checkup-fields";
import { ConfirmDialog } from "../../confirm-dialog";

// ---------------------------------------------------------------
// Alan türleri
// ---------------------------------------------------------------

type KeysOfType<T> = {
  [K in keyof CheckupData]: CheckupData[K] extends T ? K : never;
}[keyof CheckupData];

type YesNoKey = KeysOfType<YesNo>;
type TextKey = Exclude<KeysOfType<string | null>, "capacityReportExpiresAt">;
type CountKey = KeysOfType<number | null>;

type Question = {
  key: YesNoKey;
  label: string;
  /** Formdaki "Var / Yok" soruları */
  hasLabels?: boolean;
  note?: { key: TextKey; placeholder: string; multiline?: boolean };
  /** "Evet" seçilince görünen adet alanı */
  count?: { key: CountKey; label: string };
  /** "Var" seçilince görünen bitiş tarihi (kapasite raporu) */
  expiryDate?: boolean;
};

// ---------------------------------------------------------------
// Sorular (Firma Bilgi Formu ile aynı sırada)
// ---------------------------------------------------------------

const KOSGEB_QUESTIONS: Question[] = [
  {
    key: "kosgebMember",
    label: "KOSGEB üyeliği var mı?",
    hasLabels: true,
    note: { key: "kosgebMemberNote", placeholder: "Açıklama" },
  },
  {
    key: "kosgebSupport",
    label: "KOSGEB desteklerinden yararlanıyor mu?",
    note: { key: "kosgebSupportNote", placeholder: "Hangi destekler?" },
  },
  {
    key: "kosgebProject",
    label: "Daha önce KOSGEB projesi yaptı mı?",
    note: { key: "kosgebProjectNote", placeholder: "Proje adı / yılı" },
  },
  {
    key: "tubitakProject",
    label: "Daha önce TÜBİTAK projesi yaptı mı?",
    note: { key: "tubitakProjectNote", placeholder: "Proje adı / yılı" },
  },
  {
    key: "developmentAgencyProject",
    label: "Daha önce Kalkınma Ajansı projesi yaptı mı?",
    note: {
      key: "developmentAgencyProjectNote",
      placeholder: "Proje adı / yılı",
    },
  },
];

const IP_QUESTIONS: Question[] = [
  {
    key: "hasDesignRegistration",
    label: "Tasarım tescili var mı? Varsa kaç adet vardır?",
    count: { key: "designRegistrationCount", label: "Adet" },
  },
  {
    key: "hasPatent",
    label: "Patenti var mı? Varsa kaç adet vardır?",
    count: { key: "patentCount", label: "Adet" },
  },
  {
    key: "hasUtilityModel",
    label: "Faydalı modeli var mı? Varsa kaç adet vardır?",
    count: { key: "utilityModelCount", label: "Adet" },
  },
  {
    key: "legalConsulting",
    label: "Aylık hukuk danışmanlığı alıyor mu?",
    note: { key: "legalConsultingNote", placeholder: "Açıklama" },
  },
  {
    key: "hasDomesticTrademark",
    label: "Yurt içi tescilli markası var mı?",
    hasLabels: true,
    note: {
      key: "domesticTrademarkNote",
      placeholder: "Marka adı - sınıfları",
      multiline: true,
    },
  },
  {
    key: "hasForeignTrademark",
    label: "Yurt dışı tescilli markası var mı?",
    hasLabels: true,
    note: { key: "foreignTrademarkNote", placeholder: "Marka adı / ülkeler" },
  },
];

const TRADE_QUESTIONS: Question[] = [
  {
    key: "exports",
    label: "İhracat yapıyor mu?",
    note: { key: "exportsNote", placeholder: "Açıklama" },
  },
  {
    key: "foreignTradeSupport",
    label: "Dış ticaret desteklerinden yararlanıyor mu?",
    note: { key: "foreignTradeSupportNote", placeholder: "Hangi destekler?" },
  },
  {
    key: "foreignCustomerVisits",
    label: "Yurt dışı müşteri ziyaretleri gerçekleştiriliyor mu?",
    note: { key: "foreignCustomerVisitsNote", placeholder: "Ülkeler / sıklık" },
  },
  {
    key: "fairParticipation",
    label: "Fuarlara katılım sağlanıyor mu?",
    note: { key: "fairParticipationNote", placeholder: "Hangi fuarlar?" },
  },
];

const DOCUMENT_QUESTIONS: Question[] = [
  {
    key: "hasCapacityReport",
    label: "Kapasite raporu var mı?",
    hasLabels: true,
    note: { key: "capacityReportNote", placeholder: "Açıklama" },
    expiryDate: true,
  },
  {
    key: "hasIndustryRegistry",
    label: "Sanayi sicil belgesi var mı?",
    hasLabels: true,
    note: { key: "industryRegistryNote", placeholder: "Açıklama" },
  },
  {
    key: "hasInvestmentIncentive",
    label: "Yatırım teşvik belgesi var mı?",
    hasLabels: true,
    note: { key: "investmentIncentiveNote", placeholder: "Açıklama" },
  },
];

const EMPLOYMENT_QUESTIONS: Question[] = [
  {
    key: "kitchenHygieneCertificate",
    label: "Mutfak çalışanlarına hijyen sertifikası alınmış mı?",
    note: { key: "kitchenHygieneCertificateNote", placeholder: "Açıklama" },
  },
  {
    key: "foreignEmployees",
    label: "Yabancı çalışan var mı? Çalışma izni alındı mı?",
    note: {
      key: "foreignEmployeesNote",
      placeholder: "Kişi sayısı / izin durumu",
    },
  },
  {
    key: "kvkCompliance",
    label: "KVK çalışması yapıldı mı?",
    note: { key: "kvkComplianceNote", placeholder: "Açıklama" },
  },
  {
    key: "insuranceIncentive",
    label: "Sigorta teşviklerinden yararlanıyor mu?",
    note: { key: "insuranceIncentiveNote", placeholder: "Hangi teşvikler?" },
  },
  {
    key: "employmentSupport",
    label: "İlave istihdam, MESEM veya İŞKUR desteklerinden yararlanıyor mu?",
    note: { key: "employmentSupportNote", placeholder: "Hangi destekler?" },
  },
];

const PROFILE_TEXT_FIELDS: {
  key: TextKey;
  label: string;
  placeholder?: string;
}[] = [
  {
    key: "departments",
    label: "İşletmenin sahip olduğu departmanlar nelerdir?",
  },
  {
    key: "otherGovernmentSupports",
    label:
      "Diğer kamu kurum/kuruluşlarından alınan devlet yardımları ve teşvikler nelerdir?",
  },
  {
    key: "competitiveAdvantages",
    label: "Firmanın rakiplerine göre avantaj / dezavantajları",
  },
  {
    key: "targetMarkets",
    label: "Firmanın hedeflediği pazarlar",
    placeholder: "Varsa müşteri isimleri ile birlikte",
  },
  {
    key: "qualityControlTests",
    label:
      "Ürün grupları için yapılan kalite kontroller ve test analizler nelerdir?",
  },
  {
    key: "productionTechnologies",
    label: "Firmada kullanılan üretim teknolojileri nelerdir?",
  },
  { key: "softwareUsed", label: "Firmada kullanılan yazılımlar nelerdir?" },
];

const GLOBAL_QUESTION: Question = {
  key: "globalCompanyRelations",
  label: "Küresel bir firma ile çalışılıyor mu? Görüşmeler yapılıyor mu?",
  note: {
    key: "globalCompanyRelationsNote",
    placeholder: "Firma adı / görüşme durumu",
  },
};

// ---------------------------------------------------------------
// Boş form
// ---------------------------------------------------------------

export const EMPTY_CHECKUP: CheckupData = {
  companyName: "",
  naceCode: null,
  hazardClass: null,
  address: null,
contactPersons: [],
  employeeCount: null,
  whiteCollarCount: null,
  blueCollarCount: null,
  engineerCount: null,
  products: null,
  partners: [],
  kosgebMember: null,
  kosgebMemberNote: null,
  kosgebSupport: null,
  kosgebSupportNote: null,
  kosgebProject: null,
  kosgebProjectNote: null,
  tubitakProject: null,
  tubitakProjectNote: null,
  developmentAgencyProject: null,
  developmentAgencyProjectNote: null,
  hasDesignRegistration: null,
  designRegistrationCount: null,
  hasPatent: null,
  patentCount: null,
  hasUtilityModel: null,
  utilityModelCount: null,
  legalConsulting: null,
  legalConsultingNote: null,
  hasDomesticTrademark: null,
  domesticTrademarkNote: null,
  hasForeignTrademark: null,
  foreignTrademarkNote: null,
  exports: null,
  exportsNote: null,
  exportCountries: null,
  foreignTradeSupport: null,
  foreignTradeSupportNote: null,
  foreignCustomerVisits: null,
  foreignCustomerVisitsNote: null,
  fairParticipation: null,
  fairParticipationNote: null,
  qualityCertificates: [],
  hasCapacityReport: null,
  capacityReportNote: null,
  capacityReportExpiresAt: null,
  hasIndustryRegistry: null,
  industryRegistryNote: null,
  hasInvestmentIncentive: null,
  investmentIncentiveNote: null,
  kitchenHygieneCertificate: null,
  kitchenHygieneCertificateNote: null,
  foreignEmployees: null,
  foreignEmployeesNote: null,
  kvkCompliance: null,
  kvkComplianceNote: null,
  totalAssets: null,
  annualRevenue: null,
  insuranceIncentive: null,
  insuranceIncentiveNote: null,
  employmentSupport: null,
  employmentSupportNote: null,
  departments: null,
  otherGovernmentSupports: null,
  competitiveAdvantages: null,
  targetMarkets: null,
  qualityControlTests: null,
  globalCompanyRelations: null,
  globalCompanyRelationsNote: null,
  productionTechnologies: null,
  softwareUsed: null,
};

const EMPTY_PARTNER: CheckupPartner = {
  fullName: "",
  sharePercent: null,
  education: null,
};

function toCount(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

// ---------------------------------------------------------------
// Form
// ---------------------------------------------------------------

export function CheckupForm({
  initialId,
  initialValues,
  onCreated,
}: {
  initialId: number | null;
  initialValues: CheckupData;
  /** Yeni firma ilk kez kaydedildiğinde çağrılır */
  onCreated?: (id: number) => void;
}) {
  const router = useRouter();
  const user = useSessionUser();
  const canDelete = hasPermission(user.role, "checkup:delete");
  const [isDeleting, setIsDeleting] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isLeaveOpen, setIsLeaveOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [similarNames, setSimilarNames] = useState<string[]>([]);
  const [lastSavedName, setLastSavedName] = useState(initialValues.companyName);
  const [toast, setToast] = useState<string | null>(null);

  // Bildirim kutusu birkaç saniye sonra kendiliğinden kapansın
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const [pendingHref, setPendingHref] = useState("/checkup");
  const [activeSection, setActiveSection] = useState(CHECKUP_SECTIONS[0].id);
  const [checkupId, setCheckupId] = useState<number | null>(initialId);
  const [values, setValues] = useState<CheckupData>(initialValues);
  const completion = getCompletion(values);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function set<K extends keyof CheckupData>(key: K, value: CheckupData[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setIsDirty(true);
    setNotice(null);
    if (fieldErrors[key]) {
      setFieldErrors((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  }

  function toggleCertificate(value: QualityCertificate) {
    const selected = values.qualityCertificates;
    set(
      "qualityCertificates",
      selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value],
    );
  }

  function updatePartner(index: number, patch: Partial<CheckupPartner>) {
    set(
      "partners",
      values.partners.map((partner, i) =>
        i === index ? { ...partner, ...patch } : partner,
      ),
    );
  }

  function addPartner() {
    set("partners", [...values.partners, { ...EMPTY_PARTNER }]);
  }

  function removePartner(index: number) {
    set(
      "partners",
      values.partners.filter((_, i) => i !== index),
    );
  }

  // Kaydedilmemiş değişiklik varken sekme kapatılır / sayfa yenilenirse tarayıcı uyarsın
  useEffect(() => {
    if (!isDirty) return;

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // Kaydedilmemiş değişiklik varken sol menü vb. bağlantılara tıklanırsa önce sor
  useEffect(() => {
    if (!isDirty) return;

    function handleClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;

      event.preventDefault();
      event.stopPropagation();
      setPendingHref(url.pathname + url.search + url.hash);
      setIsLeaveOpen(true);
    }

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [isDirty]);

  // Bölüm menüsünde, ekranda görünen bölümü işaretle
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActiveSection(visible.target.id);
      },
      { rootMargin: "-140px 0px -60% 0px" },
    );

    CHECKUP_SECTIONS.forEach((section) => {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    });

    return () => observer.disconnect();
  }, []);

  function goToList(href = "/checkup") {
    if (isDirty) {
      setPendingHref(href);
      setIsLeaveOpen(true);
      return;
    }
    router.push(href);
  }

  function scrollToSection(id: string) {
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /** Kaydetme hatasında ilk hatalı alana git ve odakla */
  function focusFirstError() {
    window.setTimeout(() => {
      const target =
        document.querySelector<HTMLElement>('form [aria-invalid="true"]') ??
        document.querySelector<HTMLElement>('[data-error="true"]');

      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.focus({ preventScroll: true });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }, 50);
  }

  async function handleDelete() {
    if (checkupId === null) return;

    setNotice(null);
    setError(null);
    setIsDeleting(true);

    try {
      await deleteCheckup(checkupId);
      setIsDirty(false);
      router.push("/checkup");
    } catch (err) {
      setIsConfirmOpen(false);
      setError(err instanceof Error ? err.message : "Firma silinemedi.");
      setIsDeleting(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    setError(null);

    if (!values.companyName.trim()) {
      setFieldErrors({ companyName: "Firma adı / ünvanı zorunludur." });
      setError("Lütfen zorunlu alanları doldurun.");
      focusFirstError();
      return;
    }

    
const contactErrors: Record<string, string> = {};

values.contactPersons.forEach((person, index) => {
  if (!person.fullName.trim()) {
    contactErrors[`contactPersons.${index}.fullName`] =
      "Ad soyad zorunludur.";
  }

  if (!person.role.trim()) {
    contactErrors[`contactPersons.${index}.role`] =
      "Görevi zorunludur.";
  }

  if (!person.phone.trim()) {
    contactErrors[`contactPersons.${index}.phone`] =
      "Telefon zorunludur.";
  }

  if (!person.email.trim()) {
    contactErrors[`contactPersons.${index}.email`] =
      "E-posta zorunludur.";
  } else if (!/^\S+@\S+\.\S+$/.test(person.email.trim())) {
    contactErrors[`contactPersons.${index}.email`] =
      "Geçerli bir e-posta adresi girin.";
  }
});

if (Object.keys(contactErrors).length > 0) {
  setFieldErrors(contactErrors);
  setError("Görüşülen kişilerin zorunlu bilgilerini kontrol edin.");
  focusFirstError();
  return;
}

    // Firma adı yeni girildiyse ya da değiştiyse benzer isimli firma var mı bak
    const name = values.companyName.trim();
    if (name !== lastSavedName.trim()) {
      try {
        const similar = await findSimilarCheckups(name, checkupId);
        const lower = name.toLocaleLowerCase("tr-TR");
        const isExactDuplicate = similar.some(
          (item) =>
            item.companyName.trim().toLocaleLowerCase("tr-TR") === lower,
        );
        // Birebir aynı isim sunucuda zaten engelleniyor; orada alan hatası gösterilir
        if (similar.length > 0 && !isExactDuplicate) {
          setSimilarNames(similar.map((item) => item.companyName));
          return;
        }
      } catch {
        // Kontrol yapılamazsa kaydetmeye devam et (asıl kontrol sunucuda)
      }
    }

    await save();
  }

  async function save() {
    setSimilarNames([]);
    setIsSaving(true);

    try {
      if (checkupId === null) {
        const created = await createCheckup(values);
        setCheckupId(created.id);
        onCreated?.(created.id);
        // Sayfayı yeniden yüklemeden adresi düzenleme sayfasına çevir
        window.history.replaceState(null, "", `/checkup/${created.id}`);
      } else {
        await updateCheckup(checkupId, values);
      }

      setIsDirty(false);
      setFieldErrors({});
      setError(null);
      setSavedAt(new Date());
      setLastSavedName(values.companyName);
      setToast(
        checkupId === null
          ? "Firma oluşturuldu ve bilgileri kaydedildi."
          : "Firma bilgileri kaydedildi.",
      );
    } catch (err) {
      const errors = getFieldErrors(err);
      setFieldErrors(errors);
      setError(
        Object.keys(errors).length > 0
          ? "Kaydedilemedi. Lütfen kırmızı ile işaretlenen alanları kontrol edin."
          : err instanceof Error
            ? err.message
            : "Kaydedilemedi.",
      );
      focusFirstError();
    } finally {
      setIsSaving(false);
    }
  }

  function renderQuestion(question: Question) {
    const labelId = `${question.key}-label`;
    const answer = values[question.key];

    return (
      <div
        key={question.key}
        className="flex flex-col gap-3 border-b border-secondary pb-5 last:border-b-0 last:pb-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span
            id={labelId}
            className="min-w-[220px] flex-1 text-sm font-medium"
          >
            {question.label}
          </span>
          <YesNoToggle
            name={question.key}
            labelledBy={labelId}
            value={answer}
            onChange={(next) => set(question.key, next)}
            yesLabel={question.hasLabels ? "Var" : "Evet"}
            noLabel={question.hasLabels ? "Yok" : "Hayır"}
          />
        </div>

        {(question.note ||
          (answer === true && (question.count || question.expiryDate))) && (
          <div className="flex flex-wrap gap-3">
            {question.note && (
              <TextField
                id={question.note.key}
                label={`${question.label} – ${question.note.placeholder}`}
                hideLabel
                value={values[question.note.key]}
                onChange={(next) => set(question.note!.key, next)}
                placeholder={question.note.placeholder}
                multiline={question.note.multiline}
                error={fieldErrors[question.note.key]}
                className="flex-[1_1_320px]"
              />
            )}
            {question.count && answer === true && (
              <TextField
                id={question.count.key}
                label={question.count.label}
                type="number"
                value={values[question.count.key]}
                onChange={(next) => set(question.count!.key, toCount(next))}
                error={fieldErrors[question.count.key]}
                className="w-[140px]"
              />
            )}
            {question.expiryDate && answer === true && (
              <TextField
                id="capacityReportExpiresAt"
                label="Bitiş tarihi"
                type="date"
                value={values.capacityReportExpiresAt}
                onChange={(next) =>
                  set("capacityReportExpiresAt", next || null)
                }
                error={fieldErrors.capacityReportExpiresAt}
                className="w-[180px]"
              />
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => goToList()}
            className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Firma listesi
          </button>
          <h1 className="text-[26px] font-semibold tracking-tight">
            {checkupId === null ? "Yeni firma" : values.companyName || "Firma"}
          </h1>
          <p className="text-sm text-muted-foreground">Firma Bilgi Formu</p>
        </div>
        <div className="flex w-full max-w-[320px] flex-col gap-2">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium">Form doluluğu</span>
            <span className="tabular-nums text-muted-foreground">
              {completion.answered}/{completion.total} soru · %
              {completion.percent}
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-secondary"
            role="progressbar"
            aria-valuenow={completion.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Form doluluğu"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${completion.percent}%` }}
            />
          </div>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-4 py-3 text-sm"
        >
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Bildirimi kapat"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Uyarıyı kapat"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <div className="flex items-start gap-6">
        <nav
          aria-label="Form bölümleri"
          className="sticky top-28 hidden max-h-[calc(100vh-13rem)] w-[230px] shrink-0 flex-col gap-1 overflow-y-auto rounded-xl border border-border bg-card p-2 lg:flex"
        >
          <div className="mb-1 flex flex-col gap-2 border-b border-border px-3 pb-3 pt-2">
            <span
              className="truncate text-sm font-semibold"
              title={values.companyName || undefined}
            >
              {values.companyName.trim() || "Yeni firma"}
            </span>
            <div className="flex items-center gap-2">
              <div
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"
                aria-hidden
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${completion.percent}%` }}
                />
              </div>
              <span className="text-xs tabular-nums text-muted-foreground">
                %{completion.percent}
              </span>
            </div>
            {isDirty && (
              <span className="text-xs text-muted-foreground">
                Kaydedilmemiş değişiklikler var
              </span>
            )}
          </div>
          {CHECKUP_SECTIONS.map((section) => {
            const isQuality = section.id === "bolum-kalite";
            const progress = getSectionProgress(values, section.fields);
            const isComplete =
              !isQuality && progress.answered === progress.total;
            const isActive = activeSection === section.id;

            return (
              <button
                key={section.id}
                type="button"
                onClick={() => scrollToSection(section.id)}
                aria-current={isActive ? "true" : undefined}
                className={cn(
                  "flex min-h-10 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors",
                  isActive
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                <span>{section.title}</span>
                {isComplete ? (
                  <CircleCheck
                    className="size-4 shrink-0 text-primary"
                    aria-label="Tamamlandı"
                  />
                ) : (
                  <span className="shrink-0 text-xs tabular-nums text-subtle">
                    {isQuality
                      ? `${values.qualityCertificates.length} belge`
                      : `${progress.answered}/${progress.total}`}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <FormSection id="bolum-firma" title="Firma bilgileri">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <TextField
                id="companyName"
                label="Firma adı / ünvanı"
                required
                value={values.companyName}
                onChange={(next) => set("companyName", next)}
                error={fieldErrors.companyName}
                className="md:col-span-2"
              />
              <TextField
                id="naceCode"
                label="Sektör (NACE kodu)"
                value={values.naceCode}
                onChange={(next) => set("naceCode", next)}
                placeholder="Örn. 10.13.01"
                error={fieldErrors.naceCode}
              />
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="hazardClass" className="text-sm font-medium">
                  Tehlike sınıfı
                </label>
                <select
                  id="hazardClass"
                  value={values.hazardClass ?? ""}
                  onChange={(event) =>
                    set(
                      "hazardClass",
                      (event.target.value || null) as HazardClass | null,
                    )
                  }
                  className="h-10 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                  <option value="">Seçiniz</option>
                  {(Object.keys(HAZARD_LABELS) as HazardClass[]).map((key) => (
                    <option key={key} value={key}>
                      {HAZARD_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
              <TextField
                id="address"
                label="Adres"
                multiline
                value={values.address}
                onChange={(next) => set("address", next)}
                error={fieldErrors.address}
                className="md:col-span-2"
              />
              <div
                id="partners"
                data-error={fieldErrors.partners ? "true" : undefined}
                className="flex scroll-mt-28 flex-col gap-3 md:col-span-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">İşletme ortakları</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addPartner}
                    className="h-9 gap-1.5"
                  >
                    <Plus className="size-4" aria-hidden />
                    Ortak ekle
                  </Button>
                </div>
                {values.partners.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
                    Henüz ortak eklenmedi.
                  </p>
                ) : (
                  values.partners.map((partner, index) => (
                    <div
                      key={index}
                      className="flex flex-wrap items-start gap-3 rounded-lg border border-border bg-background p-3"
                    >
                      <TextField
                        id={`partner-${index}-name`}
                        label="Ad soyad"
                        value={partner.fullName}
                        onChange={(next) =>
                          updatePartner(index, { fullName: next })
                        }
                        error={fieldErrors[`partners.${index}.fullName`]}
                        className="flex-[2_1_200px]"
                      />
                      <TextField
                        id={`partner-${index}-share`}
                        label="Ortaklık yüzdesi (%)"
                        type="number"
                        value={partner.sharePercent}
                        onChange={(next) =>
                          updatePartner(index, { sharePercent: toCount(next) })
                        }
                        error={fieldErrors[`partners.${index}.sharePercent`]}
                        className="flex-[1_1_120px]"
                      />
                      <TextField
                        id={`partner-${index}-education`}
                        label="Mezuniyet durumu"
                        value={partner.education}
                        onChange={(next) =>
                          updatePartner(index, { education: next })
                        }
                        placeholder="Örn. Lisans – Makine Müh."
                        error={fieldErrors[`partners.${index}.education`]}
                        className="flex-[2_1_200px]"
                      />
                      <button
                        type="button"
                        onClick={() => removePartner(index)}
                        aria-label={`${partner.fullName || "Ortağı"} sil`}
                        className="mt-[30px] flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </div>
                  ))
                )}
                {fieldErrors.partners && (
                  <p className="text-xs text-red-600">{fieldErrors.partners}</p>
                )}
              </div>

              
<div className="flex flex-col gap-3 md:col-span-2">
  <div className="flex items-center justify-between gap-3">
    <span className="text-sm font-medium">
      Görüşülen kişiler
    </span>

    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-9 gap-1.5"
      onClick={() =>
        set("contactPersons", [
          ...values.contactPersons,
          {
            fullName: "",
            role: "",
            phone: "",
            email: "",
          },
        ])
      }
    >
      <Plus className="size-4" aria-hidden />
      Kişi ekle
    </Button>
  </div>

  {values.contactPersons.length === 0 ? (
    <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
      Henüz görüşülen kişi eklenmedi.
    </p>
  ) : (
    values.contactPersons.map((person, index) => (
      <div
        key={index}
        className="rounded-lg border border-border bg-background p-4"
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-medium">
            {index + 1}. Görüşülen kişi
          </span>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              set(
                "contactPersons",
                values.contactPersons.filter((_, i) => i !== index),
              )
            }
          >
            <Trash2 className="size-4" aria-hidden />
            Sil
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(
            [
              ["fullName", "Ad soyad"],
              ["role", "Görevi"],
              ["phone", "Telefon"],
              ["email", "E-posta"],
            ] as const
          ).map(([key, label]) => (
            <TextField
              key={key}
              id={`contact-${index}-${key}`}
              label={label}
              required
              type={
                key === "phone"
                  ? "tel"
                  : key === "email"
                    ? "email"
                    : "text"
              }
              value={person[key]}
              onChange={(next) =>
                set(
                  "contactPersons",
                  values.contactPersons.map((item, i) =>
                    i === index
                      ? { ...item, [key]: next }
                      : item,
                  ),
                )
              }
              error={fieldErrors[`contactPersons.${index}.${key}`]}
            />
          ))}
        </div>
      </div>
    ))
  )}
</div>

              <TextField
                id="products"
                label="Üretilen ürün / ürün grupları"
                multiline
                value={values.products}
                onChange={(next) => set("products", next)}
                error={fieldErrors.products}
                className="md:col-span-2"
              />
              <div className="grid grid-cols-2 gap-4 md:col-span-2 md:grid-cols-4">
                <TextField
                  id="employeeCount"
                  label="Çalışan sayısı"
                  type="number"
                  value={values.employeeCount}
                  onChange={(next) => set("employeeCount", toCount(next))}
                  error={fieldErrors.employeeCount}
                />
                <TextField
                  id="whiteCollarCount"
                  label="Beyaz yaka"
                  type="number"
                  value={values.whiteCollarCount}
                  onChange={(next) => set("whiteCollarCount", toCount(next))}
                  error={fieldErrors.whiteCollarCount}
                />
                <TextField
                  id="blueCollarCount"
                  label="Mavi yaka"
                  type="number"
                  value={values.blueCollarCount}
                  onChange={(next) => set("blueCollarCount", toCount(next))}
                  error={fieldErrors.blueCollarCount}
                />
                <TextField
                  id="engineerCount"
                  label="Mühendis sayısı"
                  type="number"
                  value={values.engineerCount}
                  onChange={(next) => set("engineerCount", toCount(next))}
                  error={fieldErrors.engineerCount}
                />
              </div>
            </div>
          </FormSection>

          <FormSection id="bolum-kosgeb" title="KOSGEB ve projeler">
            {KOSGEB_QUESTIONS.map(renderQuestion)}
          </FormSection>

          <FormSection
            id="bolum-fikri-mulkiyet"
            title="Fikri mülkiyet ve hukuk"
          >
            {IP_QUESTIONS.map(renderQuestion)}
          </FormSection>

          <FormSection id="bolum-dis-ticaret" title="Dış ticaret">
            {TRADE_QUESTIONS.slice(0, 1).map(renderQuestion)}
            <TextField
              id="exportCountries"
              label="İhracat yaptığı ülkeler"
              multiline
              value={values.exportCountries}
              onChange={(next) => set("exportCountries", next)}
              error={fieldErrors.exportCountries}
            />
            {TRADE_QUESTIONS.slice(1).map(renderQuestion)}
          </FormSection>

          <FormSection
            id="bolum-kalite"
            title="Kalite belgeleri"
            description="Firmanın sahip olduğu belgeleri işaretleyin."
          >
            <fieldset className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <legend className="sr-only">Kalite belgeleri</legend>
              {QUALITY_CERTIFICATES.map((certificate) => {
                const isChecked = values.qualityCertificates.includes(
                  certificate.value,
                );
                return (
                  <label
                    key={certificate.value}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors",
                      isChecked
                        ? "border-ring bg-accent text-accent-foreground"
                        : "border-border bg-background hover:bg-secondary",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleCertificate(certificate.value)}
                      className="size-4 accent-current"
                    />
                    <span className="flex flex-col">
                      <span className="font-medium">{certificate.code}</span>
                      <span className="text-xs text-muted-foreground">
                        {certificate.label}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          </FormSection>

          <FormSection id="bolum-belgeler" title="Belgeler">
            {DOCUMENT_QUESTIONS.map(renderQuestion)}
          </FormSection>

          <FormSection id="bolum-istihdam" title="İstihdam, uyum ve finans">
            {EMPLOYMENT_QUESTIONS.map(renderQuestion)}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <TextField
                id="totalAssets"
                label="Firmanın aktif büyüklüğü"
                value={values.totalAssets}
                onChange={(next) => set("totalAssets", next)}
                placeholder="Örn. 25.000.000 TL"
                error={fieldErrors.totalAssets}
              />
              <TextField
                id="annualRevenue"
                label="Cirosu"
                value={values.annualRevenue}
                onChange={(next) => set("annualRevenue", next)}
                placeholder="Örn. 40.000.000 TL (2025)"
                error={fieldErrors.annualRevenue}
              />
            </div>
          </FormSection>

          <FormSection id="bolum-profil" title="Firma profili">
            {renderQuestion(GLOBAL_QUESTION)}
            <div className="grid grid-cols-1 gap-4">
              {PROFILE_TEXT_FIELDS.map((field) => (
                <TextField
                  key={field.key}
                  id={field.key}
                  label={field.label}
                  multiline
                  value={values[field.key]}
                  onChange={(next) => set(field.key, next)}
                  placeholder={field.placeholder}
                  error={fieldErrors[field.key]}
                />
              ))}
            </div>
          </FormSection>
        </div>
      </div>

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 px-1 py-4 backdrop-blur">
        {canDelete && checkupId !== null && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsConfirmOpen(true)}
            disabled={isDeleting || isSaving}
            className="h-10 gap-2 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
          >
            <Trash2 className="size-4" aria-hidden />
            {isDeleting ? "Siliniyor..." : "Firmayı sil"}
          </Button>
        )}
        <div
          role="status"
          aria-live="polite"
          className="flex min-w-[180px] flex-1 items-center justify-end gap-2 text-sm"
        >
          {isSaving ? (
            <span className="text-muted-foreground">Kaydediliyor...</span>
          ) : isDirty ? (
            <span className="flex items-center gap-2 text-muted-foreground">
              <span className="size-2 rounded-full bg-amber-500" aria-hidden />
              Kaydedilmemiş değişiklikler var
            </span>
          ) : savedAt ? (
            <span className="flex items-center gap-1.5 font-medium text-green-700">
              <CircleCheck className="size-4" aria-hidden />
              Kaydedildi ·{" "}
              {savedAt.toLocaleTimeString("tr-TR", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => goToList()}
          className="h-10"
        >
          Listeye dön
        </Button>
        <Button
          type="submit"
          disabled={isSaving}
          className="h-10 min-w-[120px]"
        >
          {isSaving ? "Kaydediliyor..." : "Kaydet"}
        </Button>
      </div>

      <ConfirmDialog
        open={isConfirmOpen}
        title="Firmayı sil"
        confirmLabel="Firmayı sil"
        busyLabel="Siliniyor..."
        isBusy={isDeleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setIsConfirmOpen(false)}
      >
        <strong className="font-semibold text-foreground">
          {values.companyName.trim() || "Bu firma"}
        </strong>{" "}
        firmasının tüm bilgileri kalıcı olarak silinecek. Bu işlem geri
        alınamaz.
      </ConfirmDialog>

      <ConfirmDialog
        open={isLeaveOpen}
        tone="default"
        title="Kaydedilmemiş değişiklikler"
        confirmLabel="Kaydetmeden çık"
        cancelLabel="Sayfada kal"
        onConfirm={() => {
          setIsDirty(false);
          setIsLeaveOpen(false);
          router.push(pendingHref);
        }}
        onCancel={() => setIsLeaveOpen(false)}
      >
        Yaptığınız değişiklikler henüz kaydedilmedi. Sayfadan çıkarsanız bu
        değişiklikler kaybolacak.
      </ConfirmDialog>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-6 top-24 z-50 flex max-w-[calc(100%-48px)] items-start gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 shadow-lg"
        >
          <CircleCheck
            className="mt-0.5 size-5 shrink-0 text-green-600"
            aria-hidden
          />
          <span className="flex-1 font-medium">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Bildirimi kapat"
            className="text-green-700 hover:text-green-900"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <ConfirmDialog
        open={similarNames.length > 0}
        tone="default"
        title="Benzer isimde firma var"
        confirmLabel="Yine de kaydet"
        onConfirm={() => void save()}
        onCancel={() => setSimilarNames([])}
      >
        <strong className="font-semibold text-foreground">
          {similarNames.map((item) => `"${item}"`).join(", ")}
        </strong>{" "}
        adında kayıtlı {similarNames.length > 1 ? "firmalar" : "bir firma"}{" "}
        bulunuyor. Aynı firmayı tekrar giriyor olabilirsiniz.
      </ConfirmDialog>
    </form>
  );
}
