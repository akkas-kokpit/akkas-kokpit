"use client";

import { useEffect, useRef } from "react";

import { apiFetch } from "@/lib/api";

// Backend 30 dakika hareketsizlikte oturumu kapatıyor.
// Kullanıcı aktifken en fazla 5 dakikada bir oturumu tazeliyoruz.
const PING_INTERVAL_MS = 5 * 60 * 1000;

export function useSessionActivity(enabled: boolean): void {
  const lastPingRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    lastPingRef.current = Date.now();

    function handleActivity() {
      const now = Date.now();

      if (now - lastPingRef.current < PING_INTERVAL_MS) {
        return;
      }

      lastPingRef.current = now;
      void apiFetch<null>("/auth/activity", { method: "POST" }).catch(() => {
        // 401 durumunda apiFetch kullanıcıyı zaten girişe yönlendiriyor.
      });
    }

    const events = ["pointerdown", "keydown", "scroll"] as const;

    events.forEach((eventName) =>
      window.addEventListener(eventName, handleActivity, { passive: true }),
    );

    return () => {
      events.forEach((eventName) =>
        window.removeEventListener(eventName, handleActivity),
      );
    };
  }, [enabled]);
}
