import { Mail, MapPin, Phone } from "lucide-react";

import type { SalesVisit } from "@/lib/sales-visits";
import { formatPhone } from "@/lib/phone";

/** Adres, telefon ve e-posta; telefona ve e-postaya dokununca arar / yazar. */
export function ContactLine({ visit }: { visit: SalesVisit }) {
  if (!visit.address && !visit.phone && !visit.email) return null;

  return (
    <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
      {visit.address && (
        <span className="flex items-center gap-1.5">
          <MapPin className="size-3.5 shrink-0" aria-hidden />
          {visit.address}
        </span>
      )}
      {visit.phone && (
        <a
          href={`tel:${visit.phone.replace(/\s+/g, "")}`}
          className="flex items-center gap-1.5 hover:text-foreground"
        >
          <Phone className="size-3.5 shrink-0" aria-hidden />
          {formatPhone(visit.phone)}
        </a>
      )}
      {visit.email && (
        <a
          href={`mailto:${visit.email}`}
          className="flex items-center gap-1.5 hover:text-foreground"
        >
          <Mail className="size-3.5 shrink-0" aria-hidden />
          {visit.email}
        </a>
      )}
    </div>
  );
}