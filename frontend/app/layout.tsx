import type { Metadata } from "next";
import type { ReactNode } from "react";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import AndroidSplash from "./android-splash";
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
  },
  icons: {
    // Tarayıcı sekmesindeki ikon: menüdeki "A" logosu
    icon: "/brand/akkas-a-mark.png?v=1",
    apple: "/icons/apple-touch-icon.png?v=3",
  },

};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="tr" className={`${plexSans.variable} ${plexMono.variable}`}>
     <body>
  <AndroidSplash />
  {children}
</body>
    </html>
  );
}
