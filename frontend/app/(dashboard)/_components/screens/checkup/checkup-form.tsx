"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { useOptionalSessionUser } from "@/components/auth/route-guard";
import { getFieldErrors } from "@/lib/api";
import {
  createCheckup,
  deleteCheckup,
  findSimilarCheckups,
  updateCheckup,
  type CheckupData,
} from "@/lib/checkups";
import { getCompletion } from "@/lib/checkup-completion";
import { registryIdOf } from "@/lib/customers";

import { hasPermission } from "../../../_lib/permissions";
import { ConfirmDialog } from "../../confirm-dialog";
import { useSimilarFirmGuard } from "../../similar-firm-guard";
import {
  clearFieldErrors,
  focusFirstError,
  validateCheckup,
  type FieldErrors,
  type SectionProps,
  type SetField,
} from "./checkup-defaults";
import type { CheckupReportBadge } from "@/lib/checkup-reports";

import { useActiveSection, useUnsavedChangesGuard } from "./checkup-hooks";
import { CheckupReportPanel } from "./checkup-report-panel";
import {
  CheckupFooter,
  CheckupHeader,
  CheckupMobileSections,
  CheckupSidebar,
  CheckupTabs,
  type CheckupTab,
  useSidebarCollapsed,
  FormAlert,
  SaveToast,
} from "./checkup-layout";
import {
  CompanySection,
  DocumentsSection,
  EmploymentSection,
  IntellectualPropertySection,
  KosgebSection,
  ProfileSection,
  QualitySection,
  TradeSection,
} from "./checkup-sections";

// Eski import yolları ("./checkup-form") bozulmasın diye
export { EMPTY_CHECKUP } from "./checkup-defaults";

const LIST_HREF = "/checkup";

