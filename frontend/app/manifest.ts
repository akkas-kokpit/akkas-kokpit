import type { MetadataRoute } from "next";

/**
 * PWA ikonları "AKKAŞ koqpit" logosundan üretilir
 * (public/brand/akkas-kokpit-logo-beyaz.png, marka zemini #013745).
 * - any: logo genişliğin ~%84'ü
 * - maskable: Android ikonu daire / damla şeklinde keser; logo güvenli alanın
 *   (çapın %80'i) içinde kalsın diye genişliğin ~%66'sı. Logo kenara kadar
 *   uzanırsa "A" ve "Ş" kırpılır.
 * Dosya adları değişince yeni ikon önbelleğe takılmadan gelir; ikonu
 * değiştirirken yeni adla kaydedin.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Akkaş Koqpit",
    short_name: "Koqpit",
    description: "Akkaş Group iç yönetim paneli.",
    start_url: "/login",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#013745",
    theme_color: "#013745",
    icons: [
      { src: "/icons/koqpit-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/koqpit-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/koqpit-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/koqpit-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
