import type { Metadata } from "next";

import { CustomerInterfaceEntry } from "./entry";

/**
 * Tek adres, iki görünüm (bkz. entry.tsx). Müşteri girişsiz açabildiği için
 * sayfa (dashboard) klasörünün dışında durur.
 */
export const metadata: Metadata = {
  title: "Firma Bilgi Formu | Akkaş Group",
  description: "Akkaş Group firma bilgi formu.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <CustomerInterfaceEntry />;
}
