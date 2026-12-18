import { Suspense } from "react";

import { IsgFirmsScreen } from "../../_components/screens/isg/isg-firms-screen";

// Yönetici uzman seçimi adres çubuğundan gelir (?uzman=12); useSearchParams için Suspense gerekir
export default function IsgFirmsPage() {
  return (
    <Suspense>
      <IsgFirmsScreen />
    </Suspense>
  );
}
