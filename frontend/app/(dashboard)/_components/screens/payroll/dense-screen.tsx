import type { ReactNode } from "react";

/**
 * Tuba'nın bordro sayfaları (E-Bildirge, Personel Rapor Sorgulama, Kıdem-İhbar, Personel Parametreleri) için
 * sık görünüm: bordronun ortak 0,8 ölçeğinin üstüne bir kademe daha (tarayıcıda %80
 * yakınlaştırma gibi). Ortak ölçeğe (globals.css .payroll-scale) dokunmaz; diğer
 * bordro sayfaları etkilenmez. İçerik yine ekran boyu: işlem çubuğu altta kalır.
 */
export const DENSE_ZOOM = 0.8;

export function DenseScreen({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex flex-1 flex-col md:min-h-[calc((100dvh-145px)/0.64)]"
      style={{ zoom: DENSE_ZOOM }}
    >
      {children}
    </div>
  );
}
