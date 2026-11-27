"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
    ArrowLeftRight,
    Contrast,
    Droplet,
    Focus,
    Loader2,
    RotateCcw,
    RotateCw,
    Sun,
    Thermometer,
    Undo2,
    ZoomIn,
    ZoomOut,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Ekrandaki kırpma alanı (px) */
const VIEW = 260;
/** Sunucuya gönderilen fotoğrafın boyutu (px) */
const OUTPUT = 512;
/** Döndürme / filtre işlemleri hızlı olsun diye büyük fotoğraflar bu boyuta küçültülür */
const MAX_SOURCE = 2048;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

type Offset = { x: number; y: number };

/** Fotoğrafın görünümü: filtreler bu değerlerin hazır kombinasyonlarıdır */
type Look = {
    brightness: number; // 1 = normal
    contrast: number; // 1 = normal
    saturate: number; // 1 = normal
    warmth: number; // -1 soğuk … 0 … 1 sıcak
    sepia: number; // 0–1
    grayscale: number; // 0–1
    sharpen: number; // 0 … 1
};

const NORMAL: Look = {
    brightness: 1,
    contrast: 1,
    saturate: 1,
    warmth: 0,
    sepia: 0,
    grayscale: 0,
    sharpen: 0,
};

const FILTERS: { name: string; look: Look }[] = [
    { name: "Normal", look: NORMAL },
    { name: "Canlı", look: { ...NORMAL, brightness: 1.05, contrast: 1.15, saturate: 1.4, sharpen: 0.2 } },
    { name: "Sıcak", look: { ...NORMAL, brightness: 1.05, contrast: 1.05, saturate: 1.15, warmth: 0.5 } },
    { name: "Soğuk", look: { ...NORMAL, brightness: 1.03, contrast: 1.05, saturate: 0.95, warmth: -0.5 } },
    { name: "Yumuşak", look: { ...NORMAL, brightness: 1.1, contrast: 0.85, saturate: 0.85, warmth: 0.15 } },
    { name: "Dramatik", look: { ...NORMAL, brightness: 0.95, contrast: 1.35, saturate: 1.1, sharpen: 0.35 } },
    { name: "Vintage", look: { ...NORMAL, brightness: 1.05, contrast: 0.9, saturate: 0.8, warmth: 0.2, sepia: 0.35 } },
    { name: "Siyah-Beyaz", look: { ...NORMAL, brightness: 1.05, contrast: 1.15, grayscale: 1, sharpen: 0.2 } },
];

/** Düzenle sekmesindeki ayarlar: ikon, aralık ve "değişmemiş" değeri */
type AdjustKey = "brightness" | "contrast" | "sharpen" | "saturate" | "warmth";
const ADJUSTMENTS: {
    key: AdjustKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    min: number;
    max: number;
    center: number;
}[] = [
        { key: "brightness", label: "Parlaklık", icon: Sun, min: 0.5, max: 1.5, center: 1 },
        { key: "contrast", label: "Kontrast", icon: Contrast, min: 0.5, max: 1.5, center: 1 },
        { key: "sharpen", label: "Keskinlik", icon: Focus, min: 0, max: 1, center: 0 },
        { key: "saturate", label: "Doygunluk", icon: Droplet, min: 0, max: 2, center: 1 },
        { key: "warmth", label: "Sıcaklık", icon: Thermometer, min: -1, max: 1, center: 0 },
    ];

/** Ayar değerini -100 … +100 olarak gösterir */
function shownValue(value: number, min: number, max: number, center: number): number {
    return Math.round(
        value >= center ? ((value - center) / (max - center)) * 100 : ((value - center) / (center - min)) * 100,
    );
}

function cssFilter(look: Look): string {
    return `brightness(${look.brightness}) contrast(${look.contrast}) saturate(${look.saturate}) sepia(${look.sepia}) grayscale(${look.grayscale})`;
}

/** Keskinleştirme matrisi (3×3): merkez güçlenir, komşular çıkarılır */
function sharpenKernel(amount: number): string {
    const a = amount;
    return `0 ${-a} 0 ${-a} ${1 + 4 * a} ${-a} 0 ${-a} 0`;
}

