"use client";

import { useEffect, useRef, type RefObject } from "react";

import { SnowEngine } from "./snow-engine";

/**
 * Giriş ekranını kaplayan kar. Tıklamaları engellemez; yalnızca imlecin
 * hareketini dinler, böylece kartın üstündeki ve yerdeki kar itilebilir.
 */
export function SnowPlayground({
  areaRef,
  cardRef,
  lightRef,
}: {
  /** Karın yağdığı alan (relative olmalı) */
  areaRef: RefObject<HTMLElement | null>;
  /** Üstünde kar biriken kart */
  cardRef: RefObject<HTMLElement | null>;
  /** Açık renkli bölüm: burada kar hafif mavi çizilir */
  lightRef: RefObject<HTMLElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const area = areaRef.current;
    const card = cardRef.current;
    if (!canvas || !area || !card) return;

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const engine = new SnowEngine(canvas, !calm);

    function measure() {
      const a = area!.getBoundingClientRect();
      const c = card!.getBoundingClientRect();
      const light = lightRef.current?.getBoundingClientRect();
      const dark = document.documentElement.dataset.theme === "dark";
      engine.setLayout({
        width: a.width,
        height: a.height,
        card: {
          left: c.left - a.left,
          right: c.right - a.left,
          top: c.top - a.top,
          bottom: c.bottom - a.top,
        },
        lightFrom: dark || !light ? Infinity : light.left - a.left,
      });
    }

    const at = (event: PointerEvent) => {
      const a = area.getBoundingClientRect();
      return [event.clientX - a.left, event.clientY - a.top] as const;
    };
    const onDown = (event: PointerEvent) => engine.pointerDown(...at(event));
    const onMove = (event: PointerEvent) => engine.pointerMove(...at(event));
    const onEnd = () => engine.pointerEnd();

    measure();
    engine.start();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(card);
    area.addEventListener("pointerdown", onDown);
    area.addEventListener("pointermove", onMove);
    area.addEventListener("pointerleave", onEnd);
    area.addEventListener("pointercancel", onEnd);

    return () => {
      engine.stop();
      observer.disconnect();
      area.removeEventListener("pointerdown", onDown);
      area.removeEventListener("pointermove", onMove);
      area.removeEventListener("pointerleave", onEnd);
      area.removeEventListener("pointercancel", onEnd);
    };
  }, [areaRef, cardRef, lightRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 size-full"
    />
  );
}
