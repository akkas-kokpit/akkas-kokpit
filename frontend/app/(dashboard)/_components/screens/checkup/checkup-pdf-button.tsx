"use client";

import { useState, type MouseEvent } from "react";
import { FileDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fetchCheckup } from "@/lib/checkups";

/**
 * Firma listesindeki satırlarda kullanılan "PDF" butonu.
 * Firmanın tüm bilgilerini sunucudan çeker ve PDF olarak indirir.
 */
export function CheckupPdfButton({
  id,
  companyName,
}: {
  id: number;
  companyName: string;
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
      aria-label={`${companyName} PDF indir`}
      className="h-9 gap-1.5"
    >
      <FileDown className="size-4" aria-hidden />
      {isBusy ? "..." : "PDF"}
    </Button>
  );
}