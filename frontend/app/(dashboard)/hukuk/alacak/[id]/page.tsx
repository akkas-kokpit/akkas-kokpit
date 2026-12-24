import { Suspense } from "react";

import { LegalDebtScreen } from "@/app/(dashboard)/_components/screens/legal/legal-debt-screen";

/** /hukuk/alacak/12 → 12 numaralı alacak dosyasının ayrıntısı */
export default function LegalDebtPage() {
  return (
    <Suspense>
      <LegalDebtScreen />
    </Suspense>
  );
}
