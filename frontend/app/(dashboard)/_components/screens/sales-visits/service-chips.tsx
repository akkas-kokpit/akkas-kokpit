import { cn } from "@/lib/utils";
import { SERVICE_LABELS, type SalesService } from "@/lib/sales-visits";

interface ServiceChipsProps {
  services: SalesService[];
  /** "Diğer" seçildiyse yazılan açıklama */
  otherService?: string | null;
  size?: "sm" | "md";
  className?: string;
}

/** Ziyarette işaretlenen hizmetleri küçük etiketler olarak gösterir. */
export function ServiceChips({
  services,
  otherService,
  size = "md",
  className,
}: ServiceChipsProps) {
  if (services.length === 0) {
    return <span className="text-xs text-subtle">Hizmet seçilmedi</span>;
  }

  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)}>
      {services.map((service) => (
        <li
          key={service}
          className={cn(
            "rounded-full bg-accent font-medium text-accent-foreground",
            size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs",
          )}
        >
          {service === "DIGER" && otherService
            ? `Diğer: ${otherService}`
            : SERVICE_LABELS[service]}
        </li>
      ))}
    </ul>
  );
}
