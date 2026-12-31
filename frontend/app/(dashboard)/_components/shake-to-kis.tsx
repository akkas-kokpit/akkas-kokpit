"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

import { useSessionUser } from "@/components/auth/route-guard";

import { hasPermission } from "../_lib/permissions";

const KIS_PATH = "/kis";
/** Ani hız değişimi eşiği (m/s²): yürürken ya da cebe koyarken tetiklenmesin */
const THRESHOLD = 14;
/** Bu süre içinde art arda bu kadar sert hareket = sallama */
const WINDOW_MS = 900;
const HITS = 3;
/** Açtıktan sonra bir süre yeniden tetiklenmez */
const COOLDOWN_MS = 2000;

type MotionPermission = { requestPermission?: () => Promise<"granted" | "denied"> };

/** Telefona kurulmuş uygulama (ana ekran simgesinden, dokunmatik ekran) */
function isMobileApp() {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone && window.matchMedia("(pointer: coarse)").matches;
}

/**
 * Telefondaki uygulamada telefonu sallayınca KİS açılır (KİS yetkisi olanlara).
 * iPhone hareket sensörü için izin ister; soru ilk dokunuşta bir kez çıkar.
 */
export function ShakeToKis() {
  const user = useSessionUser();
  const router = useRouter();
  const pathname = usePathname();
  const allowed = hasPermission(user, "chat:use");
  const onKis = pathname === KIS_PATH || pathname.startsWith(`${KIS_PATH}/`);

  useEffect(() => {
    if (!allowed || onKis || typeof window === "undefined" || !("DeviceMotionEvent" in window) || !isMobileApp()) return;

    let last: { x: number; y: number; z: number } | null = null;
    let hits: number[] = [];
    let quietUntil = 0;

    const onMotion = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const now = Date.now();
      if (last && now >= quietUntil) {
        const delta = Math.abs(a.x - last.x) + Math.abs(a.y - last.y) + Math.abs(a.z - last.z);
        if (delta > THRESHOLD) {
          hits = [...hits.filter((time) => now - time < WINDOW_MS), now];
          if (hits.length >= HITS) {
            hits = [];
            quietUntil = now + COOLDOWN_MS;
            navigator.vibrate?.(40);
            router.push(KIS_PATH);
          }
        }
      }
      last = { x: a.x, y: a.y, z: a.z };
    };

    const motion = window.DeviceMotionEvent as unknown as MotionPermission;
    const start = () => window.addEventListener("devicemotion", onMotion);
    let askOnTouch: (() => void) | null = null;

    if (typeof motion.requestPermission === "function") {
      // iPhone: izin yalnız bir dokunuşun içinde istenebilir
      askOnTouch = () => {
        motion.requestPermission!()
          .then((answer) => answer === "granted" && start())
          .catch(() => undefined);
      };
      window.addEventListener("touchend", askOnTouch, { once: true });
    } else {
      start();
    }

    return () => {
      window.removeEventListener("devicemotion", onMotion);
      if (askOnTouch) window.removeEventListener("touchend", askOnTouch);
    };
  }, [allowed, onKis, router]);

  return null;
}
