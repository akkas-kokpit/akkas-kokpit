"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Check, CircleAlert, History } from "lucide-react";

import { CustomerNameInput } from "@/components/customer-name-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getFieldErrors } from "@/lib/api";
import {
  describeSource,
  formPerson,
  registryIdOf,
  type CustomerOption,
  type FirmContact,
} from "@/lib/customers";
import {
  createVisit,
  deleteVisitAttachment,
  formatClock,
  MEETING_TYPE_LABELS,
  nowClock,
  SALES_SERVICES,
  SERVICE_LABELS,
  updateVisit,
  uploadVisitAttachment,
  validateVisitFile,
  type MeetingType,
  type SalesService,
  type SalesVisit,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

import { useSimilarFirmGuard } from "../../similar-firm-guard";
import { AddFileButton, FileChips, toChipItems } from "./visit-attachments";
import { formatPhoneInput } from "@/lib/phone";

const MEETING_TYPES: MeetingType[] = ["IN_PERSON", "ONLINE", "PHONE"];

const INPUT_CLASS = "h-9 bg-background";
const TEXTAREA_CLASS =
  "w-full min-w-0 resize-y rounded-lg border border-input bg-background px-2.5 py-1.5 text-base leading-normal outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

interface VisitFormPanelProps {
  /** Ziyaretin ekleneceği gün */
  date: string;
  visit: SalesVisit | null;
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
  /** Formda kaydedilmemiş değişiklik olup olmadığını bildirir */
  onDirtyChange?: (isDirty: boolean) => void;
}

/** Firma seçilince otomatik doldurulabilen alanlar */
type AutoField =
  | "address"
  | "employeeCount"
  | "contactName"
  | "contactTitle"
  | "phone"
  | "email";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Telefonu "0 5xx xxx xx xx" biçimine getirir. Geçersizse null.
 * Kabul edilenler: 05321234567, 5321234567, +90 532 123 45 67, 0 212 123 45 67
 */
/** Türkiye sabit hat alan kodları (baştaki 0 olmadan; 392: KKTC) */
const AREA_CODES = new Set([
  "212", "216", "222", "224", "226", "228", "232", "236", "242", "246",
  "248", "252", "256", "258", "262", "264", "266", "272", "274", "276",
  "282", "284", "286", "288", "312", "318", "322", "324", "326", "328",
  "332", "338", "342", "344", "346", "348", "352", "354", "356", "358",
  "362", "364", "366", "368", "370", "372", "374", "376", "378", "380",
  "382", "384", "386", "388", "392", "412", "414", "416", "422", "424",
  "426", "428", "432", "434", "436", "438", "442", "446", "452", "454",
  "456", "458", "462", "464", "466", "472", "474", "476", "478", "482",
  "484", "486", "488",
]);

/** Cep (050x-055x, 0561), sabit hat alan kodu ya da 0850 mi? */
function isKnownPrefix(digits: string): boolean {
  const code = digits.slice(1, 4);
  return (
    /^5(?:0[1-7]|[345][0-9]|61)$/.test(code) ||
    code === "850" ||
    AREA_CODES.has(code)
  );
}

type PhoneResult = { value: string } | { error: string };

/** Backend'deki parsePhone ile aynı kurallar */
function parsePhone(input: string): PhoneResult {
  const text = input.trim();
  const hasPlus = text.startsWith("+");
  const body = hasPlus ? text.slice(1) : text;

  if (!/^[0-9\s().-]+$/.test(body)) {
    return {
      error:
        "Telefon yalnızca rakam, boşluk, parantez, nokta ve tire içerebilir.",
    };
  }

  let digits = body.replace(/\D/g, "");

  if (hasPlus) {
    if (!digits.startsWith("90")) {
      return { error: "Yalnızca +90 ile başlayan Türkiye numaraları kabul edilir." };
    }
    digits = "0" + digits.slice(2);
  } else if (digits.length === 12 && digits.startsWith("90")) {
    digits = "0" + digits.slice(2);
  } else if (digits.length === 10) {
    digits = "0" + digits;
  }

  if (digits.length !== 11) {
    return {
      error: `Telefon 11 haneli olmalıdır (şu an ${digits.length} hane). Örnek: 0 532 123 45 67`,
    };
  }

  if (!/^0[0-9]{10}$/.test(digits) || !isKnownPrefix(digits)) {
    return {
      error:
        "Geçerli bir alan veya operatör kodu giriniz. Örnek: 0 532 123 45 67 veya 0 212 123 45 67",
    };
  }

  // 0532 333 33 33 gibi bütün rakamları aynı numaralar
  if (/^([0-9])\1{6}$/.test(digits.slice(4))) {
    return {
      error: "Telefon numarası geçerli görünmüyor. Örnek: 0 532 123 45 67",
    };
  }

  return {
    value: `${digits.slice(0, 1)} ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9)}`,
  };
}

function formatPhone(value: string): string | null {
  const result = parsePhone(value);
  return "value" in result ? result.value : null;
}

/** Yazarken telefonu 0 532 123 45 67 biçimine getirir (en fazla 11 rakam) */
function maskPhone(raw: string): string {
  return formatPhoneInput(raw);
}

/** En az iki kelime (ad ve soyad), her biri en az 2 harf. Backend'deki kuralla aynı. */
function hasFullName(value: string): boolean {
  return value.trim().split(/\s+/).filter((word) => word.length >= 2).length >= 2;
}

/** Boş bırakılan metin alanları null olarak gider. */
function orNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function VisitFormPanel({
  date,
  visit,
  onCancel,
  onDone,
  onDirtyChange,
}: VisitFormPanelProps) {
  const isEdit = visit !== null;

  const [time, setTime] = useState(
    visit ? formatClock(visit.visitedAt) : nowClock(),
  );
  const [firmName, setFirmName] = useState(visit?.firmName ?? "");
  /**
   * Listeden seçilen firmanın numarası. Düzenlemede boş başlar: firma adı
   * değişmezse sunucu mevcut bağlantıyı korur.
   */
  const [customerId, setCustomerId] = useState<number | null>(null);
  // Listeden seçilmeden yazılan firma için kaydetmeden önce "benzer firma var" sorusu
  const { confirmFirm, similarFirmDialog } = useSimilarFirmGuard();
  const [address, setAddress] = useState(visit?.address ?? "");
  const [employeeCount, setEmployeeCount] = useState(
    visit?.employeeCount?.toString() ?? "",
  );
  const [contactName, setContactName] = useState(visit?.contactName ?? "");
  const [contactTitle, setContactTitle] = useState(visit?.contactTitle ?? "");
  const [phone, setPhone] = useState(visit?.phone ?? "");
  const [email, setEmail] = useState(visit?.email ?? "");
  const [services, setServices] = useState<SalesService[]>(
    visit?.services ?? [],
  );
  const [otherService, setOtherService] = useState(visit?.otherService ?? "");
  const hasOther = services.includes("DIGER");
  // Yeni ziyarette hiçbiri seçili gelmez: kişi görüşme şeklini kendisi seçer
  // (hazır "Yüz yüze" telefon görüşmelerinde de değiştirilmeden kalıyordu)
  const [meetingType, setMeetingType] = useState<MeetingType | null>(
    visit?.meetingType ?? null,
  );
  const [notes, setNotes] = useState(visit?.notes ?? "");
  const [potentialJobs, setPotentialJobs] = useState(
    visit?.potentialJobs ?? "",
  );

  // Dosyalar: kayıtlılar hemen silinir, yeniler ziyaret kaydedilince yüklenir
  const [savedFiles, setSavedFiles] = useState(visit?.attachments ?? []);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [removingFile, setRemovingFile] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  // Firma seçilince otomatik doldurulan değerler. Kullanıcı elle değiştirmediyse
  // başka firma seçilince yenisiyle değiştirilir; elle yazılana dokunulmaz.
  const autoFilled = useRef<Partial<Record<AutoField, string>>>({});
  // Yavaş gelen eski yanıt, sonra seçilen firmanın bilgilerini ezmesin
  const [prefillNote, setPrefillNote] = useState<string | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canSubmit = !isSubmitting;

  // Kaydedilmemiş değişiklik: alanlar açılıştaki halinden farklıysa ya da bekleyen dosya varsa
  const snapshot = JSON.stringify([
    time, firmName, address, employeeCount, contactName, contactTitle, phone,
    email, services, otherService, meetingType, notes, potentialJobs,
  ]);
  const [initialSnapshot] = useState(snapshot);
  const isDirty =
    !isSubmitting && (snapshot !== initialSnapshot || pendingFiles.length > 0);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Sayfa yenilenir ya da sekme kapanırsa tarayıcı da uyarsın
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  /** Yazmaya başlayınca o alanın uyarısı kalkar */
  function clearError(key: string) {
    setFieldErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  const setters: Record<AutoField, (update: (current: string) => string) => void> = {
    address: setAddress,
    employeeCount: setEmployeeCount,
    contactName: setContactName,
    contactTitle: setContactTitle,
    phone: setPhone,
    email: setEmail,
  };

  /** Alan boşsa ya da önceki seçimden doldurulduysa yeni değeri yazar */
  function autoFill(field: AutoField, value: string | null | undefined) {
    const text = value?.trim() ?? "";
    if (text === "") return;
    setters[field]((current) => {
      if (current.trim() !== "" && current !== autoFilled.current[field]) {
        return current;
      }
      autoFilled.current[field] = text;
      return text;
    });
    clearError(field);
  }

  /** Önceki firma seçiminden gelen (elle değiştirilmemiş) değerleri temizler */
  function clearAutoFilled() {
    for (const field of Object.keys(autoFilled.current) as AutoField[]) {
      const previous = autoFilled.current[field];
      setters[field]((current) => (current === previous ? "" : current));
    }
    autoFilled.current = {};
  }

  /** Firma seçilince: ünvan firma adına, varsa adres adrese yazılır */
  function handleSelectCustomer(customer: CustomerOption) {
    clearAutoFilled();
    setPrefillNote(null);
    setCustomerId(registryIdOf(customer));
    autoFill("address", customer.fullAddress);
  }

  /**
   * Seçilen firmanın bilinen bilgileri: adres (firmada yoksa), çalışan sayısı ve
   * en son görüşülen kişi. Sadece boş ya da önceki seçimden dolmuş alanlara yazılır.
   */
  function handleFirmDetails(contact: FirmContact, customer: CustomerOption) {
    if (!customer.fullAddress) autoFill("address", contact.fullAddress);
    autoFill("employeeCount", contact.employeeCount?.toString());

    // Formda tek kişi var: en son görüşülen kişi
    const person = contact.persons[0] ? formPerson(contact.persons[0]) : null;
    if (person && contact.personsFrom) {
      autoFill("contactName", person.fullName);
      autoFill("contactTitle", person.role);
      autoFill("phone", person.phone ? maskPhone(person.phone) : null);
      autoFill("email", person.email);
      setPrefillNote(
        `Görüşülen kişi ${describeSource(contact.personsFrom)} getirildi. Değiştiyse üzerine yazın.`,
      );
    }
  }

  /** Zorunlu alanlar ve biçim kontrolü */
  function validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (firmName.trim() === "") errors.firmName = "Firma adı zorunludur.";
    const addressText = address.trim();
    if (addressText === "") errors.address = "Adres zorunludur.";
    else if (addressText.length < 10)
      errors.address =
        "Adres en az 10 karakter olmalıdır (mahalle, cadde/sokak, ilçe/il).";
    if (contactName.trim() === "")
      errors.contactName = "Görüşülen kişi zorunludur.";
    else if (!hasFullName(contactName))
      errors.contactName = "Ad ve soyadı birlikte yazın (örn. Nazlı Yılmaz).";
    if (phone.trim() === "") errors.phone = "Telefon zorunludur.";
    else {
      const result = parsePhone(phone);
      if ("error" in result) errors.phone = result.error;
    }
    // E-posta zorunlu değil; yazıldıysa biçimi doğru olmalı
    if (email.trim() !== "" && !EMAIL_RE.test(email.trim()))
      errors.email = "E-posta ad@firma.com biçiminde olmalıdır.";
    if (!meetingType)
      errors.meetingType =
        "Görüşme şeklini seçin: Yüz yüze, Online ya da Telefon.";
    if (notes.trim() === "") errors.notes = "Ziyaret notları zorunludur.";
    if (hasOther && otherService.trim() === "")
      errors.otherService = "Diğer hizmeti yazın.";
    return errors;
  }

  function addFiles(files: File[]) {
    setFileError(null);
    const accepted: File[] = [];
    for (const file of files) {
      const problem = validateVisitFile(file);
      if (problem) {
        setFileError(problem);
        continue;
      }
      accepted.push(file);
    }
    if (accepted.length > 0) {
      setPendingFiles((current) => [...current, ...accepted]);
    }
  }

  async function removeFile(key: string) {
    setFileError(null);
    if (key.startsWith("yeni-")) {
      const index = Number(key.slice(5));
      setPendingFiles((current) => current.filter((_, i) => i !== index));
      return;
    }
    setRemovingFile(key);
    try {
      const updated = await deleteVisitAttachment(Number(key));
      setSavedFiles(updated.attachments ?? []);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Dosya silinemedi.");
    } finally {
      setRemovingFile(null);
    }
  }

  function toggleService(service: SalesService) {
    setServices((current) =>
      current.includes(service)
        ? current.filter((item) => item !== service)
        : // Seçim sırası değil, listedeki sıra korunur
        SALES_SERVICES.filter(
          (item) => item === service || current.includes(item),
        ),
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    const errors = validate();
    setError(null);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !meetingType) return;

    setIsSubmitting(true);

    // Firma listeden seçilmediyse ve ad değiştiyse: benzer kayıtlı firma var mı?
    let finalFirmName = firmName.trim();
    let finalCustomerId = customerId;
    if (finalCustomerId === null && finalFirmName !== (visit?.firmName ?? "").trim()) {
      const answer = await confirmFirm(finalFirmName);
      if (answer === "cancel") {
        setIsSubmitting(false);
        return;
      }
      if (answer !== "new") {
        finalFirmName = answer.name;
        finalCustomerId = registryIdOf(answer);
        setFirmName(answer.name);
        setCustomerId(finalCustomerId);
      }
    }

    const count = Number.parseInt(employeeCount, 10);
    const input = {
      date,
      time,
      firmName: finalFirmName,
      address: address.trim(),
      employeeCount: Number.isNaN(count) ? null : count,
      contactName: contactName.trim(),
      contactTitle: orNull(contactTitle),
      phone: formatPhone(phone) ?? phone.trim(),
      email: orNull(email),
      notes: notes.trim(),
      potentialJobs: orNull(potentialJobs),
      services,
      otherService: hasOther ? otherService.trim() : null,
      customerId: finalCustomerId,
      meetingType,
    };

    let saved: SalesVisit;
    try {
      saved = visit
        ? await updateVisit(visit.id, input)
        : await createVisit(input);
    } catch (err) {
      setFieldErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
      setIsSubmitting(false);
      return;
    }

    // Ziyaret kaydedildi; bekleyen dosyalar şimdi yüklenir
    const failed: string[] = [];
    for (const file of pendingFiles) {
      try {
        await uploadVisitAttachment(saved.id, file);
      } catch {
        failed.push(file.name);
      }
    }

    const message = visit
      ? `${saved.firmName} ziyareti güncellendi.`
      : `${saved.firmName} ziyareti eklendi.`;
    await onDone(
      failed.length > 0
        ? `${message} Yüklenemeyen dosya: ${failed.join(", ")}. Karttaki "Dosya ekle" ile tekrar deneyebilirsin.`
        : message,
    );
  }

  const fileItems = [
    ...toChipItems(savedFiles),
    ...pendingFiles.map((file, index) => ({
      key: `yeni-${index}`,
      name: file.name,
      size: file.size,
    })),
  ];

  const allSelected = services.length === SALES_SERVICES.length;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex min-h-full flex-col rounded-xl border border-ring/60 bg-card"
    >
      <div className="flex flex-1 flex-col gap-3 p-4">
        <h2 className="pr-10 text-base font-semibold">
          {isEdit ? "Ziyareti düzenle" : "Yeni ziyaret"}
        </h2>

        {/* Firma */}
        {/* "Firma" başlığı gizli: hemen altında "Firma adı" yazıyor */}
        <Section title="Firma" hideTitle>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px_96px]">
            <Field
              id="firm-name"
              label="Firma adı *"
              error={fieldErrors.firmName}
            >
              <CustomerNameInput
                id="firm-name"
                placeholder="Firma adı, ünvan ya da vergi no yazın"
                value={firmName}
                onChange={(value) => {
                  setFirmName(value);
                  // Elle değiştirilen ad artık seçilen firmaya bağlı değil
                  setCustomerId(null);
                  clearError("firmName");
                }}
                onSelectCustomer={handleSelectCustomer}
                onFirmDetails={handleFirmDetails}
                aria-invalid={!!fieldErrors.firmName}
                className={INPUT_CLASS}
              />
            </Field>
            <Field
              id="employee-count"
              label="Çalışan"
              error={fieldErrors.employeeCount}
            >
              <Input
                id="employee-count"
                type="number"
                inputMode="numeric"
                min={0}
                placeholder="Örn. 50"
                value={employeeCount}
                onChange={(e) => setEmployeeCount(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="visit-time" label="Saat" error={fieldErrors.time}>
              <Input
                id="visit-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
          </div>
          {/* Adres ve görüşme şekli aynı satırda: form uzamasın */}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_240px]">
            <Field id="address" label="Adres *" error={fieldErrors.address}>
              <Input
                id="address"
                placeholder="Mahalle, cadde/sokak, ilçe / il"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  clearError("address");
                }}
                aria-invalid={!!fieldErrors.address}
                className={INPUT_CLASS}
              />
            </Field>
            <div className="flex min-w-0 flex-col gap-1">
              <span
                id="meeting-type-label"
                className="text-xs font-medium text-muted-foreground"
              >
                Görüşme şekli *
              </span>
              <div
                role="radiogroup"
                aria-labelledby="meeting-type-label"
                aria-invalid={!!fieldErrors.meetingType}
                className={cn(
                  "flex h-9 items-center rounded-lg border bg-background p-0.5",
                  fieldErrors.meetingType
                    ? "border-destructive ring-3 ring-destructive/20"
                    : "border-input",
                )}
              >
                {MEETING_TYPES.map((type) => {
                  const isOn = meetingType === type;
                  return (
                    <label
                      key={type}
                      className={cn(
                        "flex h-full flex-1 cursor-pointer items-center justify-center rounded-md text-[13px] transition-colors",
                        "focus-within:ring-2 focus-within:ring-ring/50",
                        isOn
                          ? "bg-primary font-medium text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <input
                        type="radio"
                        name="meeting-type"
                        value={type}
                        checked={isOn}
                        onChange={() => {
                          setMeetingType(type);
                          clearError("meetingType");
                        }}
                        className="sr-only"
                      />
                      {MEETING_TYPE_LABELS[type]}
                    </label>
                  );
                })}
              </div>
              {fieldErrors.meetingType && (
                <p className="text-xs text-warning">
                  {fieldErrors.meetingType}
                </p>
              )}
            </div>
          </div>
        </Section>

        {/* Görüşülen kişi */}
        <Section title="Görüşülen kişi">
          {prefillNote && (
            <p className="-mt-1 flex items-start gap-1.5 text-xs text-muted-foreground">
              <History className="mt-px size-3.5 shrink-0" aria-hidden />
              {prefillNote}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="contact-name"
              label="Ad soyad *"
              error={fieldErrors.contactName}
            >
              <Input
                id="contact-name"
                placeholder="Örn. Nazlı Yılmaz"
                value={contactName}
                onChange={(e) => {
                  setContactName(e.target.value);
                  clearError("contactName");
                }}
                aria-invalid={!!fieldErrors.contactName}
                className={INPUT_CLASS}
              />
            </Field>
            <Field
              id="contact-title"
              label="Görevi"
              error={fieldErrors.contactTitle}
            >
              <Input
                id="contact-title"
                placeholder="Örn. Genel müdür"
                value={contactTitle}
                onChange={(e) => setContactTitle(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="phone" label="Telefon *" error={fieldErrors.phone}>
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                placeholder="0 5xx xxx xx xx"
                value={phone}
                onChange={(e) => {
                  setPhone(maskPhone(e.target.value));
                  clearError("phone");
                }}
                aria-invalid={!!fieldErrors.phone}
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="email" label="E-posta" error={fieldErrors.email}>
              <Input
                id="email"
                type="email"
                inputMode="email"
                placeholder="ad@firma.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearError("email");
                }}
                aria-invalid={!!fieldErrors.email}
                className={INPUT_CLASS}
              />
            </Field>
          </div>
        </Section>

        {/* Hizmetler */}
        <fieldset className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-[13px] font-semibold">
              İlgilenilen hizmetler
              <span className="ml-1.5 font-normal text-subtle">
                {services.length} seçili
              </span>
            </legend>
            <button
              type="button"
              onClick={() =>
                setServices(allSelected ? [] : [...SALES_SERVICES])
              }
              className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {allSelected ? "Seçimi temizle" : "Tümünü seç"}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-x-2 sm:grid-cols-4">
            {SALES_SERVICES.map((service) => {
              const isOn = services.includes(service);
              const box = (
                <label
                  key={service}
                  className={cn(
                    "flex min-h-7 cursor-pointer items-center gap-2 rounded-md px-1 text-[13px] transition-colors hover:bg-secondary/60",
                    "focus-within:ring-2 focus-within:ring-ring/50",
                    isOn && "font-medium",
                    // Uzun ad: satırdaki boş sütunu da kullanır, kırpılmaz
                    service === "PATENT" && "col-span-2",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={isOn}
                    onChange={() => toggleService(service)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                      isOn
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-background",
                    )}
                  >
                    {isOn && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 truncate">
                    {SERVICE_LABELS[service]}
                    {service === "DIGER" && isOn && ":"}
                  </span>
                </label>
              );

              if (service !== "DIGER") return box;

              // "Diğer" kendi satırında durur; seçilince yazı alanı aynı satırda,
              // seçeneğin devamı olarak açılır (diğer seçenekler yerinden oynamaz)
              return (
                <div
                  key={service}
                  className="col-span-2 flex min-w-0 flex-col sm:col-span-4"
                >
                  <div className="flex min-w-0 items-center gap-1">
                    <div className="shrink-0">{box}</div>
                    {hasOther && (
                      <>
                    <label htmlFor="other-service" className="sr-only">
                      Diğer hizmet
                    </label>
                    <input
                      id="other-service"
                      placeholder="ne olduğunu yazın, örn. Enerji verimliliği"
                      value={otherService}
                      onChange={(e) => {
                        setOtherService(e.target.value);
                        clearError("otherService");
                      }}
                      aria-invalid={!!fieldErrors.otherService}
                      maxLength={300}
                      autoFocus={!otherService}
                      className={cn(
                        "h-7 min-w-0 flex-1 border-0 border-b bg-transparent px-1 text-[13px] outline-none transition-colors placeholder:text-subtle focus:border-primary",
                        fieldErrors.otherService
                          ? "border-warning"
                          : "border-input",
                      )}
                    />
                      </>
                    )}
                  </div>
                  {fieldErrors.otherService && (
                    <p className="pl-7 text-xs text-warning">
                      {fieldErrors.otherService}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        {/* Görüşme */}
        <Section title="Görüşme">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="notes"
              label="Ziyaret notları *"
              error={fieldErrors.notes}
            >
              <textarea
                id="notes"
                rows={2}
                placeholder="Ne konuşuldu, firmanın ihtiyacı ne?"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  clearError("notes");
                }}
                aria-invalid={!!fieldErrors.notes}
                className={cn(
                  TEXTAREA_CLASS,
                  fieldErrors.notes && "border-warning",
                )}
              />
            </Field>
            <Field
              id="potential-jobs"
              label="Çıkabilecek işler"
              error={fieldErrors.potentialJobs}
            >
              <textarea
                id="potential-jobs"
                rows={2}
                placeholder="Teklif verilebilecek işler"
                value={potentialJobs}
                onChange={(e) => setPotentialJobs(e.target.value)}
                className={TEXTAREA_CLASS}
              />
            </Field>
          </div>

          {/* Dosyalar (teklif vb.): düğme sabit, eklenen dosyalar altına sıralanır.
              Yeni seçilenler ziyaret kaydedilince yüklenir. */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Dosyalar
              </span>
              <AddFileButton
                onFiles={addFiles}
                className="border border-dashed border-input"
              />
              {pendingFiles.length > 0 && (
                <span className="text-[11px] text-subtle">
                  Kesik çizgili dosyalar &quot;kaydet&quot;e basınca yüklenir.
                </span>
              )}
            </div>
            <FileChips
              items={fileItems}
              onRemove={(key) => void removeFile(key)}
              removingKey={removingFile}
            />
            {fileError && (
              <p role="alert" className="text-xs text-warning">
                {fileError}
              </p>
            )}
          </div>
        </Section>

        {error && Object.keys(fieldErrors).length === 0 && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-[13px] leading-normal text-warning"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Butonlar panelin altına yapışık durur */}
      <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border bg-card px-4 py-3 sm:px-5">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isSubmitting}
          className="h-9"
        >
          Vazgeç
        </Button>
        <Button
          type="submit"
          disabled={!canSubmit}
          className="h-9 font-semibold"
        >
          {isSubmitting
            ? "Kaydediliyor..."
            : isEdit
              ? "Değişiklikleri kaydet"
              : "Ziyareti kaydet"}
        </Button>
      </div>
      {similarFirmDialog}
    </form>
  );
}

function Section({
  title,
  hideTitle = false,
  children,
}: {
  title: string;
  /** Başlık yalnızca ekran okuyucular için kalır */
  hideTitle?: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend
        className={hideTitle ? "sr-only" : "mb-0.5 text-[13px] font-semibold"}
      >
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>
      {children}
      {error && <p className="text-xs text-warning">{error}</p>}
    </div>
  );
}
