import { Suspense } from "react";

import { ReportCalendarScreen } from "../_components/screens/report-calendar-screen";

// Ekip seçimi adres çubuğundan gelebilir (?ekip=3); useSearchParams için Suspense gerekir
export default function ReportCalendarPage() {
  return (
    <Suspense>
      <ReportCalendarScreen />
    </Suspense>
  );
}
