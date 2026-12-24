import type { ReactNode } from "react";

/**
 * Tuba'nın bordro sayfalarının (E-Bildirge, Personel Rapor Sorgulama, Kıdem-İhbar, Personel Parametreleri)
 * sarmalayıcısı. Eskiden bu sayfalar ortak ölçeğin üstüne bir kademe daha küçültülüyordu;
 * artık bütün bordro sayfaları aynı boyutta (globals.css .payroll-scale, %72). Burada yalnızca
 * sayfanın ekran boyunu doldurması sağlanır: işlem çubuğu altta kalır.
 */
export function DenseScreen({ children }: { children: ReactNode }) {
  return <div className="flex flex-1 flex-col">{children}</div>;
}