export function CheckupForm({
  initialId,
  initialValues,
  onCreated,
  variant = "default",
  onPublicSubmit,
}: {
  initialId: number | null;
  initialValues: CheckupData;
  /** Yeni firma ilk kez kaydedildiğinde çağrılır */
  onCreated?: (id: number) => void;
  /**
   * "customer": Özel Müşteri Arayüzü. Başlık "Müşteri Arayüzü", firma listesine
   * dönüş / silme / analiz raporu yok, firma adı elle yazılır ve kayıtlı
   * firmalar (öneri ya da "benzer firma" sorusuyla) müşteriye gösterilmez.
   */
  variant?: "default" | "customer";
  /**
   * Müşterinin girişsiz linkten doldurduğu form: kayıt yerine bu çağrılır.
   * "Danışman Görüşleri" gizlenir, düğme "Gönder" olur.
   */
  onPublicSubmit?: (values: CheckupData) => Promise<void>;
}) {
  const isCustomerView = variant === "customer";
  const router = useRouter();
  const isPublic = onPublicSubmit !== undefined;
  // Müşterinin linkle açtığı sayfada giriş yapan kullanıcı yoktur
  const user = useOptionalSessionUser();
    const canDelete = !isCustomerView && user !== null && hasPermission(user, "checkup:delete");
  // Analiz raporu sekmesi sadece raporu yükleyen ya da onaylayanlara görünür
  const canSeeReport =
    !isCustomerView &&
    user !== null &&
    (hasPermission(user, "checkup:report-upload") || hasPermission(user, "checkup:approve"));

  // Form verisi
  const [checkupId, setCheckupId] = useState<number | null>(initialId);
  const [values, setValues] = useState<CheckupData>(initialValues);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);

  // Kayıt durumu
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [lastSavedName, setLastSavedName] = useState(initialValues.companyName);
  const [toast, setToast] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Diyaloglar
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  /** null değilse "kaydetmeden çık" diyaloğu açık */
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [similarNames, setSimilarNames] = useState<string[]>([]);

  // Listeden seçilmeden yazılan firma için kaydetmeden önce "benzer firma var" sorusu.
  // Seçilen firma bir sonraki kayıtta kullanılır (values güncellenmeden önce de).
  const { confirmFirm, similarFirmDialog } = useSimilarFirmGuard();
  const firmOverride = useRef<Pick<CheckupData, "companyName" | "customerId"> | null>(null);
  const [isCheckingFirm, setIsCheckingFirm] = useState(false);

  // Sekmeler: "Firma bilgileri" (form) ve "Analiz raporu"
  const [tab, setTab] = useState<CheckupTab>("form");
  const [reportStatus, setReportStatus] = useState<CheckupReportBadge | null>(null);

  // Listeden "?sekme=rapor" ile gelindiyse rapor sekmesi açılsın
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (initialId !== null && canSeeReport && params.get("sekme") === "rapor") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTab("rapor");
    }
  }, [initialId, canSeeReport]);

  const changeTab = useCallback((next: CheckupTab) => {
    setTab(next);
    // Adres çubuğu sekmeyi göstersin (yenileyince aynı sekme açılsın)
    const url = new URL(window.location.href);
    if (next === "rapor") url.searchParams.set("sekme", "rapor");
    else url.searchParams.delete("sekme");
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0 });
  }, []);

  // Müşteriye gizlenen alan (undefined) doluluk hesabına girmez
  const progressValues: CheckupData = isPublic
    ? { ...values, consultantOpinions: undefined as unknown as null }
    : values;
  const completion = getCompletion(progressValues);
  const activeSection = useActiveSection();
  const [isSidebarCollapsed, toggleSidebar] = useSidebarCollapsed();
  useUnsavedChangesGuard(isDirty, setPendingHref);

  const set: SetField = (key, value) => {
    setValues((current) => ({ ...current, [key]: value }));
    setIsDirty(true);
    setFieldErrors((current) => clearFieldErrors(current, key));
  };

  const sectionProps: SectionProps = { values, set, fieldErrors };

  function goToList(href = LIST_HREF) {
    if (isDirty) {
      setPendingHref(href);
      return;
    }
    router.push(href);
  }

  async function handleDownloadPdf() {
    setIsExportingPdf(true);
    try {
      // PDF kütüphanesi büyük; sadece butona basılınca yüklensin
      const { downloadCheckupPdf } = await import("./checkup-pdf");
      await downloadCheckupPdf(values);
    } catch {
      setError("PDF oluşturulamadı. Lütfen tekrar deneyin.");
    } finally {
      setIsExportingPdf(false);
    }
  }

  async function handleDelete() {
    if (checkupId === null) return;

    setError(null);
    setIsDeleting(true);

    try {
      await deleteCheckup(checkupId);
      setIsDirty(false);
      router.push(LIST_HREF);
    } catch (err) {
      setIsDeleteOpen(false);
      setError(err instanceof Error ? err.message : "Firma silinemedi.");
      setIsDeleting(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    const invalid = validateCheckup(values);
    if (invalid) {
      setFieldErrors(invalid.fieldErrors);
      setError(invalid.message);
      focusFirstError();
      return;
    }

    // Firma listeden seçilmediyse ve ad değiştiyse: firma listesinde benzer firma var mı?
    let name = values.companyName.trim();
    firmOverride.current = null;
        if (!isCustomerView && values.customerId == null && name !== lastSavedName.trim()) {
      setIsCheckingFirm(true);
      const answer = await confirmFirm(name);
      setIsCheckingFirm(false);
      if (answer === "cancel") return;
      if (answer !== "new") {
        const picked = { companyName: answer.name, customerId: registryIdOf(answer) };
        firmOverride.current = picked;
        name = answer.name;
        set("companyName", picked.companyName);
        set("customerId", picked.customerId);
      }
    }

    // Firma adı yeni girildiyse ya da değiştiyse benzer isimli Check-Up kaydı var mı bak
        if (!isCustomerView && name !== lastSavedName.trim()) {
      try {
        const similar = await findSimilarCheckups(name, checkupId);
        const lower = name.toLocaleLowerCase("tr-TR");
        const isExactDuplicate = similar.some(
          (item) => item.companyName.trim().toLocaleLowerCase("tr-TR") === lower,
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
    const isNew = checkupId === null;
    setSimilarNames([]);
    setIsSaving(true);
    // Benzer firma sorusunda seçilen firma (ekrandaki değer henüz güncellenmemiş olabilir)
    const payload = { ...values, ...(firmOverride.current ?? {}) };

    try {
      if (onPublicSubmit) {
        await onPublicSubmit(payload);
        setIsDirty(false);
        return;
      }
      if (isNew) {
        const created = await createCheckup(payload);
        setCheckupId(created.id);
        onCreated?.(created.id);
        // Sayfayı yeniden yüklemeden adresi düzenleme sayfasına çevir
        if (!isCustomerView) {
          window.history.replaceState(null, "", `/checkup/${created.id}`);
        }      } else {
        await updateCheckup(checkupId, payload);
      }
      firmOverride.current = null;

      setIsDirty(false);
      setFieldErrors({});
      setError(null);
      setSavedAt(new Date());
      setLastSavedName(payload.companyName);
      setToast(
        isNew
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

  // Bilgisayarda form %90 boyutunda görünsün (lg:[zoom:0.8]); telefon etkilenmez
  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6 lg:[zoom:0.8]">
            <CheckupHeader
        title={
          isPublic
            ? "Firma Bilgi Formu"
            : isCustomerView
            ? "Müşteri Arayüzü"
            : checkupId === null
              ? "Yeni firma"
              : values.companyName || "Firma"
        }
        subtitle={isPublic ? "Akkaş Group" : isCustomerView ? values.companyName.trim() || "Firma Bilgi Formu" : undefined}
        completion={completion}
        onBack={isCustomerView ? undefined : () => goToList()}
      />

      {error && <FormAlert message={error} onClose={() => setError(null)} />}

      {/* Sekmeler: firma kaydedildikten sonra, rapor yetkisi olanlara görünür */}
      {checkupId !== null && canSeeReport && (
        <CheckupTabs tab={tab} reportStatus={reportStatus} onChange={changeTab} />
      )}

      {/* Analiz raporu sekmesi. Form gizlenir ama silinmez; yazılanlar kaybolmaz. */}
      {checkupId !== null && canSeeReport && (
        <div role="tabpanel" id="sekme-rapor" hidden={tab !== "rapor"}>
          <CheckupReportPanel
            checkupId={checkupId}
            isDirty={isDirty}
            onStatusChange={setReportStatus}
            onGoToForm={() => changeTab("form")}
          />
        </div>
      )}

      <div
        role="tabpanel"
        id="sekme-form"
        hidden={canSeeReport && tab !== "form"}
        className="flex flex-col gap-6"
      >
      {/* Telefonda bölüm şeridi (bilgisayarda soldaki menü kullanılır) */}
      <CheckupMobileSections values={progressValues} activeSection={activeSection} />

      <div className="flex items-start gap-4 lg:gap-6">
        <CheckupSidebar
          values={progressValues}
          percent={completion.percent}
          isDirty={isDirty}
          activeSection={activeSection}
          isCollapsed={isSidebarCollapsed}
          onToggle={toggleSidebar}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <CompanySection {...sectionProps} manualCompanyName={isCustomerView} />
          <KosgebSection {...sectionProps} />
          <IntellectualPropertySection {...sectionProps} />
          <TradeSection {...sectionProps} />
          <QualitySection {...sectionProps} />
          <DocumentsSection {...sectionProps} />
          <EmploymentSection {...sectionProps} />
          <ProfileSection {...sectionProps} hideConsultant={isPublic} />
        </div>
      </div>

      <CheckupFooter
        submitLabel={isPublic ? "Gönder" : undefined}
        showDelete={canDelete && checkupId !== null}
        isDeleting={isDeleting}
        isSaving={isSaving || isCheckingFirm}
        isDirty={isDirty}
        savedAt={savedAt}
        isExportingPdf={isExportingPdf}
        onDelete={() => setIsDeleteOpen(true)}
        onDownloadPdf={() => void handleDownloadPdf()}
        onBack={isCustomerView ? undefined : () => goToList()}
      />
      </div>

      <ConfirmDialog
        open={isDeleteOpen}
        title="Firmayı sil"
        confirmLabel="Firmayı sil"
        busyLabel="Siliniyor..."
        isBusy={isDeleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setIsDeleteOpen(false)}
      >
        <strong className="font-semibold text-foreground">
          {values.companyName.trim() || "Bu firma"}
        </strong>{" "}
        firmasının tüm bilgileri kalıcı olarak silinecek. Bu işlem geri alınamaz.
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingHref !== null}
        tone="default"
        title="Kaydedilmemiş değişiklikler"
        confirmLabel="Kaydetmeden çık"
        cancelLabel="Sayfada kal"
        onConfirm={() => {
          const href = pendingHref ?? LIST_HREF;
          setIsDirty(false);
          setPendingHref(null);
          router.push(href);
        }}
        onCancel={() => setPendingHref(null)}
      >
        Yaptığınız değişiklikler henüz kaydedilmedi. Sayfadan çıkarsanız bu
        değişiklikler kaybolacak.
      </ConfirmDialog>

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

      {similarFirmDialog}

      {toast && <SaveToast message={toast} onClose={() => setToast(null)} />}
    </form>
  );
}