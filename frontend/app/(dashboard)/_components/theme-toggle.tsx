"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

import {
  applyTheme,
  getCurrentTheme,
  subscribeTheme,
  type Theme,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Üst çubukta açık / koyu tema butonu.
 * Açık temadayken ay, koyu temadayken güneş görünür; basınca diğerine geçer.
 */
export function ThemeToggle({ className }: { className?: string }) {
  // Sunucuda tema bilinmez; ilk çizimde "light" varsayılır, tarayıcıda gerçeği okunur
  const theme = useSyncExternalStore<Theme>(
    subscribeTheme,
    getCurrentTheme,
    () => "light",
  );
  const isDark = theme === "dark";
  const label = isDark ? "Açık temaya geç" : "Koyu temaya geç";

  return (
    <button
      type="button"
      onClick={() => applyTheme(isDark ? "light" : "dark")}
      aria-label={label}
      title={label}
      className={cn(
        "flex size-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-sidebar-foreground transition-colors hover:border-white/30 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:size-[50px]",
        className,
      )}
    >
      {isDark ? (
        <Sun className="size-[18px] sm:size-5" aria-hidden />
      ) : (
        <Moon className="size-[18px] sm:size-5" aria-hidden />
      )}
    </button>
  );
}
