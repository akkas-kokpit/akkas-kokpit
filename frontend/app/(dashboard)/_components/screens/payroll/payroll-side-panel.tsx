"use client";

import { createPortal } from "react-dom";
import type { ComponentProps } from "react";

import { SidePanel } from "@/components/side-panel";

/**
 * E-Bildirge ve Rapor Sorgulama panelleri: standart SidePanel, ama sayfanın
 * %80 ölçeğinin (.payroll-scale zoom) dışında açılır. Böylece diğer sayfalardaki
 * gibi ekranın tam boyunu kaplar ve yazılar normal boyda görünür.
 * Genişlik bütün panellerde aynı ("lg"); geniş tablolar panel içinde yatay kayar.
 */
export function PayrollSidePanel(props: Omit<ComponentProps<typeof SidePanel>, "size">) {
  if (typeof document === "undefined") return null;
  return createPortal(<SidePanel {...props} size="lg" />, document.body);
}
