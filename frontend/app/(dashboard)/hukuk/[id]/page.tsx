import { Suspense } from "react";

import { LegalCaseScreen } from "@/app/(dashboard)/_components/screens/legal/legal-case-screen";

/** /hukuk/12 → 12 numaralı dosyanın ayrıntısı */
export default function LegalCasePage() {
  return (
    <Suspense>
      <LegalCaseScreen />
    </Suspense>
  );
}
