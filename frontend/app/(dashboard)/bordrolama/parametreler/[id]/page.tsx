import { Suspense } from "react";

import { DenseScreen } from "@/app/(dashboard)/_components/screens/payroll/dense-screen";
import { ParametreScreen } from "@/app/(dashboard)/_components/screens/payroll/parametre-screen";

/** /bordrolama/parametreler/yeni (?kopya=3&yil=2027) → yeni tanım; /bordrolama/parametreler/3 → tanım 3 (?incele=1 salt okunur) */
export default function ParametrePage() {
  return (
    <Suspense>
      <DenseScreen>
        <ParametreScreen />
      </DenseScreen>
    </Suspense>
  );
}
