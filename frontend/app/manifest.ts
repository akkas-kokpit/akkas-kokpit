import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Akkaş Kokpit",
    short_name: "Kokpit",
    description: "Akkaş Group iç yönetim paneli.",
    start_url: "/login",
    scope: "/",
    display: "standalone",
    orientation: "any",
background_color: "#013745",
theme_color: "#013745",
    icons: [
      {
        src:"/icons/icon-192-v2.png?v=3",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
  src: "/icons/icon-512.png?v=3",
  sizes: "512x512",
  type: "image/png",
  purpose: "maskable",
      },
    ],
  };
}