import { useEffect, useRef, useState } from "react";

import { CHECKUP_SECTIONS } from "@/lib/checkup-completion";

/**
 * Kaydedilmemiş değişiklik varken:
 * - sekme kapatma / yenilemede tarayıcı uyarısı gösterir
 * - aynı sitedeki bağlantı tıklamalarını durdurup `onBlockedNavigation` çağırır
 */
export function useUnsavedChangesGuard(
  isDirty: boolean,
  onBlockedNavigation: (href: string) => void,
) {
  const callbackRef = useRef(onBlockedNavigation);
  useEffect(() => {
    callbackRef.current = onBlockedNavigation;
  });

  useEffect(() => {
    if (!isDirty) return;

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (!isDirty) return;

    function handleClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;

      event.preventDefault();
      event.stopPropagation();
      callbackRef.current(url.pathname + url.search + url.hash);
    }

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [isDirty]);
}

/** Ekranda görünen form bölümünün id'sini döner */
export function useActiveSection() {
  const [activeSection, setActiveSection] = useState<string>(
    CHECKUP_SECTIONS[0].id,
  );

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActiveSection(visible.target.id);
      },
      { rootMargin: "-140px 0px -60% 0px" },
    );

    CHECKUP_SECTIONS.forEach((section) => {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    });

    return () => observer.disconnect();
  }, []);

  return activeSection;
}