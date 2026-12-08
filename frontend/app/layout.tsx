import type { Metadata } from "next";
import type { ReactNode } from "react";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { themeInitScript } from "@/lib/theme";
import "./globals.css";

const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Akkaş Kokpit",
  applicationName: "Akkaş Kokpit",
  description: "Akkaş Group iç yönetim paneli.",
  manifest: "/manifest.webmanifest",
appleWebApp: {
  capable: true,
  statusBarStyle: "default",
  title: "Akkaş Kokpit",
  startupImage: [
    {
      url: "/icons/ios-startup-1170x2532.png?v=3",
      media:
        "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
    },
  ],
},
  // app/icon.png ve app/apple-icon.png bilerek yok: Next.js'te dosya bu
  // ayarı ezer. Ana ekran ikonları "AKKAŞ koqpit" logosundan (bkz. app/manifest.ts).
  icons: {
    // Tarayıcı sekmesindeki ikon: kenarı temizlenmiş "A" logosu
    icon: "/brand/akkas-a-mark-v2.png",
    // iPhone ana ekran: "AKKAŞ koqpit" logosu, zemin dolu (saydam alan siyah görünür)
    apple: "/icons/kokpit-apple-180.png",
  },

};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    // data-theme sayfa yüklenirken betikle eklenir; sunucu çıktısıyla farkı normal
    <html
      lang="tr"
      className={`${plexSans.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
