"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import "./season.css";

/** Işık patlaması: x, y, yarıçap (hepsi genişliğe oranla), kol sayısı, renk, başlangıç (sn), uç biçimi */
type Burst = {
  x: number;
  y: number;
  r: number;
  rays: number;
  color: string;
  delay: number;
  star?: boolean;
};

const TURQUOISE = "#6ad6f0";
const ICE = "#d4f1f8";
const GOLD = "#ffdf9e";

const BURSTS: Burst[] = [
  { x: 0.2, y: 0.12, r: 0.105, rays: 22, color: TURQUOISE, delay: 0 },
  { x: 0.8, y: 0.125, r: 0.115, rays: 26, color: ICE, delay: 0.9, star: true },
  { x: 0.475, y: 0.105, r: 0.095, rays: 20, color: GOLD, delay: 1.9 },
  { x: 0.115, y: 0.31, r: 0.09, rays: 20, color: ICE, delay: 2.7 },
  { x: 0.63, y: 0.32, r: 0.115, rays: 26, color: TURQUOISE, delay: 3.5 },
  { x: 0.9, y: 0.32, r: 0.085, rays: 18, color: GOLD, delay: 4.3, star: true },
  { x: 0.36, y: 0.3, r: 0.12, rays: 28, color: TURQUOISE, delay: 5.0, star: true },
];
/** Bir patlamanın görünür kaldığı süre ve yeniden başlama aralığı (sn) */
const BURST_LIFE = 4.6;
const BURST_CYCLE = 6;

const HEIGHT_RATIO = 0.46;
const BASELINE = 0.36;
const DIGITS = "2027";

const easeOut = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

function drawStar(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 ? r * 0.45 : r;
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    c.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  c.fill();
}

/** age: patlamanın yaşı (sn). color verilirse patlamanın kendi rengi yerine kullanılır. */
function drawBurst(
  c: CanvasRenderingContext2D,
  burst: Burst,
  width: number,
  age: number,
  color = burst.color,
) {
  if (age < 0 || age > BURST_LIFE) return;
  const spread = easeOut(age / 1.7);
  const fade = Math.min(1, (BURST_LIFE - age) / 1.8);
  const x = burst.x * width;
  const y = burst.y * width;
  const reach = burst.r * width * spread;
  const dot = Math.max(0.5, width * 0.0025);
  const rings = 7;

  c.fillStyle = color;
  for (let i = 0; i < burst.rays; i++) {
    const angle = (i / burst.rays) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let j = 1; j <= rings; j++) {
      const distance = reach * (0.22 + (0.78 * j) / rings);
      const tip = j === rings;
      // Uçlar parlak, içe doğru sönük; ışık dışa doğru dalga dalga akar
      const wave = 0.65 + 0.35 * Math.sin(age * 5 - j * 0.9);
      c.globalAlpha = fade * (tip ? 1 : (0.45 + (0.45 * j) / rings) * wave);
      const px = x + cos * distance;
      const py = y + sin * distance;
      if (tip && burst.star) {
        drawStar(c, px, py, dot * 2.4);
      } else {
        c.beginPath();
        c.arc(px, py, tip ? dot * 1.7 : dot, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  c.globalAlpha = 1;
}

/**
 * Hareketli "2027": rakamlar sırayla yerden yükselir, çevrelerinde ve içlerinde
 * noktalı ışık patlamaları açılıp söner. Renkler Kokpit'in turkuazı.
 */
export function NewYearSign({
  caption,
  className,
}: {
  /** Rakamların üstündeki yazı; dar yerlerde verilmez */
  caption?: string;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const layer = document.createElement("canvas");
    const inner = layer.getContext("2d");
    if (!canvas || !context || !inner) return;

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const family = getComputedStyle(canvas).fontFamily;
    let width = 0;
    let height = 0;
    let ratio = 1;
    let frame = 0;
    const started = performance.now();

    function draw(seconds: number) {
      if (!width || !context || !inner) return;
      const ageOf = (burst: Burst) =>
        calm ? 2 : seconds < burst.delay + 1 ? -1 : (seconds - burst.delay - 1) % BURST_CYCLE;

      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      for (const burst of BURSTS) drawBurst(context, burst, width, ageOf(burst));

      // Rakamlar ayrı katmanda çizilir; patlamalar yalnızca rakamların içinde beyaza döner
      inner.setTransform(ratio, 0, 0, ratio, 0, 0);
      inner.globalCompositeOperation = "source-over";
      inner.clearRect(0, 0, width, height);
      inner.font = `700 ${width * 0.325}px ${family}`;
      inner.textBaseline = "alphabetic";

      const baseline = width * BASELINE;
      const fill = inner.createLinearGradient(0, width * 0.13, 0, baseline);
      fill.addColorStop(0, "#157f93");
      fill.addColorStop(0.55, "#35b9d2");
      fill.addColorStop(1, "#a9ecfa");
      inner.fillStyle = fill;

      inner.save();
      inner.beginPath();
      inner.rect(0, 0, width, baseline + width * 0.006);
      inner.clip();
      const advance = inner.measureText("0").width;
      const left = (width - advance * DIGITS.length) / 2;
      [...DIGITS].forEach((digit, i) => {
        const rise = calm ? 1 : easeOut((seconds - 0.15 - i * 0.18) / 0.9);
        inner.fillText(digit, left + advance * i, baseline + (1 - rise) * width * 0.26);
      });
      inner.restore();

      inner.globalCompositeOperation = "source-atop";
      for (const burst of BURSTS) drawBurst(inner, burst, width, ageOf(burst), "#ffffff");

      // Rakamların üstünden ara ara geçen ışık
      if (!calm) {
        const x = ((seconds % 5.5) / 2) * width * 1.4 - width * 0.2;
        const sweep = inner.createLinearGradient(x - width * 0.07, 0, x + width * 0.07, width * 0.05);
        sweep.addColorStop(0, "rgba(255,255,255,0)");
        sweep.addColorStop(0.5, "rgba(255,255,255,0.55)");
        sweep.addColorStop(1, "rgba(255,255,255,0)");
        inner.fillStyle = sweep;
        inner.fillRect(0, 0, width, height);
      }

      // Rakamın arkasındaki noktalar görünmesin diye önce koyu gölge, sonra rakam
      context.save();
      context.shadowColor = "rgba(4, 28, 35, 0.55)";
      context.shadowBlur = width * 0.02 * ratio;
      context.drawImage(layer, 0, 0, width, height);
      context.restore();
    }

    function resize() {
      if (!canvas) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      for (const target of [canvas, layer]) {
        target.width = Math.round(width * ratio);
        target.height = Math.round(height * ratio);
      }
      draw((performance.now() - started) / 1000);
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    // Yazı tipi sonradan gelirse sabit görüntü de doğru yazı tipiyle çizilsin
    void document.fonts.load(`700 40px ${family}`, DIGITS).then(resize, () => undefined);

    if (!calm) {
      const loop = (now: number) => {
        draw((now - started) / 1000);
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
    }

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <div className={cn("pointer-events-none", className)}>
      {caption && (
        <p className="season-caption text-center text-lg font-semibold tracking-wide lg:text-2xl">
          {caption}
        </p>
      )}
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="2027"
        className="block w-full font-sans"
        style={{ aspectRatio: `1 / ${HEIGHT_RATIO}` }}
      />
    </div>
  );
}
