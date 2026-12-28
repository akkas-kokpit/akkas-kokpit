import { Suspense } from "react";

import { LegalCaseScreen } from "@/app/(dashboard)/_components/screens/legal/legal-case-screen";

/** /hukuk/ozel/12 → 12 numaralı özel dosyanın ayrıntısı */
export default function LegalPrivateCasePage() {
  return (
    <Suspense>
      <LegalCaseScreen isPrivate />
    </Suspense>
  );
}
