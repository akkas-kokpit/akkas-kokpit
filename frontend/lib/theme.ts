/**
 * Görünüm: açık / koyu tema ve ana renk.
 * Seçimler tarayıcıda saklanır; hiç seçilmediyse açık tema ve kurumsal renkle başlar
 * (cihaz koyu modda olsa bile).
 *   <html data-theme="dark">   bütün renkleri koyuya çevirir (globals.css)
 *   <html data-accent="pembe"> ana rengi değiştirir; kurumsal renkte nitelik hiç yazılmaz
 * Sınıf yerine nitelik kullanılır: React sayfa geçişlerinde <html> sınıfını yeniden yazar.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "kokpit-theme";
export const ACCENT_STORAGE_KEY = "kokpit-accent";

/**
 * Hazır renkler. "hue" ve "chroma" globals.css'teki --tema-h / --tema-c ile aynı;
 * menüdeki renk yuvarlaklarını çizmek için burada da tutuluyor.
 * Yeni renk eklerken globals.css'e de aynı adla bir satır ekleyin.
 */
export const ACCENTS = [
  { id: "kurumsal", label: "Kurumsal", swatch: "#1fa3b0" },
  { id: "mavi", label: "Mavi", hue: 255, chroma: 1 },
  { id: "lila", label: "Lila", hue: 300, chroma: 0.85 },
  { id: "pembe", label: "Pembe", hue: 352, chroma: 0.95 },
  { id: "mercan", label: "Mercan", hue: 30, chroma: 0.95 },
  { id: "yesil", label: "Yeşil", hue: 155, chroma: 0.8 },
  { id: "grafit", label: "Grafit", hue: 250, chroma: 0.12 },
] as const;

export type Accent = (typeof ACCENTS)[number]["id"];

export const DEFAULT_ACCENT: Accent = "kurumsal";

const ACCENT_IDS: readonly string[] = ACCENTS.map((a) => a.id);

export function isAccent(value: unknown): value is Accent {
  return typeof value === "string" && ACCENT_IDS.includes(value);
}

/** Menüde gösterilen renk yuvarlağının rengi (açık temadaki vurgu rengi) */
export function accentSwatch(accent: (typeof ACCENTS)[number]): string {
  if ("swatch" in accent) return accent.swatch;
  return `oklch(0.62 ${(0.15 * accent.chroma).toFixed(3)} ${accent.hue})`;
}

/**
 * Sayfa çizilmeden önce çalışan küçük betik (layout.tsx <head> içinde).
 * Böylece koyu temada sayfa bir an beyaz yanıp sönmez, seçilen renk de ilk anda gelir.
 */
export const themeInitScript = `(function(){try{var r=document.documentElement;var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="dark"){t="light"}r.dataset.theme=t;r.style.colorScheme=t;var a=localStorage.getItem("${ACCENT_STORAGE_KEY}");if(a&&a!=="${DEFAULT_ACCENT}"&&${JSON.stringify(ACCENT_IDS)}.indexOf(a)>-1){r.dataset.accent=a}}catch(e){}})();`;

const CHANGE_EVENT = "kokpit-theme-change";

export function getCurrentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function getCurrentAccent(): Accent {
  const value = document.documentElement.dataset.accent;
  return isAccent(value) ? value : DEFAULT_ACCENT;
}

function setRootTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

function setRootAccent(accent: Accent) {
  const root = document.documentElement;
  if (accent === DEFAULT_ACCENT) delete root.dataset.accent;
  else root.dataset.accent = accent;
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Gizli sekme vb.: seçim sadece bu sayfada geçerli olur
  }
}

/** Renkler tek seferde değişsin; geçiş animasyonları bir kare boyunca kapalı */
function withoutTransitions(change: () => void) {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  change();
  window.dispatchEvent(new Event(CHANGE_EVENT));
  requestAnimationFrame(() => {
    requestAnimationFrame(() => root.classList.remove("theme-switching"));
  });
}

export function applyTheme(theme: Theme) {
  withoutTransitions(() => setRootTheme(theme));
  save(THEME_STORAGE_KEY, theme);
}

export function applyAccent(accent: Accent) {
  withoutTransitions(() => setRootAccent(accent));
  save(ACCENT_STORAGE_KEY, accent);
}

/** useSyncExternalStore için: tema ya da renk değişince (bu sekmede ya da başka sekmede) haber ver */
export function subscribeTheme(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === THEME_STORAGE_KEY) {
      setRootTheme(event.newValue === "dark" ? "dark" : "light");
      onChange();
    } else if (event.key === ACCENT_STORAGE_KEY) {
      setRootAccent(isAccent(event.newValue) ? event.newValue : DEFAULT_ACCENT);
      onChange();
    }
  }
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}
