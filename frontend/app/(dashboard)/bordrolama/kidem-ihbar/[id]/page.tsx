import { Suspense } from "react";

import { DenseScreen } from "@/app/(dashboard)/_components/screens/payroll/dense-screen";
import { KidemIhbarFisiScreen } from "@/app/(dashboard)/_components/screens/payroll/kidem-ihbar-fisi-screen";

/** /bordrolama/kidem-ihbar/yeni → Kıdem-İhbar Hesapla; /bordrolama/kidem-ihbar/3 → fiş 3 (?incele=1 salt okunur) */
export default function KidemIhbarFisiPage() {
  return (
    <Suspense>
      <DenseScreen>
        <KidemIhbarFisiScreen />
      </DenseScreen>
    </Suspense>
  );
}
