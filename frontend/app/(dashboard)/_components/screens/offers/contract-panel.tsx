"use client";

import { useState } from "react";
import { CircleAlert } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import {
  amountInWords,
  parsePrice,
  rangeUpper,
  saveOfferContract,
  type OfferContractKind,
  type OfferDetail,
} from "@/lib/offers";
import { cn } from "@/lib/utils";

import { ErrorNote, Field, fieldClass, SelectedMark } from "./offer-ui";

/**
 * Sözleşme oluştur / yeniden oluştur. Bilgiler tekliften gelir, değiştirilebilir.
 * Sözleşme oluşunca teklifin durumu "Sözleşme yapıldı" olur.
 */
export function ContractPanel({
  offer,
  today,
  onClose,
  onSaved,
}: {
  offer: OfferDetail;
  today: string;
  onClose: () => void;
  onSaved: (offer: OfferDetail) => void;
}) {
  const existing = offer.contract;
  const available = offer.contractOptions;

  const [kind, setKind] = useState<OfferContractKind | null>(
    existing?.kind ?? (available.length === 1 ? available[0].kind : null),
  );
  const option = available.find((item) => item.kind === kind) ?? null;
  // Kişi sayısına göre fiyatlı tekliflerde sözleşmeye kişi aralığı ve ilave kişi fiyatı da yazılır
  const sourceDetails = existing?.details ?? offer.details ?? null;
  const perPerson = sourceDetails?.pricing === "per_person";
  const askRange = perPerson && Boolean(option?.fields.includes("kisi_araligi"));
  const askExtra = perPerson && Boolean(option?.fields.includes("ilave_kisi_fiyati"));
  const [rangeText, setRangeText] = useState(sourceDetails?.kisi_araligi ?? "");
  const [extraText, setExtraText] = useState(
    sourceDetails?.ilave_kisi_fiyati !== undefined
      ? new Intl.NumberFormat("tr-TR").format(sourceDetails.ilave_kisi_fiyati)
      : "",
  );
  const [customerName, setCustomerName] = useState(existing?.customerName ?? offer.customerName);
  const [customerAddress, setCustomerAddress] = useState(
    existing?.customerAddress ?? offer.customerAddress ?? "",
  );
  const [priceText, setPriceText] = useState(
    new Intl.NumberFormat("tr-TR").format(existing?.price ?? offer.price),
  );
  const [contractDate, setContractDate] = useState(existing?.contractDate ?? today);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const price = parsePrice(priceText);
  const errors = {
    kind: serverErrors["kind"] ?? (tried && !kind ? "Sözleşme türünü seçin." : null),
    customerName:
      serverErrors["customerName"] ?? (tried && !customerName.trim() ? "Müşteri unvanı zorunludur." : null),
    customerAddress:
      serverErrors["customerAddress"] ??
      (tried && !customerAddress.trim() ? "Sözleşmede adres zorunludur." : null),
    price: serverErrors["price"] ?? (tried && !price ? "Bedeli girin." : null),
    contractDate: serverErrors["contractDate"] ?? (tried && !contractDate ? "Tarih zorunludur." : null),
    kisi_araligi:
      serverErrors["details.kisi_araligi"] ??
      (tried && askRange && rangeUpper(rangeText) === null ? "Kişi aralığını 1-5 gibi yazın." : null),
    ilave_kisi_fiyati:
      serverErrors["details.ilave_kisi_fiyati"] ??
      (tried && askExtra && extraText === "" ? "İlave kişi başı fiyatı girin." : null),
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    setServerErrors({});
    setError(null);
    if (!kind || !customerName.trim() || !customerAddress.trim() || !price || !contractDate) return;
    if ((askRange && rangeUpper(rangeText) === null) || (askExtra && extraText === "")) return;

    setIsSaving(true);
    try {
      onSaved(
        await saveOfferContract(offer.id, {
          kind,
          customerName: customerName.trim(),
          customerAddress: customerAddress.trim(),
          price,
          contractDate,
          details:
            askRange || askExtra
              ? {
                  pricing: "per_person",
                  ...(askRange ? { kisi_araligi: rangeText.trim() } : {}),
                  ...(askExtra ? { ilave_kisi_fiyati: parsePrice(extraText) ?? 0 } : {}),
                }
              : undefined,
        }),
      );
    } catch (err) {
      setServerErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Sözleşme oluşturulamadı.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <SidePanel label="Sözleşme oluştur" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">{existing ? "Sözleşmeyi yeniden oluştur" : "Sözleşme oluştur"}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {offer.usesNumber && <span className="font-mono">{offer.number} · </span>}
            {offer.type.name}
          </p>
        </div>

        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {error && <ErrorNote>{error}</ErrorNote>}
          {existing && (
            <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              Bu teklifin sözleşmesi var. Kaydedince eski sözleşme dosyasının yerine yenisi oluşturulur.
            </p>
          )}

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">
              Sözleşme türü <span className="text-destructive">*</span>
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {available.map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  aria-pressed={kind === item.kind}
                  onClick={() => setKind(item.kind)}
                  className={cn(
                    "relative flex min-h-14 flex-col items-start justify-center gap-0.5 rounded-xl border-2 px-3.5 py-2.5 pr-9 text-left transition-colors",
                    kind === item.kind
                      ? "border-primary bg-primary/10"
                      : "border-input hover:border-primary/40 hover:bg-secondary/60",
                  )}
                >
                  <SelectedMark selected={kind === item.kind} />
                  <span className="text-sm font-semibold">{item.label}</span>
                </button>
              ))}
            </div>
            {errors.kind && <span className="text-xs text-destructive">{errors.kind}</span>}
          </fieldset>

          <div className="flex flex-col gap-4 rounded-xl border border-border bg-secondary/30 p-4">
            <p className="text-xs font-medium text-muted-foreground">
              Tekliften gelen bilgiler · gerekirse değiştirebilirsiniz
            </p>
            <Field id="ct-name" label="Müşteri unvanı" required error={errors.customerName}>
              <input
                id="ct-name"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                className={cn(fieldClass, "h-10", errors.customerName ? "border-destructive" : "border-input")}
              />
            </Field>
            <Field id="ct-address" label="Müşteri adresi" required error={errors.customerAddress}>
              <textarea
                id="ct-address"
                rows={2}
                value={customerAddress}
                onChange={(event) => setCustomerAddress(event.target.value)}
                className={cn(
                  fieldClass,
                  "resize-y py-2.5 leading-relaxed",
                  errors.customerAddress ? "border-destructive" : "border-input",
                )}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="ct-price"
                label={perPerson ? "Taban fiyat (kişi aralığı için)" : "Hizmet bedeli"}
                required
                error={errors.price}
              >
                <div className="flex h-10 items-center overflow-hidden rounded-lg border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
                  <input
                    id="ct-price"
                    inputMode="numeric"
                    value={priceText}
                    onChange={(event) => {
                      const amount = parsePrice(event.target.value);
                      setPriceText(amount ? new Intl.NumberFormat("tr-TR").format(amount) : "");
                    }}
                    className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm font-semibold outline-none"
                  />
                  <span className="px-3 text-xs text-muted-foreground">TL + KDV</span>
                </div>
              </Field>
              <Field id="ct-date" label="Sözleşme tarihi" required error={errors.contractDate}>
                <input
                  id="ct-date"
                  type="date"
                  value={contractDate}
                  onChange={(event) => setContractDate(event.target.value)}
                  className={cn(fieldClass, "h-10", errors.contractDate ? "border-destructive" : "border-input")}
                />
              </Field>
            </div>
            {(askRange || askExtra) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {askRange && (
                  <Field id="ct-range" label="Kişi aralığı" required error={errors.kisi_araligi}>
                    <input
                      id="ct-range"
                      value={rangeText}
                      onChange={(event) => setRangeText(event.target.value.replace(/[^\d\s-]/g, ""))}
                      placeholder="1-5"
                      className={cn(fieldClass, "h-10", errors.kisi_araligi ? "border-destructive" : "border-input")}
                    />
                  </Field>
                )}
                {askExtra && (
                  <Field id="ct-extra" label="İlave kişi başı fiyat" required error={errors.ilave_kisi_fiyati}>
                    <div className="flex h-10 items-center overflow-hidden rounded-lg border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
                      <input
                        id="ct-extra"
                        inputMode="numeric"
                        value={extraText}
                        onChange={(event) => {
                          const digits = event.target.value.replace(/\D/g, "");
                          setExtraText(digits ? new Intl.NumberFormat("tr-TR").format(Number(digits)) : "");
                        }}
                        className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
                      />
                      <span className="px-3 text-xs text-muted-foreground">TL + KDV</span>
                    </div>
                  </Field>
                )}
              </div>
            )}
            {price && !perPerson && (
              <p className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
                Sözleşmede: <strong>{priceText} ({amountInWords(price)}) TL</strong>
              </p>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" className="h-10 px-5 font-semibold" disabled={isSaving || available.length === 0}>
            {isSaving ? "Oluşturuluyor…" : existing ? "Yeniden oluştur" : "Sözleşmeyi oluştur"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
