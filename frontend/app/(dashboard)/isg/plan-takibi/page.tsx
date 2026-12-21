import { Suspense } from "react";

import { IsgPlansScreen } from "../../_components/screens/isg/isg-plans-screen";

// Ay adres çubuğundan gelir (?ay=2026-12); useSearchParams için Suspense gerekir
export default function IsgPlansPage() {
  return (
    <Suspense>
      <IsgPlansScreen />
    </Suspense>
  );
}
