import { Suspense } from "react";

import { KvkCalendarScreen } from "../_components/screens/kvk/kvk-calendar-screen";

// Ay adres çubuğundan gelir (?ay=2026-12); useSearchParams için Suspense gerekir
export default function KvkCalendarPage() {
  return (
    <Suspense>
      <KvkCalendarScreen />
    </Suspense>
  );
}
