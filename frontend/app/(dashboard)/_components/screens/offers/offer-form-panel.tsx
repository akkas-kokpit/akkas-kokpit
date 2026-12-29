"use client";

import { useEffect, useMemo, useState } from "react";

import { CustomerNameInput } from "@/components/customer-name-input";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import { describeSource, formPerson, registryIdOf, type FirmContact } from "@/lib/customers";

import {
  amountInWords,
  computeTotal,
  createOffer,
  fetchNextOfferNumber,
  fetchOfferOptions,
  fetchOfferVisits,
  formatDay,
  parsePrice,
  priceUnitHint,
  updateOffer,
  type OfferDetail,
  formatPrice,
  HAZARD_CLASSES,
  PAYMENT_PERIODS,
  PRICING_MODE_LABELS,
  rangeUpper,
  type DetailField,
  type OfferDetails,
  type OfferOptions,
  type OfferPriceUnit,
  type PricingMode,
  type OfferVisit,
} from "@/lib/offers";
import { cn } from "@/lib/utils";

import { useSimilarFirmGuard } from "../../similar-firm-guard";
import { ErrorNote, Field, fieldClass, SelectedMark } from "./offer-ui";

/**
 * Yeni teklif / teklifi düzenle (sağdan açılan panel).
 * Sırasıyla alan, teklif türü, firma ve fiyat; firma seçilince unvan ve adres,
 * alan seçilince sıradaki teklif no ve bugünün tarihi kendiliğinden dolar.
 * Geçerlilik süresi şablonda sabittir, burada sorulmaz.
 */
