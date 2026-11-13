"use client";

import { useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { FileDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { downloadCheckupReportPdf, reportBadgeOf } from "@/lib/checkup-reports";
import type { CheckupListItem } from "@/lib/checkups";

import { ReportStatusBadge } from "./checkup-report-panel";

/**
 * Firma listesindeki "Analiz raporu" sütunu: raporun durumu (tıklayınca firmanın
 * rapor sekmesi açılır) ve onaylı PDF varsa indirme butonu.
 */
export function CheckupReportButton({
  item,
  className = "",
}: {
  item: Pick<CheckupListItem, "id" | "companyName" | "report">;
  className?: string;
}) {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);

  function openReport(event: MouseEvent) {
    // Satıra tıklanınca form açılıyor; burada rapor sekmesi açılsın
    event.preventDefault();
    event.stopPropagation();
    router.push(`/checkup/${item.id}?sekme=rapor`);
  }

  async function downloadPdf(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();

    setIsBusy(true);
    try {
      await downloadCheckupReportPdf(item.id);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Rapor indirilemedi.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <button
        type="button"
        onClick={openReport}
        title="Analiz raporunu aç"
        className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ReportStatusBadge status={reportBadgeOf(item.report)} className="hover:opacity-80" />
      </button>

      {item.report.approvedAt && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={downloadPdf}
          disabled={isBusy}
          aria-label={`${item.companyName} onaylı raporunu PDF olarak indir`}
          title={
            item.report.status === "DRAFT"
              ? "Son onaylı raporu indir (yeni sürüm onay bekliyor)"
              : "Onaylı raporu indir (PDF)"
          }
        >
          <FileDown aria-hidden />
        </Button>
      )}
    </div>
  );
}
