import { Suspense } from "react";

import { PdksPersonelAylikScreen } from "../../../_components/screens/pdks-personel-aylik-screen";

// Ay seçimi adres çubuğunda (?ay=2026-12) tutulur; useSearchParams için Suspense gerekir
export default function PdksPersonelAylikPage() {
  return (
    <Suspense>
      <PdksPersonelAylikScreen />
    </Suspense>
  );
}
