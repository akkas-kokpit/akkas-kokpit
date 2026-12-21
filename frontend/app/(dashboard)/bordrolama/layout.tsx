import type { ReactNode } from "react";

/**
 * Bordrolama sayfaları DİA gibi yoğun tablolar içerir: içerik biraz küçük
 * gösterilir (--payroll-zoom, globals.css'te .payroll-scale).
 */
export default function BordrolamaLayout({ children }: { children: ReactNode }) {
  return <div className="payroll-scale">{children}</div>;
}