export function OfferFormPanel({
  offer,
  onClose,
  onSaved,
}: {
  /** Doluysa düzenleme */
  offer?: OfferDetail;
  onClose: () => void;
  onSaved: (offer: OfferDetail) => void;
}) {
  const isEdit = Boolean(offer);

  const [options, setOptions] = useState<OfferOptions | null>(null);
  const [visits, setVisits] = useState<OfferVisit[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [areaId, setAreaId] = useState<number | null>(offer?.area.id ?? null);
  const [typeId, setTypeId] = useState<number | null>(offer?.type.id ?? null);
  const [customerId, setCustomerId] = useState<number | null>(offer?.customerId ?? null);
  // Listeden seçilmeden yazılan firma için kaydetmeden önce "benzer firma var" sorusu
  const { confirmFirm, similarFirmDialog } = useSimilarFirmGuard();
  const [customerName, setCustomerName] = useState(offer?.customerName ?? "");
  const [customerAddress, setCustomerAddress] = useState(offer?.customerAddress ?? "");
  const [number, setNumber] = useState(offer?.number ?? "");
  /** Otomatik önerilen numara; kişi değiştirmediyse sunucu sıradakini verir */
  const [suggestedNumber, setSuggestedNumber] = useState<string | null>(null);
  const [offerDate, setOfferDate] = useState(offer?.offerDate ?? "");
  const [priceText, setPriceText] = useState(
    offer ? new Intl.NumberFormat("tr-TR").format(offer.price) : "",
  );
  const [salesVisitId, setSalesVisitId] = useState<number | null>(offer?.salesVisit?.id ?? null);
  /** Kişi ziyareti kendisi seçtiyse firma adına göre otomatik seçim yapılmaz */
  const [visitTouched, setVisitTouched] = useState(Boolean(offer));
  
  // Firmada görüşülen kişi (isteğe bağlı): firma seçilince Kokpit'te kayıtlıysa dolar
  const [contactName, setContactName] = useState(offer?.contactName ?? "");
  const [contactPhone, setContactPhone] = useState(offer?.contactPhone ?? "");
  const [contactEmail, setContactEmail] = useState(offer?.contactEmail ?? "");
  /** Otomatik dolduysa nereden geldiği; kişi elle yazınca boşalır */
  const [contactNote, setContactNote] = useState<string | null>(null);
  const contactEmpty = !contactName.trim() && !contactPhone.trim() && !contactEmail.trim();
  const contactEmailInvalid =
    Boolean(contactEmail.trim()) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim());

  /** Kişi bilgisini doldurur; kişi elle yazdıysa üzerine yazmaz */
  function fillContact(
    person: { fullName: string | null; phone: string | null; email: string | null } | null,
    note: string | null,
  ) {
    if (!contactEmpty && contactNote === null) return;
    setContactName(person?.fullName ?? "");
    setContactPhone(person?.phone ?? "");
    setContactEmail(person?.email ?? "");
    setContactNote(person ? note : null);
  }

  /** Firma seçilince Kokpit'te kayıtlı ilk yetkili */
  function fillContactFromFirm(contact: FirmContact | null) {
    const person = contact?.persons[0] ? formPerson(contact.persons[0]) : null;
    if (!contact || !person) return;
       fillContact(
      person,
      contact.personsFrom
        ? `${describeSource(contact.personsFrom)} dolduruldu.`
        : "Kokpit'teki firma kaydından dolduruldu.",
    );
  }

  // Şablona göre sorulan ek bilgiler (OSGB)
  // Fiyat şekli: kişi aralığı + ilave kişi ya da kişi başı (sabit fiyat şimdilik kapalı)
  const [pricing, setPricing] = useState<PricingMode>(
    offer?.details?.pricing === "unit" ? "unit" : "per_person",
  );
  /** ProKVK: fiyat aylık mı yıllık mı (teklifte seçilen yazar) */
  const [period, setPeriod] = useState(offer?.details?.odeme_donemi ?? "Aylık");
  const [hazard, setHazard] = useState(offer?.details?.tehlike_sinifi ?? "");
  const [employeesText, setEmployeesText] = useState(
    offer?.details?.calisan_sayisi ? String(offer.details.calisan_sayisi) : "",
  );
  const [rangeText, setRangeText] = useState(offer?.details?.kisi_araligi ?? "");
  const [extraPriceText, setExtraPriceText] = useState(
    offer?.details?.ilave_kisi_fiyati !== undefined && offer?.details?.ilave_kisi_fiyati !== null
      ? new Intl.NumberFormat("tr-TR").format(offer.details.ilave_kisi_fiyati)
      : "",
  );

  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    fetchOfferOptions()
      .then((data) => {
        setOptions(data);
        if (!offer) {
          setOfferDate(data.today);
          // Tek alan varsa doğrudan o seçili gelir
          if (data.areas.length === 1) setAreaId(data.areas[0].id);
        }
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Bilgiler yüklenemedi."));
    fetchOfferVisits()
      .then(setVisits)
      .catch(() => setVisits([]));
  }, [offer]);

  const area = options?.areas.find((item) => item.id === areaId) ?? null;
  const type = area?.types.find((item) => item.id === typeId) ?? null;
  const priceUnit: OfferPriceUnit | null = offer?.priceUnit ?? type?.priceUnit ?? null;
  const fields: DetailField[] = offer?.fields ?? type?.fields ?? [];
  const perPersonPricing = offer?.perPersonPricing ?? type?.perPersonPricing ?? false;
  /** Teklif no belgede yazmıyorsa sorulmaz; Kokpit sıradaki numarayı kendisi verir */
  const showNumber = offer?.usesNumber ?? type?.usesNumber ?? true;
  const perPerson = perPersonPricing && pricing === "per_person";
  /** Kişi başı fiyat: yalnızca kişi başı tutar sorulur; aralık, ilave ve toplam yok */
  const unitPricing = perPersonPricing && pricing === "unit";
  const askPeriod = fields.includes("odeme_donemi");

  // Alan değişince: tek tür varsa o seçilsin, sıradaki numara gelsin
  useEffect(() => {
    if (isEdit || !area) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTypeId(area.types.length === 1 ? area.types[0].id : null);
    let cancelled = false;
    fetchNextOfferNumber(area.id)
      .then((next) => {
        if (cancelled) return;
        setSuggestedNumber(next);
        setNumber(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [area, isEdit]);

  // Düzenlemede, teklifin bağlı olduğu ziyaret listede yoksa da seçili görünsün
  const visitOptions = useMemo(() => {
    const list = [...visits];
    if (offer?.salesVisit && !list.some((visit) => visit.id === offer.salesVisit!.id)) {
      list.unshift(offer.salesVisit);
    }
    return list;
  }, [visits, offer]);

  /**
   * Firma adına göre aynı firmanın en son ziyaretini bulur.
   * "Kuzey Tekstil" ziyareti, "KUZEY TEKSTİL SANAYİ A.Ş." unvanıyla eşleşir.
   */
  function matchVisit(name: string): OfferVisit | null {
    const fold = (value: string) =>
      value.toLocaleLowerCase("tr-TR").replace(/[^0-9a-zçğıöşü]+/g, " ").trim();
    const target = fold(name);
    if (target.length < 3) return null;
    return (
      visits.find((visit) => {
        const firm = fold(visit.firmName);
        return firm.length >= 3 && (target.includes(firm) || firm.includes(target));
      }) ?? null
    );
  }

  /** Firma değişince, kişi ziyareti elle seçmediyse uygun ziyaret seçilir */
  function linkVisitFor(name: string) {
    if (visitTouched) return;
    const visit = matchVisit(name);
    setSalesVisitId(visit?.id ?? null);
    // Adres boşsa ziyaretteki adres kullanılır
    if (visit?.address && !customerAddress.trim()) setCustomerAddress(visit.address);
  }

  const price = parsePrice(priceText);
  const employees = Number(employeesText) || null;
  const extraPrice = extraPriceText === "" ? null : (parsePrice(extraPriceText) ?? 0);
  const details: OfferDetails | undefined =
    fields.length === 0
      ? undefined
      : {
          ...(perPersonPricing ? { pricing } : {}),
          ...(askPeriod ? { odeme_donemi: period } : {}),
          ...(fields.includes("tehlike_sinifi") ? { tehlike_sinifi: hazard } : {}),
          ...(fields.includes("calisan_sayisi") && employees ? { calisan_sayisi: employees } : {}),
          ...(perPerson && fields.includes("kisi_araligi") ? { kisi_araligi: rangeText.trim() } : {}),
          ...(perPerson && fields.includes("ilave_kisi_fiyati") && extraPrice !== null
            ? { ilave_kisi_fiyati: extraPrice }
            : {}),
        };
  const total = details && price ? computeTotal(price, details) : null;
  const detailErrors = {
    tehlike_sinifi:
      serverErrors["details.tehlike_sinifi"] ??
      (tried && fields.includes("tehlike_sinifi") && !hazard ? "Tehlike sınıfını seçin." : null),
    calisan_sayisi:
      serverErrors["details.calisan_sayisi"] ??
      (tried && fields.includes("calisan_sayisi") && !employees ? "Çalışan sayısını girin." : null),
    kisi_araligi:
      serverErrors["details.kisi_araligi"] ??
      (tried && perPerson && fields.includes("kisi_araligi") && rangeUpper(rangeText) === null
        ? "Kişi aralığını 1-5 gibi yazın."
        : null),
    ilave_kisi_fiyati:
      serverErrors["details.ilave_kisi_fiyati"] ??
      (tried && perPerson && fields.includes("ilave_kisi_fiyati") && extraPrice === null
        ? "İlave kişi başı fiyatı girin."
        : null),
  };
  const errors = {
    typeId:
      serverErrors["typeId"] ?? (tried && !isEdit && !typeId ? "Teklif türünü seçin." : null),
    customerName:
      serverErrors["customerName"] ?? (tried && !customerName.trim() ? "Müşteri unvanı zorunludur." : null),
    number: serverErrors["number"] ?? (tried && showNumber && !number.trim() ? "Teklif no zorunludur." : null),
    offerDate: serverErrors["offerDate"] ?? (tried && !offerDate ? "Teklif tarihi zorunludur." : null),
    price: serverErrors["price"] ?? (tried && !price ? "Fiyatı girin." : null),
    contactEmail: serverErrors["contactEmail"] ?? (contactEmailInvalid ? "Geçersiz e-posta adresi." : null),
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    setServerErrors({});
    setError(null);

    if ((!isEdit && !typeId) || !customerName.trim() || (showNumber && !number.trim()) || !offerDate || !price)
      return;
    if (contactEmailInvalid) return;
    if (Object.values(detailErrors).some(Boolean)) return;
    if (fields.includes("tehlike_sinifi") && !hazard) return;
    if (fields.includes("calisan_sayisi") && !employees) return;
    if (perPerson && fields.includes("kisi_araligi") && rangeUpper(rangeText) === null) return;
    if (perPerson && fields.includes("ilave_kisi_fiyati") && extraPrice === null) return;

    setIsSaving(true);

    // Firma listeden seçilmediyse ve ad değiştiyse: benzer kayıtlı firma var mı?
    let finalName = customerName.trim();
    let finalCustomerId = customerId;
    let finalAddress = customerAddress.trim();
    if (finalCustomerId === null && finalName !== (offer?.customerName ?? "").trim()) {
      const answer = await confirmFirm(finalName);
      if (answer === "cancel") {
        setIsSaving(false);
        return;
      }
      if (answer !== "new") {
        finalName = answer.name;
        finalCustomerId = registryIdOf(answer);
        if (!finalAddress && answer.fullAddress) finalAddress = answer.fullAddress;
        setCustomerName(finalName);
        setCustomerId(finalCustomerId);
        setCustomerAddress(finalAddress);
      }
    }

    const input = {
      customerId: finalCustomerId,
      customerName: finalName,
      customerAddress: finalAddress || null, 
      contactName: contactName.trim() || null,
      contactPhone: contactPhone.trim() || null,
      contactEmail: contactEmail.trim() || null,
      // Önerilen numara değiştirilmediyse sunucu o anki sıradaki numarayı verir
      number:
        !showNumber
          ? isEdit
            ? offer!.number
            : null
          : !isEdit && number.trim() === suggestedNumber
            ? null
            : number.trim(),
      offerDate,
      price,
      salesVisitId,
      details,
    };

    try {
      const saved = offer ? await updateOffer(offer.id, input) : await createOffer({ ...input, typeId: typeId! });
      onSaved(saved);
    } catch (err) {
      setServerErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Teklif kaydedilemedi.");
    } finally {
      setIsSaving(false);
    }
  }

  const step = (n: number, text: string) => (
    <>
      <span className="mr-1.5 text-muted-foreground">{n} ·</span>
      {text}
    </>
  );

  return (
    <SidePanel zoom={0.75} label={isEdit ? "Teklifi düzenle" : "Yeni teklif"} onClose={onClose} size="lg">
      <form onSubmit={submit} noValidate className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">{isEdit ? "Teklifi düzenle" : "Yeni teklif"}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {isEdit
              ? "Değişiklikler kaydedilince teklif dosyası yeniden oluşturulur."
              : "Alanı ve firmayı seçin, fiyatı girin; gerisi otomatik dolar."}
          </p>
        </div>

        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {loadError && <ErrorNote>{loadError}</ErrorNote>}
          {error && <ErrorNote>{error}</ErrorNote>}

          {/* 1-2: Alan ve teklif türü */}
          {isEdit ? (
            <div className="rounded-xl bg-secondary/50 px-4 py-3 text-sm">
              <span className="text-muted-foreground">Alan / teklif türü: </span>
              <span className="font-medium">
                {offer!.area.name} · {offer!.type.name}
              </span>
            </div>
          ) : (
            <>
              {options && options.areas.length === 0 && (
                <ErrorNote>
                  Henüz şablonu yüklenmiş bir teklif türü yok. Teklif alanları ekranından ekleyin.
                </ErrorNote>
              )}
              {options && options.areas.length > 1 && (
                <Field id="offer-area" label={step(1, "Alan")} required>
                  <select
                    id="offer-area"
                    value={areaId ?? ""}
                    onChange={(event) => setAreaId(event.target.value ? Number(event.target.value) : null)}
                    className={cn(fieldClass, "h-10 border-input")}
                  >
                    <option value="">Alan seçin…</option>
                    {options.areas.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {options && options.areas.length === 1 && (
                <div className="text-sm">
                  <span className="text-muted-foreground">{step(1, "Alan")}: </span>
                  <span className="font-semibold">{options.areas[0].name}</span>
                </div>
              )}

              {area && area.types.length > 1 && (
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="mb-1.5 text-sm font-medium">
                    {step(2, "Teklif türü")} <span className="text-destructive">*</span>
                  </legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {area.types.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={typeId === item.id}
                        onClick={() => setTypeId(item.id)}
                        className={cn(
                          "relative flex min-h-16 flex-col items-start gap-0.5 rounded-xl border-2 px-3.5 py-2.5 pr-9 text-left transition-colors",
                          typeId === item.id
                            ? "border-primary bg-primary/10"
                            : "border-input hover:border-primary/40 hover:bg-secondary/60",
                        )}
                      >
                        <SelectedMark selected={typeId === item.id} />
                        <span className="text-sm font-semibold">{item.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {priceUnitHint(
                            item.priceUnit,
                            item.fields.includes("odeme_donemi") ? "Aylık / Yıllık" : null,
                          )}
                          {item.hasContract ? " · sözleşme yapılabilir" : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                  {errors.typeId && <span className="text-xs text-destructive">{errors.typeId}</span>}
                </fieldset>
              )}
              {area && area.types.length === 1 && (
                <div className="text-sm">
                  <span className="text-muted-foreground">{step(2, "Teklif türü")}: </span>
                  <span className="font-semibold">{area.types[0].name}</span>
                </div>
              )}
            </>
          )}

          {/* 3: Firma */}
          <Field
            id="offer-customer"
            label={isEdit ? "Müşteri unvanı" : step(3, "Firma")}
            required
            error={errors.customerName}
            hint="Yazdıkça firma listesinden öneri gelir. Listede yoksa unvanı yazmanız yeterli; kaydedince firma listesine eklenir."
          >
            <CustomerNameInput
              id="offer-customer"
              value={customerName}
              onChange={(value) => {
                setCustomerName(value);
                // Elle değiştirilen unvan artık listedeki firmaya bağlı değil
                setCustomerId(null);
                linkVisitFor(value);                // Firma değişti: otomatik dolan kişi bilgisi temizlenir
                if (contactNote !== null) fillContact(null, null);
              }}
              onSelectCustomer={(customer) => {
                setCustomerId(registryIdOf(customer));
                setCustomerName(customer.name);
                if (customer.fullAddress) setCustomerAddress(customer.fullAddress);
                linkVisitFor(customer.name);
              }}
              onFirmDetails={(contact) => {
                // Adres hâlâ boşsa önceki ziyaret / Check-Up kaydından
                const address = contact.fullAddress;
                if (address) {
                  setCustomerAddress((current) => (current.trim() ? current : address));
                }    fillContactFromFirm(contact);
              }}
              placeholder="Firma adı yazın…"
              aria-invalid={Boolean(errors.customerName)}
              className={cn("h-10", errors.customerName && "border-destructive")}
            />
          </Field>

          <Field
            id="offer-address"
            label="Müşteri adresi"
            error={serverErrors["customerAddress"]}
            hint="Firma seçilince dolar. Sözleşmede kullanılır; teklifte gerekmez."
          >
            <textarea
              id="offer-address"
              rows={2}
              value={customerAddress}
              onChange={(event) => setCustomerAddress(event.target.value)}
              className={cn(fieldClass, "resize-y border-input py-2.5 leading-relaxed")}
            />
          </Field>
          <Field
            id="offer-contact-name"
            label="İlgili kişi"
            hint={contactNote ?? "Firmada görüşülen kişi. Firma seçilince Kokpit'te kayıtlıysa dolar; yoksa siz yazın."}
          >
            <input
              id="offer-contact-name"
              value={contactName}
              onChange={(event) => {
                setContactName(event.target.value);
                setContactNote(null);
              }}
              className={cn(fieldClass, "h-10 border-input")}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="offer-contact-phone" label="Telefon">
              <input
                id="offer-contact-phone"
                type="tel"
                value={contactPhone}
                onChange={(event) => {
                  setContactPhone(event.target.value);
                  setContactNote(null);
                }}
                placeholder="0 532 000 00 00"
                className={cn(fieldClass, "h-10 border-input")}
              />
            </Field>
            <Field id="offer-contact-email" label="E-posta" error={errors.contactEmail}>
              <input
                id="offer-contact-email"
                type="email"
                value={contactEmail}
                onChange={(event) => {
                  setContactEmail(event.target.value);
                  setContactNote(null);
                }}
                aria-invalid={Boolean(errors.contactEmail)}
                placeholder="ornek@firma.com"
                className={cn(fieldClass, "h-10", errors.contactEmail ? "border-destructive" : "border-input")}
              />
            </Field>
          </div>

          <div className={cn("grid gap-4", showNumber && "sm:grid-cols-2")}>
            {showNumber && (
              <Field
                id="offer-number"
                label="Teklif no"
                required
                error={errors.number}
                hint={
                  !isEdit && number === suggestedNumber
                    ? "Sıradaki numara. İsterseniz değiştirebilirsiniz."
                    : "Kullanılmış bir numara girilemez."
                }
              >
                <input
                  id="offer-number"
                  value={number}
                  onChange={(event) => setNumber(event.target.value.toLocaleUpperCase("tr-TR"))}
                  aria-invalid={Boolean(errors.number)}
                  className={cn(fieldClass, "h-10 font-mono", errors.number ? "border-destructive" : "border-input")}
                />
              </Field>
            )}
            <Field id="offer-date" label="Teklif tarihi" required error={errors.offerDate}>
              <input
                id="offer-date"
                type="date"
                value={offerDate}
                onChange={(event) => setOfferDate(event.target.value)}
                aria-invalid={Boolean(errors.offerDate)}
                className={cn(fieldClass, "h-10", errors.offerDate ? "border-destructive" : "border-input")}
              />
            </Field>
          </div>

          {/* Şablona göre ek bilgiler (OSGB) */}
          {fields.some((field) => field !== "odeme_donemi") && (
            <div className="flex flex-col gap-4 rounded-xl border border-border bg-secondary/30 p-4">
              {perPersonPricing && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span id="offer-pricing-label" className="text-sm font-medium">
                    Fiyatlandırma
                  </span>
                  <div
                    role="radiogroup"
                    aria-labelledby="offer-pricing-label"
                    className="flex rounded-md bg-secondary p-0.5"
                  >
                    {(["per_person", "unit"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={pricing === mode}
                        onClick={() => setPricing(mode)}
                        className={cn(
                          "h-8 rounded px-3 text-sm font-medium transition-colors",
                          pricing === mode
                            ? "bg-primary font-semibold text-primary-foreground shadow-sm"
                            : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                        )}
                      >
                        {PRICING_MODE_LABELS[mode]}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Alanlar ikişerli satırlarda: tehlike sınıfı, (kişi aralığı), fiyatlar */}
              <div className="grid gap-4 sm:grid-cols-2">
                {fields.includes("tehlike_sinifi") && (
                  <Field id="offer-hazard" label="Tehlike sınıfı" required error={detailErrors.tehlike_sinifi}>
                    <select
                      id="offer-hazard"
                      value={hazard}
                      onChange={(event) => setHazard(event.target.value)}
                      className={cn(fieldClass, "h-10", detailErrors.tehlike_sinifi ? "border-destructive" : "border-input")}
                    >
                      <option value="">Seçin…</option>
                      {(options?.hazardClasses ?? HAZARD_CLASSES).map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}

                {perPerson && fields.includes("kisi_araligi") && (
                  <Field
                    id="offer-range"
                    label="Kişi aralığı"
                    required
                    error={detailErrors.kisi_araligi}
                    hint="Taban fiyatın geçerli olduğu kişi sayısı"
                  >
                    <input
                      id="offer-range"
                      value={rangeText}
                      onChange={(event) => setRangeText(event.target.value.replace(/[^\d\s-]/g, ""))}
                      placeholder="1-5"
                      className={cn(fieldClass, "h-10", detailErrors.kisi_araligi ? "border-destructive" : "border-input")}
                    />
                  </Field>
                )}

                {perPersonPricing && (
                  <Field
                    id="offer-price"
                    label={unitPricing ? "Kişi başı fiyat" : "Taban fiyat"}
                    required
                    error={errors.price}
                    hint={
                      unitPricing
                        ? price
                          ? `Belgede: "KİŞİ BAŞI ${new Intl.NumberFormat("tr-TR").format(price)} TL + KDV"`
                          : "Kişi başı aylık ücret"
                        : "Kişi aralığı için aylık"
                    }
                  >
                    <div
                      className={cn(
                        "flex h-10 items-center overflow-hidden rounded-lg border-2 bg-background focus-within:ring-2 focus-within:ring-ring",
                        errors.price ? "border-destructive" : "border-primary/60",
                      )}
                    >
                      <input
                        id="offer-price"
                        inputMode="numeric"
                        value={priceText}
                        onChange={(event) => {
                          const amount = parsePrice(event.target.value);
                          setPriceText(amount ? new Intl.NumberFormat("tr-TR").format(amount) : "");
                        }}
                        aria-invalid={Boolean(errors.price)}
                        className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm font-semibold outline-none"
                      />
                      <span className="px-3 text-xs text-muted-foreground">TL + KDV</span>
                    </div>
                  </Field>
                )}

                {perPerson && fields.includes("ilave_kisi_fiyati") && (
                  <Field id="offer-extra" label="İlave kişi başı fiyat" required error={detailErrors.ilave_kisi_fiyati}>
                    <div className="flex h-10 items-center overflow-hidden rounded-lg border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
                      <input
                        id="offer-extra"
                        inputMode="numeric"
                        value={extraPriceText}
                        onChange={(event) => {
                          const digits = event.target.value.replace(/\D/g, "");
                          setExtraPriceText(digits ? new Intl.NumberFormat("tr-TR").format(Number(digits)) : "");
                        }}
                        className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
                      />
                      <span className="px-3 text-xs text-muted-foreground">TL + KDV</span>
                    </div>
                  </Field>
                )}

                {/* Yalnızca şablonunda {calisan_sayisi} geçen eski şablonlarda sorulur */}
                {fields.includes("calisan_sayisi") && (
                  <Field id="offer-employees" label="Çalışan sayısı" required error={detailErrors.calisan_sayisi}>
                    <input
                      id="offer-employees"
                      inputMode="numeric"
                      value={employeesText}
                      onChange={(event) => setEmployeesText(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      className={cn(fieldClass, "h-10", detailErrors.calisan_sayisi ? "border-destructive" : "border-input")}
                    />
                  </Field>
                )}
                {perPerson && fields.includes("calisan_sayisi") && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium">Toplam</span>
                    <div
                      aria-live="polite"
                      className="flex h-10 items-center justify-between rounded-lg bg-primary/10 px-3 text-sm"
                    >
                      <span className="font-semibold">{total !== null ? formatPrice(total) : "—"}</span>
                      <span className="text-xs text-muted-foreground">aylık + KDV</span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {employees ?? 0} kişi · otomatik hesaplanır
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4: Fiyat (OSGB'de fiyatlar yukarıdaki kutuda) */}
          {!perPersonPricing && (
            <Field
              id="offer-price"
              label={
                perPerson
                  ? "Taban fiyat (kişi aralığı için)"
                  : isEdit
                    ? "Fiyat"
                    : step(4, "Fiyat")
              }
              required
              error={errors.price}
              hint={
                perPerson && total !== null
                  ? `Toplam: ${formatPrice(total)} (${employees ?? 0} kişi)`
                  : price
                    ? `Yazıyla: ${amountInWords(price)} TL${askPeriod ? ` · teklifte "${period}" yazar` : ""}`
                    : "Teklifte ve sözleşmede bu tutar kullanılır."
              }
            >
              <div
                className={cn(
                  "flex h-11 items-center overflow-hidden rounded-lg border-2 bg-background focus-within:ring-2 focus-within:ring-ring",
                  errors.price ? "border-destructive" : "border-primary/60",
                )}
              >
                <input
                  id="offer-price"
                  inputMode="numeric"
                  value={priceText}
                  onChange={(event) => {
                    const amount = parsePrice(event.target.value);
                    setPriceText(amount ? new Intl.NumberFormat("tr-TR").format(amount) : "");
                  }}
                  aria-invalid={Boolean(errors.price)}
                  placeholder="Tutarı girin"
                  className="h-full min-w-0 flex-1 bg-transparent px-3 text-base font-semibold outline-none"
                />
                {askPeriod ? (
                  <div className="flex items-center gap-2 pr-1.5">
                    <span className="text-sm text-muted-foreground">TL</span>
                    <div role="radiogroup" aria-label="Ödeme dönemi" className="flex rounded-md bg-secondary p-0.5">
                      {PAYMENT_PERIODS.map((item) => (
                        <button
                          key={item}
                          type="button"
                          role="radio"
                          aria-checked={period === item}
                          onClick={() => setPeriod(item)}
                          className={cn(
                            "h-8 rounded px-3 text-sm font-medium transition-colors",
                            period === item
                              ? "bg-primary font-semibold text-primary-foreground shadow-sm"
                              : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                          )}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="px-3 text-sm whitespace-nowrap text-muted-foreground">
                    TL{priceUnit ? ` · ${priceUnitHint(priceUnit)}` : ""}
                  </span>
                )}
              </div>
            </Field>
          )}

          {/* Son 4 ayda ziyaret kaydı yoksa sorulmaz */}
          {visitOptions.length > 0 && (
            <Field
              id="offer-visit"
              label={
                <>
                  İlgili ziyaret <span className="font-normal text-muted-foreground">(isteğe bağlı)</span>
                </>
              }
              error={serverErrors["salesVisitId"]}
              hint="Seçilirse ziyaretteki e-posta ve telefon gönderimde hazır gelir."
            >
              <select
                id="offer-visit"
                value={salesVisitId ?? ""}
                onChange={(event) => {
                  setVisitTouched(true);
                  const id = event.target.value ? Number(event.target.value) : null;
                  setSalesVisitId(id);
                  // Firma henüz yazılmadıysa ziyaretten dolsun
                  const visit = visitOptions.find((item) => item.id === id);
                  if (visit && !customerName.trim()) setCustomerName(visit.firmName);
                  if (visit?.address && !customerAddress.trim()) setCustomerAddress(visit.address);

                  if (visit && contactEmpty) {
                    fillContact(
                      { fullName: visit.contactName, phone: visit.phone, email: visit.email },
                      "İlgili ziyaret kaydından dolduruldu.",
                    );
                  }
                }}
                className={cn(fieldClass, "h-10 border-input")}
              >
                <option value="">Ziyaret seçilmedi</option>
                {visitOptions.map((visit) => (
                  <option key={visit.id} value={visit.id}>
                    {formatDay(visit.date)} · {visit.firmName}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" className="h-10 px-5 font-semibold" disabled={isSaving || !options}>
            {isSaving ? "Kaydediliyor…" : isEdit ? "Kaydet" : "Teklifi oluştur"}
          </Button>
        </div>
        {similarFirmDialog}
      </form>
    </SidePanel>
  );
}
