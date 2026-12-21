import { Suspense } from "react";

import { IcraDosyasiScreen } from "@/app/(dashboard)/_components/screens/payroll/icra-dosyasi-screen";

/** /bordrolama/icra-nafaka/yeni?tur=ICRA|NAFAKA → yeni dosya; /bordrolama/icra-nafaka/3 → dosya 3 (?incele=1 salt okunur) */
export default function IcraDosyasiPage() {
  return (
    <Suspense>
      <IcraDosyasiScreen />
    </Suspense>
  );
}
