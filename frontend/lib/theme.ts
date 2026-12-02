/**
 * Açık / koyu tema.
 * Seçim tarayıcıda saklanır; hiç seçilmediyse cihazın ayarı (sistem teması) kullanılır.
 * <html data-theme="dark"> bütün renkleri değiştirir (globals.css).
 * Sınıf yerine nitelik kullanılır: React sayfa geçişlerinde <html> sınıfını yeniden yazar.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "kokpit-theme";

/**
 * Sayfa çizilmeden önce çalışan küçük betik (layout.tsx <head> içinde).
 * Böylece koyu temada sayfa bir an beyaz yanıp sönmez.
 */
export const themeInitScript = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}var r=document.documentElement;r.dataset.theme=t;r.style.colorScheme=t}catch(e){}})();`;

export function getCurrentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  // Geçiş anında animasyonları kapat; renkler tek seferde değişsin
  root.classList.add("theme-switching");
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Gizli sekme vb.: seçim sadece bu sayfada geçerli olur
  }
  window.dispatchEvent(new Event("kokpit-theme-change"));
  requestAnimationFrame(() => {
    requestAnimationFrame(() => root.classList.remove("theme-switching"));
  });
}

/** useSyncExternalStore için: tema değişince (bu sekmede ya da başka sekmede) haber ver */
export function subscribeTheme(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== THEME_STORAGE_KEY) return;
    const next = event.newValue === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    onChange();
  }
  window.addEventListener("kokpit-theme-change", onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener("kokpit-theme-change", onChange);
    window.removeEventListener("storage", onStorage);
  };
}
