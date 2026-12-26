import type { ReactNode } from "react";

/** Diğer bordro sayfalarıyla aynı ölçek (bordrolama/layout.tsx) */
export default function BordroHesaplamaLayout({ children }: { children: ReactNode }) {
  return <div className="payroll-scale">{children}</div>;
}
