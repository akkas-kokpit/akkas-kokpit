import { Suspense } from "react";

import { IsgCalendarScreen } from "../../_components/screens/isg/isg-calendar-screen";

// Ay ve uzman adres çubuğundan gelir (?ay=2026-12&uzman=12); useSearchParams için Suspense gerekir
export default function IsgCalendarPage() {
  return (
    <Suspense>
      <IsgCalendarScreen />
    </Suspense>
  );
}
