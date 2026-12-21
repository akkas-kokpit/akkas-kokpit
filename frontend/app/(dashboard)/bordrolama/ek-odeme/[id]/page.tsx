import { Suspense } from "react";

import { EkOdemeFisiScreen } from "@/app/(dashboard)/_components/screens/payroll/ek-odeme-fisi-screen";

/** /bordrolama/ek-odeme/yeni → yeni fiş; /bordrolama/ek-odeme/12 → fiş 12 (?incele=1 salt okunur) */
export default function EkOdemeFisiPage() {
  return (
    <Suspense>
      <EkOdemeFisiScreen />
    </Suspense>
  );
}
