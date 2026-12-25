import { Suspense } from "react";

import { LegalScreen } from "../_components/screens/legal/legal-screen";

/** Sekme adreste durur (?sekme=alacak), bu yüzden Suspense gerekir */
export default function LegalPage() {
  return (
    <Suspense>
      <LegalScreen />
    </Suspense>
  );
}
