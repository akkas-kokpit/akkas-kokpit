"use client";

import { createPortal } from "react-dom";
import type { ComponentProps } from "react";

import { SidePanel } from "@/components/side-panel";

/**
 * E-Bildirge ve Rapor Sorgulama panelleri: standart SidePanel, ama sayfanın
 * %80 ölçeğinin (.payroll-scale zoom) dışında açılır. Böylece diğer sayfalardaki
 * gibi ekranın tam boyunu kaplar ve yazılar normal boyda görünür.
 */
export function PayrollSidePanel(props: ComponentProps<typeof SidePanel>) {
  if (typeof document === "undefined") return null;
  return createPortal(<SidePanel {...props} />, document.body);
}
