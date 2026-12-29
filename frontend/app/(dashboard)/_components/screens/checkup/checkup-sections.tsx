import { useRef, useState } from "react";
import { History, Plus, Trash2 } from "lucide-react";
import { CustomerNameInput } from "@/components/customer-name-input";
import { Button } from "@/components/ui/button";
import {
  ANNUAL_REVENUE_OPTIONS,
  HAZARD_LABELS,
  QUALITY_CERTIFICATES,
  type CheckupPartner,
  type HazardClass,
  type QualityCertificate,
} from "@/lib/checkups";
import {
  describeSource,
  formPersons,
  registryIdOf,
  type CustomerOption,
  type FirmContact,
} from "@/lib/customers";
import {
  CITY_NAMES,
  toCityName,
  toDistrictName,
  TURKEY_LOCATIONS,
} from "@/lib/turkey-locations";
import { cn } from "@/lib/utils";

import {
  EMPTY_CONTACT,
  EMPTY_PARTNER,
  toCount,
  type ContactPerson,
  type FieldErrors,
  type SectionProps,
} from "./checkup-defaults";
import { FormSection, inputClass, TextField, YesNoToggle } from "./checkup-fields";
import {
  DOCUMENT_QUESTIONS,
  EMPLOYMENT_QUESTIONS,
  GLOBAL_QUESTION,
  IP_QUESTIONS,
  KOSGEB_QUESTIONS,
  PROFILE_TEXT_FIELDS,
  TRADE_QUESTIONS,
  TRAINING_QUESTION,
  type Question,
} from "./checkup-questions";

// ===============================================================
// Ortak: Evet/Hayır sorusu
// ===============================================================

function CheckupQuestion({
  question,
  values,
  set,
  fieldErrors,
}: SectionProps & { question: Question }) {
  const { key, label, note, count, dates, hasLabels } = question;
  const labelId = `${key}-label`;
  const answer = values[key];
  const showCount = Boolean(count) && answer === true;
  const showDates = Boolean(dates?.length) && answer === true;

  return (
    <div className="flex flex-col gap-1.5 border-b border-secondary pb-2.5 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={labelId} className="min-w-[220px] flex-1 text-sm font-medium">
          {label}
        </span>
        <YesNoToggle
          name={key}
          labelledBy={labelId}
          value={answer}
          onChange={(next) => set(key, next)}
          yesLabel={hasLabels ? "Var" : "Evet"}
          noLabel={hasLabels ? "Yok" : "Hayır"}
        />
      </div>

      {(note || showCount || showDates) && (
        <div className="flex flex-wrap items-end gap-2">
          {note && answer === true && (
            <TextField
              id={note.key}
              label={`${label} – ${note.placeholder}`}
              hideLabel
              value={values[note.key] ?? ""}
              onChange={(next) => set(note.key, next)}
              placeholder={note.placeholder}
              multiline
              rows={note.multiline ? 2 : 1}
              error={fieldErrors[note.key]}
              className="flex-[1_1_320px]"
            />
          )}
          {count && showCount && (
            <TextField
              id={count.key}
              label={count.label}
              type="number"
              value={values[count.key]}
              onChange={(next) => set(count.key, toCount(next))}
              error={fieldErrors[count.key]}
              className="w-[140px]"
            />
          )}
          {showDates &&
            dates?.map((date) => (
              <TextField
                key={date.key}
                id={date.key}
                label={date.label}
                type="date"
                required={date.required}
                value={values[date.key]}
                onChange={(next) => set(date.key, next || null)}
                error={fieldErrors[date.key]}
                className="w-[200px]"
              />
            ))}
        </div>
      )}
    </div>
  );
}

function QuestionList({
  questions,
  ...props
}: SectionProps & { questions: Question[] }) {
  return (
    <>
      {questions.map((question) => (
        <CheckupQuestion key={question.key} question={question} {...props} />
      ))}
    </>
  );
}

// ===============================================================
// Firma bilgileri
// ===============================================================

const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm disabled:opacity-50";

