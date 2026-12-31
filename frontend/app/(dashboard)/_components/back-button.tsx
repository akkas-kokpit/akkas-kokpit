"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";

/**
 * Üst çubuktaki Geri butonu: uygulama içinde bir önceki sayfaya döner (modül fark
 * etmez; Kişiler'den Bordro'ya geçildiyse Kişiler'e). PWA olarak açıldığında
 * tarayıcının geri tuşu olmadığı için gerekli. Bu sekmede gezilen sayfalar
 * sessionStorage'da tutulur; geri gidilecek sayfa yoksa buton görünmez.
 */
const KEY = "kokpit.nav.stack";
const EVENT = "kokpit-nav-stack";
const LIMIT = 50;

function readStack(): string[] {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function writeStack(stack: string[]) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(stack.slice(-LIMIT)));
  } catch {
    // tarayıcı saklamaya izin vermiyorsa buton yalnız görünmez
  }
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (onChange: () => void) => {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
};
const canGoBack = () => readStack().length > 1;

/** Sayfa değişince yığını günceller: önceki sayfaya dönüldüyse çıkar, yeni sayfaysa ekler */
function useTrackNavigation() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    const current = search ? `${pathname}?${search}` : pathname;
    const stack = readStack();
    if (stack[stack.length - 1] === current) return;
    if (stack[stack.length - 2] === current) writeStack(stack.slice(0, -1));
    else writeStack([...stack, current]);
  }, [pathname, search]);
}

export function BackButton() {
  const router = useRouter();
  useTrackNavigation();
  const visible = useSyncExternalStore(subscribe, canGoBack, () => false);
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={() => router.back()}
      aria-label="Önceki sayfaya dön"
      title="Önceki sayfaya dön"
      className="flex size-10 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
    >
      <ArrowLeft className="size-5" aria-hidden />
    </button>
  );
}
