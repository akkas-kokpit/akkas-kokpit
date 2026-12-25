/**
 * Kutuyu bulunduğu yerden ekranın altına kadar uzatır; kaydırma kutunun
 * içinde olur, üstteki başlık ve filtreler hep görünür kalır.
 *
 * Kullanım (React 19 ref temizleme): <div ref={fitToViewport} className="overflow-auto">
 *
 * - Pencere boyutu ya da üstteki içerik (ör. Ekip durumu açılıp kapanınca)
 *   değişince yeniden hesaplanır.
 * - Sayfa küçültülmüşse (layout'ta lg:[zoom:...]) oran kendiliğinden hesaba katılır.
 * - Kutu gizliyse (ör. telefonda md:block ile saklı) dokunmaz.
 */

/** Kutunun ekranın altından bırakacağı boşluk (px, ekranda görünen) */
const BOTTOM_GAP = 16;
/** Çok kısa ekranda bile en az bu kadar yükseklik (px, ekranda görünen) */
const MIN_HEIGHT = 320;

export function fitToViewport(element: HTMLElement | null): (() => void) | undefined {
  if (!element) return undefined;

  let frame = 0;

  function update() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!element) return;
      // Gizliyse (display: none) ölçülemez
      if (element.offsetParent === null) {
        element.style.height = "";
        return;
      }
      const zoom =
        (element as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
      // Sayfanın en üstüne göre konum: sayfa kaydırılmış olsa da aynı sonuç
      const top = element.getBoundingClientRect().top + window.scrollY;
      const visible = Math.max(MIN_HEIGHT, window.innerHeight - top - BOTTOM_GAP);
      // Kutunun kendi ölçüleri de küçültülür; görünen yüksekliği tutturmak için bölünür
      element.style.height = `${Math.round(visible / zoom)}px`;
    });
  }

  update();
  window.addEventListener("resize", update);
  // Üstteki içerik büyüyüp küçülünce kutunun başladığı yer değişir
  const observer = new ResizeObserver(update);
  observer.observe(document.body);
  if (element.parentElement) observer.observe(element.parentElement);

  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", update);
    observer.disconnect();
    element.style.height = "";
  };
}
