"use client";

import { CheckupLinkPanel } from "@/app/(dashboard)/_components/screens/checkup/checkup-link-panel";
import {
  CheckupForm,
  EMPTY_CHECKUP,
} from "@/app/(dashboard)/_components/screens/checkup/checkup-form";

/**
 * Özel Müşteri Arayüzü: firma listesi ve "Yeni firma" adımı yok,
 * doğrudan boş Check-Up formu açılır. Firma adı elle yazılır.
 * Menü maddesi: _lib/navigation.ts ("Özel Müşteri Arayüzü")
 */
export default function CustomerInterfacePage() {
  return (
    <>
      <CheckupLinkPanel />
      <CheckupForm initialId={null} initialValues={EMPTY_CHECKUP} variant="customer" />
    </>
  );
}