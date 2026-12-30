"use client";

import { useEffect, useState } from "react";

import { type LegalOwner } from "@/lib/legal";
import { normalizeCompanyName } from "@/lib/checkups";
import { registryIdOf, searchCustomers } from "@/lib/customers";
import { searchLegalDebtCustomers } from "@/lib/legal-debt";
import { cn } from "@/lib/utils";

import { inputClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { Field, readableError } from "./legal-ui";

/** Aramadan bağımsız, hep önerilenler: grup firmaları */
export type OwnerGroup = { label: string; items: LegalOwner[] };

const lower = (value: string) => value.trim().toLocaleLowerCase("tr");
type Found = { query: string; items: (LegalOwner & { units: string })[]; error?: string };

/**
 * Müşteri ziyareti eklerken çıkan firmalar: firma kaydı ve (ziyaret ekranındaki gibi)
 * kişinin kendi ziyaret / Check-Up kayıtlarındaki firmalar. Firma kaydı Hukuk izniyle
 * gelir; "Firma adı önerilerini görüntüle" izni aranmaz.
 */
async function searchFirms(query: string): Promise<Found["items"]> {
  const [registry, visitFirms] = await Promise.all([
    searchLegalDebtCustomers(query),
    searchCustomers(query, { limit: 20 }).catch(() => []),
  ]);
  const byName = new Map(
    registry.map((item) => [lower(item.name), { name: item.name, customerId: item.id, units: item.units.join(", ") }]),
  );
  const extra = visitFirms
    .filter((item) => !byName.has(lower(item.name)))
    .map((item) => ({ name: item.name, customerId: registryIdOf(item), units: item.units.join(", ") }));
  return [...byName.values(), ...extra];
}

/** Çok dosyada geçen harflerde liste uzamasın */
const TYPED_LIMIT = 10;

const isListed = (owner: LegalOwner) => Boolean(owner.companyId || owner.customerId || owner.personId);

/**
 * Dosyanın firması / müşterisi, karşı tarafı ya da özel dosyanın muhatabı. Müşteriler,
 * ziyaret eklerken çıkan listeden aranır; listede yoksa ad elle yazılır.
 */
export function LegalOwnerField({
  label,
  hint,
  typedHint = "Listeden seçilmedi: yazdığınız ad müşteri olarak kaydedilir.",
  required = true,
  maxLength = 200,
  value,
  groups = [],
  typed = [],
  disabled,
  error,
  className,
  onChange,
}: {
  label: string;
  /** Listeden seçilince alan altında yazan açıklama */
  hint?: string;
  /** Ad elle yazılınca */
  typedHint?: string;
  required?: boolean;
  maxLength?: number;
  value: LegalOwner;
  groups?: OwnerGroup[];
  /** Daha önce elle yazılmış adlar; müşterilerden ayrı başlıkta önerilir */
  typed?: string[];
  disabled: boolean;
  error?: string;
  className?: string;
  onChange: (owner: LegalOwner) => void;
}) {
  const [found, setFound] = useState<Found>({ query: "", items: [] });
  const [open, setOpen] = useState(false);
  const listed = isListed(value);
  const query = value.name.trim();
  const searching = open && !listed && query.length >= 2 && found.query !== query;

  useEffect(() => {
    if (!open || listed || query.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchFirms(query)
        .then((items) => !cancelled && setFound({ query, items }))
        .catch((error) => !cancelled && setFound({ query, items: [], error: readableError(error) }));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open, listed]);

  // Seçili kayıt varken alan yeniden açılırsa bütün öneriler görünür
  const wanted = listed ? "" : lower(query);
  const customers = !listed && query.length >= 2 ? found.items : [];
  const searched = open && !listed && query.length >= 2 && found.query === query;
  // "Ltd. Şti." / "Limited Şirketi" gibi ekler farklı yazılsa da aynı firma sayılır
  const known = new Set(
    [...groups.flatMap((group) => group.items), ...customers].map((item) => normalizeCompanyName(item.name)),
  );
  const typedMatches = typed
    .filter((name) => lower(name).includes(wanted) && !known.has(normalizeCompanyName(name)))
    .slice(0, TYPED_LIMIT)
    .map((name) => ({ name }));
  const sections: OwnerGroup[] = [
    ...groups.map((group) => ({
      ...group,
      items: group.items.filter((item) => lower(item.name).includes(wanted)),
    })),
    { label: "Müşterilerimiz", items: customers },
    // Müşteri araması bitmeden gösterilmez: müşterimiz olan ad burada görünmesin
    { label: "Daha önce elle yazılanlar", items: searched ? typedMatches : [] },
  ].filter((section) => section.items.length > 0);
  const unitsOf = (name: string) => customers.find((customer) => customer.name === name)?.units;
  const emptyMessage = searched
    ? (found.error ?? (customers.length === 0 && typedMatches.length === 0 ? "Bu adla müşterimiz yok, yazdığınız ad kullanılır." : null))
    : null;

  function type(name: string) {
    // Adı eksiksiz yazılan firma, elle yazılmış müşteri sayılmaz
    const same = groups.flatMap((group) => group.items).find((item) => lower(item.name) === lower(name));
    setOpen(true);
    onChange(same && isListed(same) ? same : { name });
  }

  return (
    <div
      className={cn("relative", className)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <Field
        label={label}
        required={required}
        error={error}
        hint={
          listed
            ? (hint ?? "Listeden seçildi.")
            : query
              ? typed.some((name) => lower(name) === lower(query))
                ? "Daha önce elle yazılmış ad, müşteri kaydına bağlanmaz."
                : typedHint
              : "Yazmaya başlayın, müşteri listesinden öneriler gelir."
        }
      >
        <input
          className={inputClass}
          value={value.name}
          maxLength={listed ? undefined : maxLength}
          disabled={disabled}
          autoComplete="off"
          placeholder="Ad yazın ya da listeden seçin"
          onFocus={(e) => {
            setOpen(true);
            e.target.select();
          }}
          onChange={(e) => type(e.target.value)}
        />
      </Field>
      {open && !disabled && (sections.length > 0 || searching || emptyMessage) && (
        <div className="absolute inset-x-0 top-[4.25rem] z-20 max-h-64 overflow-y-auto rounded-lg border border-border bg-card py-1 shadow-lg">
          {sections.map((section) => (
            <div key={section.label}>
              <p className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">{section.label}</p>
              {section.items.map((item) => (
                <button
                  key={`${item.companyId ?? ""}/${item.personId ?? ""}/${item.customerId ?? ""}/${item.name}`}
                  type="button"
                  className="w-full px-3 py-2 text-left text-sm hover:bg-secondary"
                  onClick={() => {
                    onChange({
                      name: item.name,
                      companyId: item.companyId,
                      customerId: item.customerId,
                      personId: item.personId,
                    });
                    setOpen(false);
                  }}
                >
                  {item.name}
                  {!item.companyId && unitsOf(item.name) && (
                    <span className="ml-2 text-xs text-muted-foreground">{unitsOf(item.name)}</span>
                  )}
                </button>
              ))}
            </div>
          ))}
          {searching && <p className="px-3 py-2 text-xs text-muted-foreground">Müşterilerimizde aranıyor…</p>}
          {emptyMessage && (
            <p className={cn("px-3 py-2 text-xs", found.error ? "text-red-700 dark:text-red-300" : "text-muted-foreground")}>
              {emptyMessage}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
