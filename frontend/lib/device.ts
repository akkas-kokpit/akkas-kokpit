import { useSyncExternalStore } from "react";

/**
 * Telefon / tablet mi? (mobil PWA ve mobil tarayıcı)
 * Uzaktan mesai sadece bilgisayardan başlatılabilir; mobilde QR okutulur.
 */
export function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData?.mobile) return true;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile|Windows Phone|Opera Mini|IEMobile/i.test(ua)) return true;
  // iPadOS 13+ kendini Mac olarak tanıtır
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}

const noopSubscribe = () => () => {};

/** Sunucu çiziminde false; tarayıcıda cihaz türü */
export function useIsMobileDevice(): boolean {
  return useSyncExternalStore(noopSubscribe, isMobileDevice, () => false);
}