/** Kaydedilen fotoğrafa önizlemedekiyle aynı keskinleştirmeyi uygular */
function sharpenPixels(ctx: CanvasRenderingContext2D, amount: number) {
    if (amount <= 0) return;
    const source = ctx.getImageData(0, 0, OUTPUT, OUTPUT);
    const result = ctx.createImageData(OUTPUT, OUTPUT);
    const s = source.data;
    const d = result.data;
    const last = OUTPUT - 1;

    for (let y = 0; y < OUTPUT; y++) {
        const up = Math.max(0, y - 1) * OUTPUT;
        const row = y * OUTPUT;
        const down = Math.min(last, y + 1) * OUTPUT;
        for (let x = 0; x < OUTPUT; x++) {
            const left = Math.max(0, x - 1);
            const right = Math.min(last, x + 1);
            const i = (row + x) * 4;
            for (let c = 0; c < 3; c++) {
                const value =
                    s[i + c]! * (1 + 4 * amount) -
                    amount *
                    (s[(up + x) * 4 + c]! +
                        s[(down + x) * 4 + c]! +
                        s[(row + left) * 4 + c]! +
                        s[(row + right) * 4 + c]!);
                d[i + c] = value; // Uint8ClampedArray 0–255 arasına kendisi sıkıştırır
            }
            d[i + 3] = s[i + 3]!;
        }
    }

    ctx.putImageData(result, 0, 0);
}

/** Sıcaklık: fotoğrafın üstüne "soft-light" ile turuncu ya da mavi bir ton bindirilir */
function warmthColor(warmth: number): string | null {
    if (!warmth) return null;
    const alpha = Math.abs(warmth) * 0.35;
    return warmth > 0 ? `rgba(255,140,0,${alpha})` : `rgba(0,110,255,${alpha})`;
}

/** Tarayıcı canvas'ta CSS filtresini destekliyor mu (Safari'nin bazı sürümleri desteklemez) */
function supportsCanvasFilter(ctx: CanvasRenderingContext2D): boolean {
    ctx.filter = "brightness(1.5)";
    const ok = ctx.filter === "brightness(1.5)";
    ctx.filter = "none";
    return ok;
}