/** İl ve ilçe: listeden seçilir. İlçe listesi seçilen ile göre gelir. */
function LocationFields({
  city,
  district,
  onChange,
}: {
  city: string | null;
  district: string | null;
  onChange: (city: string | null, district: string | null) => void;
}) {
  // Eski kayıtlarda "İSTANBUL" gibi yazılmış olabilir: listedeki yazımla gösterilir
  const cityValue = toCityName(city);
  const districtValue = toDistrictName(cityValue, district);
  const districts = cityValue ? (TURKEY_LOCATIONS[cityValue] ?? []) : [];

  return (
    <>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="city" className="text-sm font-medium">
          İl
        </label>
        <select
          id="city"
          value={cityValue ?? ""}
          onChange={(event) => onChange(event.target.value || null, null)}
          className={SELECT_CLASS}
        >
          <option value="">Seçiniz</option>
          {cityValue && !CITY_NAMES.includes(cityValue) && (
            <option value={cityValue}>{cityValue}</option>
          )}
          {CITY_NAMES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="district" className="text-sm font-medium">
          İlçe
        </label>
        <select
          id="district"
          value={districtValue ?? ""}
          onChange={(event) => onChange(cityValue, event.target.value || null)}
          disabled={!cityValue}
          className={SELECT_CLASS}
        >
          <option value="">{cityValue ? "Seçiniz" : "Önce il seçin"}</option>
          {districtValue && !districts.includes(districtValue) && (
            <option value={districtValue}>{districtValue}</option>
          )}
          {districts.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

const COUNT_FIELDS = [
  { key: "employeeCount", label: "Çalışan sayısı" },
  { key: "whiteCollarCount", label: "Beyaz yaka" },
  { key: "blueCollarCount", label: "Mavi yaka" },
  { key: "engineerCount", label: "Mühendis sayısı" },
] as const;

/** Görüşülen kişiler listesinde dolu bir alan var mı? */
function hasAnyContact(contacts: ContactPerson[]): boolean {
  return contacts.some((person) =>
    [person.fullName, person.role, person.phone, person.email].some(
      (value) => (value ?? "").trim() !== "",
    ),
  );
}

export function CompanySection({
  values,
  set,
  fieldErrors,
  manualCompanyName = false,
}: SectionProps & {
  /** true: firma adı elle yazılır, firma listesinden öneri gelmez (Müşteri Arayüzü) */
  manualCompanyName?: boolean;
}) {
  // Önceki firma seçiminden doldurulan değerler: elle değiştirilmediyse
  // başka firma seçilince yenisiyle değiştirilir
  const autoFilled = useRef<{ contacts?: string; employeeCount?: number }>({});
  const [prefillNote, setPrefillNote] = useState<string | null>(null);

  /** Firma seçilince: ünvan, il / ilçe (resmi yazımıyla) ve açık adres */
  function handleSelectCustomer(customer: CustomerOption) {
    setPrefillNote(null);
    set("companyName", customer.name);
    set("customerId", registryIdOf(customer));
    if (customer.source !== "OWN") {
      const city = toCityName(customer.city);
      set("city", city);
      set("district", toDistrictName(city, customer.district));
      set(
        "address",
        [customer.address1, customer.address2].filter(Boolean).join(" ") || null,
      );
    }
  }

  /**
   * Seçilen firmanın bilinen bilgileri: adres (firmada yoksa), çalışan sayısı ve
   * görüşülen kişilerin tamamı. Dolu alanlara dokunulmaz.
   */
  function handleFirmDetails(contact: FirmContact, customer: CustomerOption) {
    const hasOwnLocation = customer.source !== "OWN" && (customer.city || customer.address1);
    if (!hasOwnLocation && !values.city && contact.city) {
      const city = toCityName(contact.city);
      set("city", city);
      set("district", toDistrictName(city, contact.district));
    }
    if (!hasOwnLocation && !(values.address ?? "").trim()) {
      const street = contact.street ?? contact.fullAddress;
      if (street) set("address", street);
    }

    const count = values.employeeCount;
    if (
      contact.employeeCount !== null &&
      (count === null || count === autoFilled.current.employeeCount)
    ) {
      set("employeeCount", contact.employeeCount);
      autoFilled.current.employeeCount = contact.employeeCount;
    }

    // Görüşülen kişiler: liste boşsa ya da önceki seçimden geldiyse
    if (
      contact.persons.length > 0 &&
      contact.personsFrom &&
      (!hasAnyContact(values.contactPersons) ||
        JSON.stringify(values.contactPersons) === autoFilled.current.contacts)
    ) {
      const persons: ContactPerson[] = formPersons(contact.persons).map((person) => ({
        ...EMPTY_CONTACT,
        fullName: person.fullName,
        role: person.role ?? "",
        phone: person.phone ?? "",
        email: person.email ?? "",
      }));
      set("contactPersons", persons);
      autoFilled.current.contacts = JSON.stringify(persons);
      setPrefillNote(
        `Görüşülen kişiler ${describeSource(contact.personsFrom)} getirildi. Değiştiyse düzeltin.`,
      );
    }
  }

  return (
    <FormSection id="bolum-firma" title="Firma bilgileri">
      <div className="grid grid-cols-1 gap-x-3 gap-y-2 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1 md:col-span-2">
          <label htmlFor="companyName" className="text-sm font-medium">
            Firma adı / ünvanı <span className="text-destructive">*</span>
          </label>
                    {manualCompanyName ? (
            <input
              id="companyName"
              type="text"
              value={values.companyName ?? ""}
              onChange={(event) => set("companyName", event.target.value)}
              placeholder="Firma adını / ünvanını yazın"
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors.companyName)}
              className={cn(inputClass, "h-9")}
            />
          ) : (
            <CustomerNameInput
              id="companyName"
              value={values.companyName ?? ""}
              onChange={(next) => {
                set("companyName", next);
                // Elle değiştirilen ad artık seçilen firmaya bağlı değil
                set("customerId", null);
              }}
              onSelectCustomer={handleSelectCustomer}
              onFirmDetails={handleFirmDetails}
              placeholder="Firma adını yazın veya listeden seçin"
              aria-invalid={Boolean(fieldErrors.companyName)}
            />
          )}

          {fieldErrors.companyName && (
            <p className="text-xs text-destructive">
              {fieldErrors.companyName}
            </p>
          )}
          {prefillNote && (
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <History className="mt-px size-3.5 shrink-0" aria-hidden />
              {prefillNote}
            </p>
          )}
        </div>
        <TextField
          id="naceCode"
          label="Sektör (NACE kodu)"
          value={values.naceCode}
          onChange={(next) => set("naceCode", next)}
          placeholder="Örn. 10.13.01"
          error={fieldErrors.naceCode}
        />
        <div className="flex min-w-0 flex-col gap-1">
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
            className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
          >
            <option value="">Seçiniz</option>
            {(Object.keys(HAZARD_LABELS) as HazardClass[]).map((key) => (
              <option key={key} value={key}>
                {HAZARD_LABELS[key]}
              </option>
            ))}
          </select>
        </div>
        <LocationFields
          city={values.city}
          district={values.district}
          onChange={(city, district) => {
            set("city", city);
            set("district", district);
          }}
        />
        <TextField
          id="address"
          label="Açık adres"
          multiline
          value={values.address}
          onChange={(next) => set("address", next)}
          placeholder="Mahalle, cadde / sokak, no"
          error={fieldErrors.address}
          className="md:col-span-2"
        />

        <PartnersField
          partners={values.partners}
          onChange={(next) => set("partners", next)}
          fieldErrors={fieldErrors}
        />

        <ContactPersonsField
          contacts={values.contactPersons}
          onChange={(next) => set("contactPersons", next)}
          fieldErrors={fieldErrors}
        />

        <TextField
          id="products"
          label="Üretilen ürün / ürün grupları"
          multiline
          value={values.products}
          onChange={(next) => set("products", next)}
          error={fieldErrors.products}
          className="md:col-span-2"
        />

        <div className="grid grid-cols-2 gap-3 md:col-span-2 md:grid-cols-4">
          {COUNT_FIELDS.map(({ key, label }) => (
            <TextField
              key={key}
              id={key}
              label={label}
              type="number"
              value={values[key]}
              onChange={(next) => set(key, toCount(next))}
              error={fieldErrors[key]}
            />
          ))}
        </div>
        <div className="md:col-span-2">
          <CheckupQuestion
            question={{
              key: "isInOSB",
              label: "Firma OSB (Organize Sanayi Bölgesi) içerisinde mi?",
            }}
            values={values}
            set={set}
            fieldErrors={fieldErrors}
          />
          <CheckupQuestion
            question={{
              key: "hasRAndDCenter",
              label: "Ar-Ge / Tasarım Merkeziniz var mı?",
              note: {
                key: "hasRAndDCenterNote",
                placeholder: "Açıklama",
              },
            }}
            values={values}
            set={set}
            fieldErrors={fieldErrors}
          />

          <CheckupQuestion
            question={{
              key: "hasTechnogirisimBadge",
              label: "Firmanızın Teknogirişim Rozeti var mı?",
              note: {
                key: "hasTechnogirisimBadgeNote",
                placeholder: "Açıklama",
              },
            }}
            values={values}
            set={set}
            fieldErrors={fieldErrors}
          />
        </div>
      </div>
    </FormSection>
  );
}

function PartnersField({
  partners,
  onChange,
  fieldErrors,
}: {
  partners: CheckupPartner[];
  onChange: (next: CheckupPartner[]) => void;
  fieldErrors: FieldErrors;
}) {
  function update(index: number, patch: Partial<CheckupPartner>) {
    onChange(partners.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  }

  return (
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
          onClick={() => onChange([...partners, { ...EMPTY_PARTNER }])}
          className="h-9 gap-1.5"
        >
          <Plus className="size-4" aria-hidden />
          Ortak ekle
        </Button>
      </div>

      {partners.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          Henüz ortak eklenmedi.
        </p>
      ) : (
        partners.map((partner, index) => (
          <div
            key={index}
            className="flex flex-wrap items-start gap-3 rounded-lg border border-border bg-background p-3"
          >
            <TextField
              id={`partner-${index}-name`}
              label="Ad soyad"
              value={partner.fullName}
              onChange={(next) => update(index, { fullName: next })}
              error={fieldErrors[`partners.${index}.fullName`]}
              className="flex-[2_1_200px]"
            />
            <TextField
              id={`partner-${index}-share`}
              label="Ortaklık yüzdesi (%)"
              type="number"
              value={partner.sharePercent}
              onChange={(next) =>
                update(index, { sharePercent: toCount(next) })
              }
              error={fieldErrors[`partners.${index}.sharePercent`]}
              className="flex-[1_1_120px]"
            />
            <TextField
              id={`partner-${index}-education`}
              label="Mezuniyet durumu"
              value={partner.education}
              onChange={(next) => update(index, { education: next })}
              placeholder="Örn. Lisans – Makine Müh."
              error={fieldErrors[`partners.${index}.education`]}
              className="flex-[2_1_200px]"
            />
            <button
              type="button"
              onClick={() => onChange(partners.filter((_, i) => i !== index))}
              aria-label={`${partner.fullName || "Ortağı"} sil`}
              className="mt-[30px] flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          </div>
        ))
      )}

      {fieldErrors.partners && (
        <p className="text-xs text-red-600 dark:text-red-400">{fieldErrors.partners}</p>
      )}
    </div>
  );
}

const CONTACT_FIELDS = [
  { key: "fullName", label: "Ad soyad", type: "text" },
  { key: "role", label: "Görevi", type: "text" },
  { key: "phone", label: "Telefon", type: "tel" },
  { key: "email", label: "E-posta", type: "email" },
] as const;

function ContactPersonsField({
  contacts,
  onChange,
  fieldErrors,
}: {
  contacts: ContactPerson[];
  onChange: (next: ContactPerson[]) => void;
  fieldErrors: FieldErrors;
}) {
  function update(index: number, patch: Partial<ContactPerson>) {
    onChange(contacts.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  return (
    <div
      id="contactPersons"
      className="flex scroll-mt-28 flex-col gap-3 md:col-span-2"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">Görüşülen kişiler</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 gap-1.5"
          onClick={() => onChange([...contacts, { ...EMPTY_CONTACT }])}
        >
          <Plus className="size-4" aria-hidden />
          Kişi ekle
        </Button>
      </div>

      {contacts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          Henüz görüşülen kişi eklenmedi.
        </p>
      ) : (
        contacts.map((person, index) => (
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
                onClick={() => onChange(contacts.filter((_, i) => i !== index))}
              >
                <Trash2 className="size-4" aria-hidden />
                Sil
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-x-3 gap-y-2 md:grid-cols-2">
              {CONTACT_FIELDS.map(({ key, label, type }) => (
                <TextField
                  key={key}
                  id={`contact-${index}-${key}`}
                  label={label}
                  required
                  type={type}
                  value={person[key]}
                  onChange={(next) => update(index, { [key]: next })}
                  error={fieldErrors[`contactPersons.${index}.${key}`]}
                />
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

// ===============================================================
// Soru bölümleri
// ===============================================================

export function KosgebSection(props: SectionProps) {
  return (
    <FormSection id="bolum-kosgeb" title="KOSGEB ve destekler">
      <QuestionList questions={KOSGEB_QUESTIONS} {...props} />
    </FormSection>
  );
}

export function IntellectualPropertySection(props: SectionProps) {
  return (
    <FormSection id="bolum-fikri-mulkiyet" title="Fikri mülkiyet ve hukuk">
      <QuestionList questions={IP_QUESTIONS} {...props} />
    </FormSection>
  );
}

export function TradeSection(props: SectionProps) {
  const { values, set, fieldErrors } = props;
  const [exportQuestion, ...otherQuestions] = TRADE_QUESTIONS;

  return (
    <FormSection id="bolum-dis-ticaret" title="Dış ticaret">
      <CheckupQuestion question={exportQuestion} {...props} />
      <TextField
        id="exportSharePercent"
        label="İhracatın satışlara oranı (%)"
        type="number"
        value={values.exportSharePercent}
        onChange={(next) => set("exportSharePercent", toCount(next))}
        placeholder="Örn. 35"
        error={fieldErrors.exportSharePercent}
        className="md:max-w-xs"
      />
      <TextField
        id="exportCountries"
        label="İhracat yaptığı ülkeler"
        multiline
        value={values.exportCountries}
        onChange={(next) => set("exportCountries", next)}
        error={fieldErrors.exportCountries}
      />
      <CheckupQuestion
        question={{
          key: "hasECommerce",
          label: "E-Ticaret Yapıyor musunuz?",
        }}
        {...props}
      />
      <QuestionList questions={otherQuestions} {...props} />
    </FormSection>
  );
}

export function QualitySection({ values, set, fieldErrors }: SectionProps) {
  function toggle(value: QualityCertificate) {
    const selected = values.qualityCertificates;
    set(
      "qualityCertificates",
      selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value],
    );
  }

  // "Diğer" işaretliyse yazı kutusu açılır; işaret kalkınca yazılan silinir
  const hasOther = values.otherQualityCertificates !== null;

  const tileClass = (isChecked: boolean) =>
    cn(
      "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors",
      isChecked
        ? "border-ring bg-accent text-accent-foreground"
        : "border-border bg-background hover:bg-secondary",
    );

  return (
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
            <label key={certificate.value} className={tileClass(isChecked)}>
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => toggle(certificate.value)}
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

        {/* Listede olmayan belgeler */}
        <label className={tileClass(hasOther)}>
          <input
            type="checkbox"
            checked={hasOther}
            onChange={() =>
              set("otherQualityCertificates", hasOther ? null : "")
            }
            className="size-4 accent-current"
          />
          <span className="flex flex-col">
            <span className="font-medium">Diğer</span>
            <span className="text-xs text-muted-foreground">
              Listede olmayan belgeler
            </span>
          </span>
        </label>
      </fieldset>

      {hasOther && (
        <TextField
          id="otherQualityCertificates"
          label="Diğer kalite belgeleri"
          hideLabel
          multiline
          rows={1}
          value={values.otherQualityCertificates}
          onChange={(next) => set("otherQualityCertificates", next)}
          placeholder="Diğer belgeler (ör. CE, ISO 13485, TSE)"
          error={fieldErrors.otherQualityCertificates}
        />
      )}
    </FormSection>
  );
}

export function DocumentsSection(props: SectionProps) {
  return (
    <FormSection id="bolum-belgeler" title="Belgeler">
      <QuestionList questions={DOCUMENT_QUESTIONS} {...props} />
    </FormSection>
  );
}

export function EmploymentSection(props: SectionProps) {
  const { values, set, fieldErrors } = props;

  return (
    <FormSection id="bolum-istihdam" title="İstihdam, uyum ve finans">
      <QuestionList questions={EMPLOYMENT_QUESTIONS} {...props} />

      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="annualRevenue" className="text-sm font-medium">
          Cirosu
        </label>

        <select
          id="annualRevenue"
          value={values.annualRevenue ?? ""}
          onChange={(event) => set("annualRevenue", event.target.value || null)}
          className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
        >
          <option value="">Seçiniz</option>
          {ANNUAL_REVENUE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        {fieldErrors.annualRevenue && (
          <p className="text-xs text-red-600 dark:text-red-400">{fieldErrors.annualRevenue}</p>
        )}
      </div>
    </FormSection>
  );
}

export function ProfileSection({
  hideConsultant = false,
  ...props
}: SectionProps & {
  /** true: "Danışman Görüşleri" görünmez (formu müşteri tek başına dolduruyor) */
  hideConsultant?: boolean;
}) {
  const { values, set, fieldErrors } = props;

  return (
    <FormSection id="bolum-profil" title="Firma profili">
      <CheckupQuestion question={GLOBAL_QUESTION} {...props} />
      <div className="grid grid-cols-1 gap-2">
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
      <CheckupQuestion question={TRAINING_QUESTION} {...props} />
      <div className="grid grid-cols-1 gap-3">
        <TextField
          id="companyOpinions"
          label="Firma Görüşleri"
          multiline
          rows={2}
          value={values.companyOpinions ?? ""}
          onChange={(next) => set("companyOpinions", next)}
          error={fieldErrors.companyOpinions}
        />

        {!hideConsultant && (
          <TextField
            id="consultantOpinions"
            label="Danışman Görüşleri"
            multiline
            rows={2}
            value={values.consultantOpinions ?? ""}
            onChange={(next) => set("consultantOpinions", next)}
            error={fieldErrors.consultantOpinions}
          />
        )}
      </div>
    </FormSection>
  );
}
