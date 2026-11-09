"use client";

import { useState, type MouseEvent } from "react";
import { FileCheck2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { downloadCheckupReportPdf } from "@/lib/checkup-reports";
import type { CheckupListItem } from "@/lib/checkups";

/**
 * Firma listesindeki "Rapor" sütunu: onaylı PDF varsa indirme butonu,
 * yoksa raporun durumu.
 */
export function CheckupReportButton({
  item,
  className = "",
}: {
  item: Pick<CheckupListItem, "id" | "companyName" | "report">;
  className?: string;
}) {
  const [isBusy, setIsBusy] = useState(false);

  if (!item.report.approvedAt) {
    return (
      <span className="text-xs text-subtle">
        {item.report.status === "DRAFT" ? "Onay bekliyor" : "—"}
      </span>
    );
  }

  async function handleClick(event: MouseEvent) {
    // Satıra tıklanınca firma açılıyor; buton bunu tetiklemesin
    event.preventDefault();
    event.stopPropagation();

    setIsBusy(true);
    try {
      await downloadCheckupReportPdf(item.id);
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Rapor indirilemedi.",
      );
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
      aria-label={`${item.companyName} onaylı raporunu PDF olarak indir`}
      title={
        item.report.status === "DRAFT"
          ? "Son onaylı rapor. Yeni sürüm onay bekliyor."
          : undefined
      }
      className={`h-9 gap-1.5 ${className}`}
    >
      <FileCheck2 className="size-4" aria-hidden />
      {isBusy ? "İndiriliyor..." : "Rapor"}
    </Button>
  );
}
