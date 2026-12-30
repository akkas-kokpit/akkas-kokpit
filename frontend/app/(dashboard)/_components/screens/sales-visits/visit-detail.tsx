import type { ReactNode } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  formatClock,
  formatDayLabel,
  personName,
  type SalesVisit,
} from "@/lib/sales-visits";

import { ContactLine } from "./contact-line";
import { FirmHistory } from "./firm-history";
import { MeetingTypeBadge } from "./meeting-type-badge";
import { ServiceChips } from "./service-chips";
import { FileChips, toChipItems } from "./visit-attachments";

interface VisitDetailProps {
  visit: SalesVisit;
  onClose: () => void;
  /** Firma geçmişi yalnız tüm raporları görebilenlere açıktır */
  showFirmHistory?: boolean;
  /** En alttaki düğmeler */
  actions?: ReactNode;
}

/** Seçilen ziyaretin ayrıntısı (yönetici ekranı ve Önceki görüşmelerim) */
export function VisitDetail({
  visit,
  onClose,
  showFirmHistory = true,
  actions,
}: VisitDetailProps) {
  const meta = [
    visit.contactName,
    visit.contactTitle,
    visit.employeeCount !== null ? `${visit.employeeCount} çalışan` : null,
  ].filter(Boolean);

  return (
    <article className="flex flex-col gap-5 rounded-xl border border-ring/60 bg-card p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-xs text-subtle">
            {formatDayLabel(visit.date)} · {formatClock(visit.visitedAt)} ·{" "}
            {personName(visit.rep)}
          </p>
          <h2 className="text-lg font-semibold">{visit.firmName}</h2>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <MeetingTypeBadge meetingType={visit.meetingType} />
            {meta.join(" · ")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-lg"
          onClick={onClose}
          aria-label="Ayrıntıyı kapat"
        >
          <X aria-hidden />
        </Button>
      </div>

      <ContactLine visit={visit} />

      <section className="flex flex-col gap-1.5 border-t border-secondary pt-4">
        <h3 className="text-xs font-semibold text-subtle">Ziyaret notları</h3>
        <p className="text-sm leading-relaxed whitespace-pre-line">
          {visit.notes ?? "—"}
        </p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-subtle">Çıkabilecek işler</h3>
        <p className="text-sm leading-relaxed whitespace-pre-line">
          {visit.potentialJobs ?? "—"}
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold text-subtle">
          İlgilenilen hizmetler
        </h3>
        <ServiceChips
          services={visit.services}
          otherService={visit.otherService}
        />
      </section>

      {(visit.attachments?.length ?? 0) > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-subtle">Dosyalar</h3>
          <FileChips items={toChipItems(visit.attachments ?? [])} />
        </section>
      )}

      {actions}

      {showFirmHistory && (
        <FirmHistory firmName={visit.firmName} currentId={visit.id} />
      )}
    </article>
  );
}
