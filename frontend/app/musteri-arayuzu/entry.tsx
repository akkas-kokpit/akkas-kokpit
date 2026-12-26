"use client";

import { useEffect, useState } from "react";

import DashboardLayout from "@/app/(dashboard)/layout";

import { PublicCheckupForm } from "./public-checkup-form";
import CustomerInterfacePage from "./staff-page";

/**
 * /musteri-arayuzu#kod → müşteri: giriş ve menü yok, sadece form
 * /musteri-arayuzu     → personel: giriş, menü ve izin kontrolü aynen geçerli
 * Kodun geçerli olup olmadığına sunucu karar verir.
 */
export function CustomerInterfaceEntry() {
  const [view, setView] = useState<"customer" | "staff" | null>(null);

  useEffect(() => {
    // Adres sadece tarayıcıda okunabilir (# kısmı sunucuya gitmez)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView(window.location.hash.length > 1 ? "customer" : "staff");

    // Aynı sekmede başka link açılırsa sadece # kısmı değişir
    const reload = () => window.location.reload();
    window.addEventListener("hashchange", reload);
    return () => window.removeEventListener("hashchange", reload);
  }, []);

  if (view === "customer") return <PublicCheckupForm />;
  if (view === "staff") {
    return (
      <DashboardLayout>
        <CustomerInterfacePage />
      </DashboardLayout>
    );
  }
  return null;
}
