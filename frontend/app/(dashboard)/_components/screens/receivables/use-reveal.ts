"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Sayfa düğmesi olmadan uzun liste: ilk `step` satır çizilir, liste sonuna
 * yaklaşınca sıradaki `step` satır eklenir. `resetKey` değişince başa döner.
 */
export function useReveal(total: number, resetKey: string, step = 100) {
  const [state, setState] = useState({ key: resetKey, count: step });
  const count = state.key === resetKey ? state.count : step;
  const sentinel = useRef<HTMLTableRowElement | HTMLDivElement | null>(null);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || count >= total) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState({ key: resetKey, count: count + step });
        }
      },
      { rootMargin: "400px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [count, total, resetKey, step]);

  /** Hepsini göster ("en alta" için) */
  const showAll = () => setState({ key: resetKey, count: Math.max(total, step) });
  return { count: Math.min(count, total), more: count < total, sentinel, showAll };
}
