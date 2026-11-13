"use client";

import { useState, type MouseEvent } from "react";
import { FileDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fetchCheckup } from "@/lib/checkups";

/**
 * Firma listesindeki "form çıktısı" PDF butonu.
 * Firmanın formda girilen bilgilerini sunucudan çeker ve PDF olarak indirir.
 */
export function CheckupPdfButton({
  id,
  companyName,
  label = "PDF",
  className = "",
}: {
  id: number;
  companyName: string;
  /** Düğme yazısı (tabloda "PDF", telefondaki kartta "Form çıktısı") */
  label?: string;
  className?: string;
}) {
  const [isBusy, setIsBusy] = useState(false);

  async function handleClick(event: MouseEvent) {
    // Satırın kendisi tıklanabilirse firmayı açmasın
    event.preventDefault();
    event.stopPropagation();

    setIsBusy(true);
    try {
      const [checkup, { downloadCheckupPdf }] = await Promise.all([
        fetchCheckup(id),
        import("./checkup-pdf"),
      ]);
      await downloadCheckupPdf(checkup);
    } catch {
      window.alert(`"${companyName}" için PDF oluşturulamadı. Lütfen tekrar deneyin.`);
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleClick}
      disabled={isBusy}
      aria-label={`${companyName} form çıktısını PDF olarak indir`}
      className={`h-9 gap-1.5 ${className}`}
    >
      <FileDown className="size-4" aria-hidden />
      {isBusy ? "Hazırlanıyor..." : label}
    </Button>
  );
}