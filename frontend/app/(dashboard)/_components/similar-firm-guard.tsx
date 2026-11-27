"use client";

/**
 * Kaydetmeden önce benzer firma uyarısı. Firma listeden seçilmeden yazıldıysa
 * ve kayıtlı benzer firmalar varsa sorar: "Bunlardan biri mi?"
 * Kullanıcı birini seçer ya da yeni firma olarak ekler; sistem kendi başına bağlamaz.
 *
 * Kullanım (formun kaydetme fonksiyonunda):
 *
 *   const { confirmFirm, similarFirmDialog } = useSimilarFirmGuard();
 *   ...
 *   if (customerId === null && adDegisti) {
 *     const answer = await confirmFirm(firmaAdi);
 *     if (answer === "cancel") return;          // Vazgeçti
 *     if (answer !== "new") { ... }             // Kayıtlı firmayı seçti: answer.id, answer.name
 *   }
 *   ...
 *   return <>{form}{similarFirmDialog}</>;
 */

import { useRef, useState } from "react";
import { Building2, ChevronRight } from "lucide-react";

import { DraftBadge } from "@/components/customer-name-input";
import { findSimilarFirms, type CustomerOption } from "@/lib/customers";

import { ConfirmDialog } from "./confirm-dialog";

export type SimilarFirmAnswer = CustomerOption | "new" | "cancel";

type Pending = {
  name: string;
  options: CustomerOption[];
};

/** Öneri satırındaki ikinci satır: birim, ekleyen, il/ilçe */
function describe(option: CustomerOption): string {
  return [
    option.source === "USER" && option.createdByName
      ? `Ekleyen: ${option.createdByName}`
      : null,
    option.units.length ? `${option.units.join(" · ")} müşterisi` : null,
    [option.district, option.city].filter(Boolean).join(" / ") || null,
    option.taxNumber ? `VKN ${option.taxNumber}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function useSimilarFirmGuard() {
  const [pending, setPending] = useState<Pending | null>(null);
  const resolver = useRef<((answer: SimilarFirmAnswer) => void) | null>(null);

  const finish = (answer: SimilarFirmAnswer) => {
    resolver.current?.(answer);
    resolver.current = null;
    setPending(null);
  };

  /** Benzer firma yoksa ya da kontrol yapılamazsa hemen "new" döner */
  async function confirmFirm(name: string): Promise<SimilarFirmAnswer> {
    const trimmed = name.trim();
    if (trimmed.length < 2) return "new";

    let options: CustomerOption[];
    try {
      options = await findSimilarFirms(trimmed);
    } catch {
      return "new"; // Kontrol yapılamazsa kaydetme engellenmez
    }
    if (options.length === 0) return "new";

    return new Promise<SimilarFirmAnswer>((resolve) => {
      resolver.current = resolve;
      setPending({ name: trimmed, options });
    });
  }

  const similarFirmDialog = (
    <ConfirmDialog
      open={pending !== null}
      tone="default"
      title={`"${pending?.name ?? ""}" firma listesinde yok`}
      confirmLabel="Yeni firma olarak ekle"
      cancelLabel="Vazgeç"
      onConfirm={() => finish("new")}
      onCancel={() => finish("cancel")}
    >
      <span className="block">
        Benzer adlı kayıtlı firmalar var. Bunlardan biriyse seçin; değilse yeni firma
        olarak ekleyin.
      </span>
      {/* Satırlar kırılır, kesilmez: uzun ünvan pencereyi genişletmez (telefonda da) */}
      <span className="mt-3 grid w-full min-w-0 max-w-full gap-1.5">
        {pending?.options.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => finish(option)}
            className="flex min-h-11 w-full min-w-0 items-start gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-left whitespace-normal transition-colors hover:border-primary/50 hover:bg-secondary"
          >
            <Building2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm font-medium break-words text-foreground">
                {option.name}
              </span>
              {option.source === "USER" && (
                <span className="mt-1 flex">
                  <DraftBadge />
                </span>
              )}
              {describe(option) && (
                <span className="mt-0.5 block text-xs break-words text-muted-foreground">
                  {describe(option)}
                </span>
              )}
            </span>
            <ChevronRight className="mt-0.5 size-4 shrink-0 self-center text-muted-foreground" aria-hidden />
          </button>
        ))}
      </span>
    </ConfirmDialog>
  );

  return { confirmFirm, similarFirmDialog };
}