/** Canvas filtresi olmayan tarayıcılar için aynı filtrelerin piksel piksel uygulanması */
function applyLookPixels(ctx: CanvasRenderingContext2D, look: Look) {
    const data = ctx.getImageData(0, 0, OUTPUT, OUTPUT);
    const p = data.data;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    const s = look.saturate;
    const se = 1 - look.sepia;
    const gr = 1 - look.grayscale;

    for (let i = 0; i < p.length; i += 4) {
        let r = p[i]! / 255;
        let g = p[i + 1]! / 255;
        let b = p[i + 2]! / 255;

        r = clamp(r * look.brightness);
        g = clamp(g * look.brightness);
        b = clamp(b * look.brightness);

        r = clamp((r - 0.5) * look.contrast + 0.5);
        g = clamp((g - 0.5) * look.contrast + 0.5);
        b = clamp((b - 0.5) * look.contrast + 0.5);

        [r, g, b] = [
            clamp((0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b),
            clamp((0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b),
            clamp((0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b),
        ];

        [r, g, b] = [
            clamp((0.393 + 0.607 * se) * r + (0.769 - 0.769 * se) * g + (0.189 - 0.189 * se) * b),
            clamp((0.349 - 0.349 * se) * r + (0.686 + 0.314 * se) * g + (0.168 - 0.168 * se) * b),
            clamp((0.272 - 0.272 * se) * r + (0.534 - 0.534 * se) * g + (0.131 + 0.869 * se) * b),
        ];

        [r, g, b] = [
            clamp((0.2126 + 0.7874 * gr) * r + (0.7152 - 0.7152 * gr) * g + (0.0722 - 0.0722 * gr) * b),
            clamp((0.2126 - 0.2126 * gr) * r + (0.7152 + 0.2848 * gr) * g + (0.0722 - 0.0722 * gr) * b),
            clamp((0.2126 - 0.2126 * gr) * r + (0.7152 - 0.7152 * gr) * g + (0.0722 + 0.9278 * gr) * b),
        ];

        p[i] = r * 255;
        p[i + 1] = g * 255;
        p[i + 2] = b * 255;
    }

    ctx.putImageData(data, 0, 0);
}

type Source = { canvas: HTMLCanvasElement; url: string };

/**
 * Fotoğraf düzenleyici: yuvarlak alanda sürükleyip yakınlaştırarak kırpma,
 * döndürme, aynalama, hazır filtreler ve parlaklık / kontrast / keskinlik / doygunluk / sıcaklık ayarı.
 * Sonuç 512×512 JPG olarak döner.
 */
export function PhotoCropper({
    file,
    saving,
    onCancel,
    onConfirm,
}: {
    file: File;
    saving: boolean;
    onCancel: () => void;
    onConfirm: (photo: Blob) => void;
}) {
    const [original, setOriginal] = useState<HTMLImageElement | null>(null);
    const [source, setSource] = useState<Source | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [rotation, setRotation] = useState(0); // 90° adımlarıyla, 0–3
    const [flipped, setFlipped] = useState(false);
    const [zoom, setZoom] = useState(1);
    const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
    const [look, setLook] = useState<Look>(NORMAL);
    const [filterName, setFilterName] = useState("Normal");
    const [tab, setTab] = useState<"filters" | "adjust">("filters");
    /** Düzenle sekmesinde seçilen ayar; seçilene kadar kaydırıcı görünmez */
    const [activeAdjust, setActiveAdjust] = useState<AdjustKey | null>(null);
    const drag = useRef<{ x: number; y: number; start: Offset } | null>(null);
    // Önizlemedeki keskinleştirme SVG filtresiyle yapılır; id CSS'te geçerli olsun diye sadeleştirilir
    const sharpenId = `ak-sharpen-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
    const areaRef = useRef<HTMLDivElement>(null);

    // 1) Seçilen dosyayı aç
    useEffect(() => {
        // İptal edilen yüklemenin sonucu dikkate alınmaz
        // (geliştirme modunda bileşen iki kez başlatılır, ilki iptal olur)
        let cancelled = false;
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            if (cancelled) return;
            setError(null);
            setOriginal(img);
        };
        img.onerror = () => {
            if (cancelled) return;
            setError("Bu dosya açılamadı. Fotoğrafı JPG veya PNG olarak kaydedip tekrar deneyin.");
        };
        img.src = url;
        return () => {
            cancelled = true;
            URL.revokeObjectURL(url);
        };
    }, [file]);

    // 2) Döndürme / aynalama uygulanmış çalışma kopyasını hazırla
    useEffect(() => {
        if (!original) return;
        let cancelled = false;
        let url: string | null = null;

        const fit = Math.min(1, MAX_SOURCE / Math.max(original.naturalWidth, original.naturalHeight));
        const w = Math.round(original.naturalWidth * fit);
        const h = Math.round(original.naturalHeight * fit);
        const sideways = rotation % 2 === 1;

        const canvas = document.createElement("canvas");
        canvas.width = sideways ? h : w;
        canvas.height = sideways ? w : h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        // Şeffaf PNG'ler siyah çıkmasın
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.translate(canvas.width / 2, canvas.height / 2);
        if (flipped) ctx.scale(-1, 1); // ekranda yatay aynalama
        ctx.rotate((rotation * Math.PI) / 2);
        ctx.drawImage(original, -w / 2, -h / 2, w, h);

        canvas.toBlob(
            (blob) => {
                if (cancelled || !blob) return;
                url = URL.createObjectURL(blob);
                setSource({ canvas, url });
                setZoom(1);
                setOffset({ x: 0, y: 0 });
            },
            "image/jpeg",
            0.95,
        );

        return () => {
            cancelled = true;
            if (url) URL.revokeObjectURL(url);
        };
    }, [original, rotation, flipped]);

    // Fotoğraf kırpma alanını her zaman tamamen kaplar
    const srcW = source?.canvas.width ?? VIEW;
    const srcH = source?.canvas.height ?? VIEW;
    const baseScale = VIEW / Math.min(srcW, srcH);
    const scale = baseScale * zoom;
    const width = srcW * scale;
    const height = srcH * scale;

    const clamp = useCallback((next: Offset, w: number, h: number): Offset => {
        const maxX = Math.max(0, (w - VIEW) / 2);
        const maxY = Math.max(0, (h - VIEW) / 2);
        return {
            x: Math.min(maxX, Math.max(-maxX, next.x)),
            y: Math.min(maxY, Math.max(-maxY, next.y)),
        };
    }, []);

    const changeZoom = useCallback(
        (next: number) => {
            if (!source) return;
            const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
            const s = baseScale * z;
            setZoom(z);
            setOffset((o) => clamp(o, srcW * s, srcH * s));
        },
        [source, baseScale, srcW, srcH, clamp],
    );

    // Tekerlekle yakınlaştırma (sayfa kaymasın diye passive: false)
    useEffect(() => {
        const el = areaRef.current;
        if (!el) return;
        function onWheel(event: WheelEvent) {
            event.preventDefault();
            changeZoom(zoom + (event.deltaY < 0 ? 0.15 : -0.15));
        }
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
    }, [zoom, changeZoom]);

    function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY, start: offset };
    }

    function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
        if (!drag.current) return;
        const { x, y, start } = drag.current;
        setOffset(clamp({ x: start.x + event.clientX - x, y: start.y + event.clientY - y }, width, height));
    }

    function onPointerUp() {
        drag.current = null;
    }

    /** Aynalanmış fotoğrafta da düğme ekranda gösterdiği yöne döndürsün */
    function rotate(direction: 1 | -1) {
        const step = flipped ? -direction : direction;
        setRotation((r) => (r + step + 4) % 4);
    }

    function chooseFilter(name: string, next: Look) {
        setFilterName(name);
        setLook(next);
    }

    function adjust(key: keyof Look, value: number) {
        setLook((l) => ({ ...l, [key]: value }));
    }

    function resetAll() {
        setRotation(0);
        setFlipped(false);
        setZoom(1);
        setOffset({ x: 0, y: 0 });
        chooseFilter("Normal", NORMAL);
    }

    function handleConfirm() {
        if (!source) return;
        const left = VIEW / 2 - width / 2 + offset.x;
        const top = VIEW / 2 - height / 2 + offset.y;

        const canvas = document.createElement("canvas");
        canvas.width = OUTPUT;
        canvas.height = OUTPUT;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const canFilter = supportsCanvasFilter(ctx);
        ctx.imageSmoothingQuality = "high";
        if (canFilter) ctx.filter = cssFilter(look);
        ctx.drawImage(source.canvas, -left / scale, -top / scale, VIEW / scale, VIEW / scale, 0, 0, OUTPUT, OUTPUT);
        ctx.filter = "none";
        if (!canFilter) applyLookPixels(ctx, look);
        sharpenPixels(ctx, look.sharpen);

        const tint = warmthColor(look.warmth);
        if (tint) {
            ctx.globalCompositeOperation = "soft-light";
            ctx.fillStyle = tint;
            ctx.fillRect(0, 0, OUTPUT, OUTPUT);
            ctx.globalCompositeOperation = "source-over";
        }

        canvas.toBlob(
            (blob) => {
                if (blob) onConfirm(blob);
                else setError("Fotoğraf hazırlanamadı, tekrar deneyin.");
            },
            "image/jpeg",
            0.9,
        );
    }

    const tint = warmthColor(look.warmth);

    return (
        <div className="flex flex-col gap-4">
            {/* Kırpma alanı */}
            <div className="flex flex-col items-center gap-3">
                <div
                    ref={areaRef}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    style={{ width: VIEW, height: VIEW }}
                    className="relative cursor-grab touch-none select-none overflow-hidden rounded-full bg-secondary ring-4 ring-accent active:cursor-grabbing"
                >
                    {source ? (
                        <>
                            <svg aria-hidden width="0" height="0" className="absolute">
                                <filter id={sharpenId}>
                                    <feConvolveMatrix
                                        order="3"
                                        kernelMatrix={sharpenKernel(look.sharpen)}
                                        edgeMode="duplicate"
                                        preserveAlpha="true"
                                    />
                                </filter>
                            </svg>
                            {/* eslint-disable-next-line @next/next/no-img-element -- yerel önizleme */}
                            <img
                                src={source.url}
                                alt=""
                                draggable={false}
                                style={{
                                    width,
                                    height,
                                    left: VIEW / 2 - width / 2 + offset.x,
                                    top: VIEW / 2 - height / 2 + offset.y,
                                    filter: `${look.sharpen > 0 ? `url(#${sharpenId}) ` : ""}${cssFilter(look)}`,
                                }}
                                className="pointer-events-none absolute max-w-none"
                            />
                            {tint && (
                                <div
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: tint, mixBlendMode: "soft-light" }}
                                />
                            )}
                        </>
                    ) : (
                        !error && (
                            <div className="flex size-full items-center justify-center text-muted-foreground">
                                <Loader2 className="size-6 animate-spin" aria-hidden />
                            </div>
                        )
                    )}
                </div>

                {!error && (
                    <div className="flex w-full items-center gap-1">
                        <ToolButton label="Sola döndür" onClick={() => rotate(-1)} disabled={!source}>
                            <RotateCcw className="size-4" aria-hidden />
                        </ToolButton>
                        <ToolButton label="Sağa döndür" onClick={() => rotate(1)} disabled={!source}>
                            <RotateCw className="size-4" aria-hidden />
                        </ToolButton>
                        <ToolButton label="Aynala" onClick={() => setFlipped((f) => !f)} disabled={!source} active={flipped}>
                            <ArrowLeftRight className="size-4" aria-hidden />
                        </ToolButton>

                        <div className="mx-1 flex flex-1 items-center gap-0.5">
                            <ToolButton label="Uzaklaştır" onClick={() => changeZoom(zoom - 0.25)} disabled={!source || zoom <= MIN_ZOOM}>
                                <ZoomOut className="size-4" aria-hidden />
                            </ToolButton>
                            <input
                                type="range"
                                aria-label="Yakınlaştır"
                                min={MIN_ZOOM}
                                max={MAX_ZOOM}
                                step={0.01}
                                value={zoom}
                                onChange={(e) => changeZoom(Number(e.target.value))}
                                disabled={!source}
                                className="min-w-0 flex-1 accent-[var(--primary)]"
                            />
                            <ToolButton label="Yakınlaştır" onClick={() => changeZoom(zoom + 0.25)} disabled={!source || zoom >= MAX_ZOOM}>
                                <ZoomIn className="size-4" aria-hidden />
                            </ToolButton>
                        </div>

                        <ToolButton label="Tümünü sıfırla" onClick={resetAll} disabled={!source}>
                            <Undo2 className="size-4" aria-hidden />
                        </ToolButton>
                    </div>
                )}
            </div>

            {error ? (
                <p role="alert" className="text-center text-sm text-red-600 dark:text-red-400">
                    {error}
                </p>
            ) : (
                <div className="flex flex-col gap-3">
                    {/* Sekmeler */}
                    <div role="tablist" className="flex rounded-lg border border-border p-1">
                        {(
                            [
                                ["filters", "Filtreler"],
                                ["adjust", "Düzenle"],
                            ] as const
                        ).map(([value, label]) => (
                            <button
                                key={value}
                                type="button"
                                role="tab"
                                aria-selected={tab === value}
                                onClick={() => setTab(value)}
                                className={cn(
                                    "h-8 flex-1 rounded-md text-[13px] transition-colors",
                                    tab === value
                                        ? "bg-primary font-medium text-primary-foreground"
                                        : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {label}
                            </button>
                        ))}
                    </div>

                    {tab === "filters" ? (
                        <div className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
                            {FILTERS.map((filter) => {
                                const selected = filterName === filter.name;
                                const thumbTint = warmthColor(filter.look.warmth);
                                return (
                                    <button
                                        key={filter.name}
                                        type="button"
                                        onClick={() => chooseFilter(filter.name, filter.look)}
                                        disabled={!source}
                                        aria-pressed={selected}
                                        className="flex w-16 shrink-0 flex-col items-center gap-1"
                                    >
                                        <span
                                            className={cn(
                                                "relative size-14 overflow-hidden rounded-full bg-secondary ring-2 transition-shadow",
                                                selected ? "ring-primary" : "ring-transparent hover:ring-border",
                                            )}
                                        >
                                            {source && (
                                                // eslint-disable-next-line @next/next/no-img-element -- yerel önizleme
                                                <img
                                                    src={source.url}
                                                    alt=""
                                                    draggable={false}
                                                    style={{ filter: cssFilter(filter.look) }}
                                                    className="size-full object-cover"
                                                />
                                            )}
                                            {thumbTint && (
                                                <span
                                                    className="absolute inset-0"
                                                    style={{ background: thumbTint, mixBlendMode: "soft-light" }}
                                                />
                                            )}
                                        </span>
                                        <span
                                            className={cn(
                                                "w-full truncate text-center text-[11px]",
                                                selected ? "font-semibold text-foreground" : "text-muted-foreground",
                                            )}
                                        >
                                            {filter.name}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3">
                            {/* Instagram'daki gibi: önce ayar seçilir, sonra kaydırıcıyla değiştirilir */}
                            <div className="flex justify-between gap-1">
                                {ADJUSTMENTS.map((item) => {
                                    const Icon = item.icon;
                                    const selected = activeAdjust === item.key;
                                    const changed = Math.abs(look[item.key] - item.center) > 0.005;
                                    return (
                                        <button
                                            key={item.key}
                                            type="button"
                                            onClick={() => setActiveAdjust(selected ? null : item.key)}
                                            disabled={!source}
                                            aria-pressed={selected}
                                            className="flex w-16 flex-col items-center gap-1"
                                        >
                                            <span
                                                className={cn(
                                                    "relative flex size-12 items-center justify-center rounded-full border transition-colors",
                                                    selected
                                                        ? "border-primary bg-primary text-primary-foreground"
                                                        : "border-border text-foreground hover:bg-secondary",
                                                )}
                                            >
                                                <Icon className="size-5" aria-hidden />
                                                {changed && !selected && (
                                                    <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-primary ring-2 ring-popover" />
                                                )}
                                            </span>
                                            <span
                                                className={cn(
                                                    "text-[11px]",
                                                    selected ? "font-semibold text-foreground" : "text-muted-foreground",
                                                )}
                                            >
                                                {item.label}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>

                            {(() => {
                                const item = ADJUSTMENTS.find((a) => a.key === activeAdjust);
                                if (!item) {
                                    return (
                                        <p className="text-center text-xs text-muted-foreground">
                                            Ayarlamak istediğiniz özelliği seçin.
                                        </p>
                                    );
                                }
                                return (
                                    <Adjust
                                        label={item.label}
                                        value={look[item.key]}
                                        min={item.min}
                                        max={item.max}
                                        center={item.center}
                                        onChange={(v) => adjust(item.key, v)}
                                    />
                                );
                            })()}
                        </div>
                    )}
                </div>
            )}

            <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onCancel} disabled={saving} className="h-9">
                    Vazgeç
                </Button>
                <Button
                    type="button"
                    onClick={handleConfirm}
                    disabled={!source || saving || !!error}
                    className="h-9 gap-2"
                >
                    {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                    Kaydet
                </Button>
            </div>
        </div>
    );
}

function ToolButton({
    label,
    onClick,
    disabled,
    active,
    children,
}: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    active?: boolean;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            disabled={disabled}
            className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50",
                active && "bg-secondary text-foreground",
            )}
        >
            {children}
        </button>
    );
}

/** Seçilen ayarın kaydırıcısı: değeri -100 … +100 gösterir; "Sıfırla" ile ilk hâline döner */
function Adjust({
    label,
    value,
    min,
    max,
    center,
    onChange,
}: {
    label: string;
    value: number;
    min: number;
    max: number;
    center: number;
    onChange: (value: number) => void;
}) {
    const shown = shownValue(value, min, max, center);

    return (
        <div className="flex flex-col gap-1.5 rounded-lg bg-secondary/60 px-3 py-2.5">
            <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium">{label}</span>
                <div className="flex items-center gap-3">
                    <span className="tabular-nums text-muted-foreground">{shown > 0 ? `+${shown}` : shown}</span>
                    <button
                        type="button"
                        onClick={() => onChange(center)}
                        disabled={shown === 0}
                        className="text-xs font-medium text-primary hover:underline disabled:pointer-events-none disabled:opacity-40"
                    >
                        Sıfırla
                    </button>
                </div>
            </div>
            <input
                type="range"
                aria-label={label}
                min={min}
                max={max}
                step={0.01}
                value={value}
                onChange={(e) => onChange(Number(e.target.value))}
                onDoubleClick={() => onChange(center)}
                className="w-full accent-[var(--primary)]"
            />
        </div>
    );
}