"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Crop, Droplets, Loader2, Pencil, RotateCw, Smile, Sparkles, Type, Undo2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Büyük fotoğraflar bu kenar uzunluğuna küçültülür (hız ve dosya boyutu için) */
const MAX_SIDE = 2560;
/** Geri al adımı sınırı */
const MAX_HISTORY = 20;

const COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#111827", "#ffffff"];
const SIZES = [
    { label: "İnce", value: 0.004 },
    { label: "Orta", value: 0.008 },
    { label: "Kalın", value: 0.016 },
];

type Tool = "draw" | "text" | "emoji" | "blur" | "filter" | "crop";

const STICKERS = ["👍", "❤️", "😂", "😊", "🎉", "✅", "❌", "⚠️", "👉", "⭐", "🔥", "💯", "❓", "📌", "👀", "🙏"];

/** Filtreler: her piksele uygulanan renk dönüşümü */
const FILTERS: { label: string; apply: (r: number, g: number, b: number) => [number, number, number] }[] = [
    {
        label: "Siyah-beyaz",
        apply: (r, g, b) => {
            const v = 0.299 * r + 0.587 * g + 0.114 * b;
            return [v, v, v];
        },
    },
    {
        label: "Sepya",
        apply: (r, g, b) => [
            0.393 * r + 0.769 * g + 0.189 * b,
            0.349 * r + 0.686 * g + 0.168 * b,
            0.272 * r + 0.534 * g + 0.131 * b,
        ],
    },
    {
        label: "Canlı",
        apply: (r, g, b) => {
            const v = (r + g + b) / 3;
            return [v + (r - v) * 1.45, v + (g - v) * 1.45, v + (b - v) * 1.45];
        },
    },
    { label: "Sıcak", apply: (r, g, b) => [r * 1.08 + 10, g * 1.02, b * 0.88] },
    { label: "Soğuk", apply: (r, g, b) => [r * 0.9, g * 1.0, b * 1.12 + 10] },
    { label: "Aydınlık", apply: (r, g, b) => [r * 1.15 + 12, g * 1.15 + 12, b * 1.15 + 12] },
];
type Rect = { x: number; y: number; w: number; h: number };

/**
 * Göndermeden önce fotoğraf düzenleme: kalemle çizme, kırpma, döndürme,
 * geri alma. Sonuç aynı adla yeni bir dosya olarak döner.
 */
export function ImageEditor({
    file,
    onCancel,
    onSave,
}: {
    file: File;
    onCancel: () => void;
    onSave: (file: File) => void;
}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const historyRef = useRef<ImageData[]>([]);
    const drawingRef = useRef<{ x: number; y: number } | null>(null);
    const cropStartRef = useRef<{ x: number; y: number } | null>(null);

    const [ready, setReady] = useState(false);
    const [tool, setTool] = useState<Tool>("draw");
    const [color, setColor] = useState(COLORS[0]!);
    const [size, setSize] = useState(SIZES[1]!.value);
    const [crop, setCrop] = useState<Rect | null>(null);
    const [sticker, setSticker] = useState(STICKERS[0]!);
    /** Yazı aracında dokunulan nokta: yazı kutusu orada açılır */
    const [textAt, setTextAt] = useState<{ x: number; y: number; left: number; top: number } | null>(null);
    const [textValue, setTextValue] = useState("");
    const [canUndo, setCanUndo] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    /* ---------- Yükleme ---------- */

    useEffect(() => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
            canvas.width = Math.round(image.naturalWidth * scale);
            canvas.height = Math.round(image.naturalHeight * scale);
            const context = canvas.getContext("2d");
            if (!context) return;
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            URL.revokeObjectURL(url);
            setReady(true);
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            setError("Fotoğraf açılamadı.");
        };
        image.src = url;
    }, [file]);

    // Esc: kırpma seçimini ya da düzenleyiciyi kapatır
    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            if (crop) setCrop(null);
            else onCancel();
        }
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [crop, onCancel]);

    /* ---------- Yardımcılar ---------- */

    const context = () => canvasRef.current?.getContext("2d") ?? null;

    /** Ekrandaki nokta → tuval koordinatı */
    function toCanvas(event: React.PointerEvent): { x: number; y: number } {
        const canvas = canvasRef.current!;
        const box = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - box.left) / box.width) * canvas.width,
            y: ((event.clientY - box.top) / box.height) * canvas.height,
        };
    }

    const snapshot = useCallback(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
        if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift();
        setCanUndo(true);
    }, []);

    function undo() {
        const canvas = canvasRef.current;
        const previous = historyRef.current.pop();
        if (!canvas || !previous) return;
        canvas.width = previous.width;
        canvas.height = previous.height;
        context()?.putImageData(previous, 0, 0);
        setCanUndo(historyRef.current.length > 0);
        setCrop(null);
    }

    /* ---------- Çizim ---------- */

    function strokeTo(point: { x: number; y: number }) {
        const ctx = context();
        const canvas = canvasRef.current;
        const from = drawingRef.current;
        if (!ctx || !canvas || !from) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, Math.max(canvas.width, canvas.height) * size);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(point.x, point.y);
        ctx.stroke();
        drawingRef.current = point;
    }

    /* ---------- Bulanıklaştırma (pikselleştirme) ---------- */

    function blurAt(point: { x: number; y: number }) {
        const ctx = context();
        const canvas = canvasRef.current;
        if (!ctx || !canvas) return;
        const side = Math.max(canvas.width, canvas.height);
        const radius = Math.max(12, side * size * 3);
        const cell = Math.max(6, Math.round(side * 0.012));
        const x0 = Math.max(0, Math.floor((point.x - radius) / cell) * cell);
        const y0 = Math.max(0, Math.floor((point.y - radius) / cell) * cell);
        const x1 = Math.min(canvas.width, point.x + radius);
        const y1 = Math.min(canvas.height, point.y + radius);
        const w = Math.ceil(x1 - x0);
        const h = Math.ceil(y1 - y0);
        if (w <= 0 || h <= 0) return;
        const data = ctx.getImageData(x0, y0, w, h);
        const px = data.data;
        for (let cy = 0; cy < h; cy += cell) {
            for (let cx = 0; cx < w; cx += cell) {
                let r = 0, g = 0, b = 0, n = 0;
                for (let y = cy; y < Math.min(cy + cell, h); y++) {
                    for (let x = cx; x < Math.min(cx + cell, w); x++) {
                        const i = (y * w + x) * 4;
                        r += px[i]!; g += px[i + 1]!; b += px[i + 2]!; n++;
                    }
                }
                r /= n; g /= n; b /= n;
                for (let y = cy; y < Math.min(cy + cell, h); y++) {
                    for (let x = cx; x < Math.min(cx + cell, w); x++) {
                        const i = (y * w + x) * 4;
                        px[i] = r; px[i + 1] = g; px[i + 2] = b;
                    }
                }
            }
        }
        ctx.putImageData(data, x0, y0);
    }

    /* ---------- Yazı ve çıkartma ---------- */

    function placeText(text: string, at: { x: number; y: number }, emoji = false) {
        const ctx = context();
        const canvas = canvasRef.current;
        if (!ctx || !canvas || !text.trim()) return;
        snapshot();
        const side = Math.max(canvas.width, canvas.height);
        const fontSize = Math.round(side * (emoji ? 0.09 : size * 6 + 0.02));
        ctx.font = `bold ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (!emoji) {
            // Her zeminde okunsun diye kontrast kenar
            ctx.lineWidth = Math.max(2, fontSize * 0.12);
            ctx.strokeStyle = color === "#ffffff" ? "#111827" : "#ffffff";
            ctx.lineJoin = "round";
            ctx.strokeText(text, at.x, at.y);
            ctx.fillStyle = color;
        }
        ctx.fillText(text, at.x, at.y);
    }

    function commitText() {
        if (textAt && textValue.trim()) placeText(textValue.trim(), textAt);
        setTextAt(null);
        setTextValue("");
    }

    /* ---------- Filtre ---------- */

    function applyFilter(index: number) {
        const ctx = context();
        const canvas = canvasRef.current;
        const filter = FILTERS[index];
        if (!ctx || !canvas || !filter) return;
        snapshot();
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = data.data;
        for (let i = 0; i < px.length; i += 4) {
            const [r, g, b] = filter.apply(px[i]!, px[i + 1]!, px[i + 2]!);
            px[i] = r; px[i + 1] = g; px[i + 2] = b;
        }
        ctx.putImageData(data, 0, 0);
    }

    /* ---------- Kırpma ---------- */

    function normalized(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
        const canvas = canvasRef.current!;
        const x1 = Math.max(0, Math.min(a.x, b.x));
        const y1 = Math.max(0, Math.min(a.y, b.y));
        const x2 = Math.min(canvas.width, Math.max(a.x, b.x));
        const y2 = Math.min(canvas.height, Math.max(a.y, b.y));
        return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }

    function applyCrop() {
        const canvas = canvasRef.current;
        const ctx = context();
        if (!canvas || !ctx || !crop || crop.w < 8 || crop.h < 8) return;
        snapshot();
        const data = ctx.getImageData(Math.round(crop.x), Math.round(crop.y), Math.round(crop.w), Math.round(crop.h));
        canvas.width = data.width;
        canvas.height = data.height;
        ctx.putImageData(data, 0, 0);
        setCrop(null);
        setTool("draw");
    }

    /* ---------- Döndürme ---------- */

    function rotate() {
        const canvas = canvasRef.current;
        const ctx = context();
        if (!canvas || !ctx) return;
        snapshot();
        const copy = document.createElement("canvas");
        copy.width = canvas.width;
        copy.height = canvas.height;
        copy.getContext("2d")?.drawImage(canvas, 0, 0);
        canvas.width = copy.height;
        canvas.height = copy.width;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.translate(canvas.width, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(copy, 0, 0);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        setCrop(null);
    }

    /* ---------- Kaydet ---------- */

    function save() {
        const canvas = canvasRef.current;
        if (!canvas) return;
        setSaving(true);
        const isPng = /\.png$/i.test(file.name) || file.type === "image/png";
        const type = isPng ? "image/png" : "image/jpeg";
        canvas.toBlob(
            (blob) => {
                setSaving(false);
                if (!blob) {
                    setError("Fotoğraf kaydedilemedi.");
                    return;
                }
                const base = file.name.replace(/\.[^.]+$/, "") || "foto";
                onSave(new File([blob], `${base}.${isPng ? "png" : "jpg"}`, { type }));
            },
            type,
            0.9,
        );
    }

    /* ---------- Kırpma kutusunun ekrandaki yeri ---------- */

    const [cropBox, setCropBox] = useState<React.CSSProperties | null>(null);
    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        const stage = stageRef.current;
        if (!crop || !canvas || !stage) {
            setCropBox(null);
            return;
        }
        const box = canvas.getBoundingClientRect();
        const outer = stage.getBoundingClientRect();
        const sx = box.width / canvas.width;
        const sy = box.height / canvas.height;
        setCropBox({
            left: box.left - outer.left + crop.x * sx,
            top: box.top - outer.top + crop.y * sy,
            width: crop.w * sx,
            height: crop.h * sy,
        });
    }, [crop]);

    return (
        <div role="dialog" aria-modal aria-label="Fotoğrafı düzenle" className="fixed inset-0 z-[60] flex flex-col bg-black/90">
            {/* Üst çubuk */}
            <header className="flex items-center justify-between gap-2 px-3 py-2.5 text-white sm:px-5">
                <Button variant="ghost" size="icon" onClick={onCancel} aria-label="Vazgeç" className="text-white hover:bg-white/10 hover:text-white">
                    <X />
                </Button>
                <div className="flex items-center gap-0.5 overflow-x-auto sm:gap-1">
                    {(
                        [
                            { id: "draw", label: "Kalem", icon: <Pencil /> },
                            { id: "text", label: "Yazı", icon: <Type /> },
                            { id: "emoji", label: "Çıkartma", icon: <Smile /> },
                            { id: "blur", label: "Bulanıklaştır", icon: <Droplets /> },
                            { id: "filter", label: "Filtre", icon: <Sparkles /> },
                            { id: "crop", label: "Kırp", icon: <Crop /> },
                        ] as const
                    ).map((item) => (
                        <ToolButton
                            key={item.id}
                            active={tool === item.id}
                            onClick={() => {
                                commitText();
                                setTool(item.id);
                                if (item.id !== "crop") setCrop(null);
                            }}
                            label={item.label}
                        >
                            {item.icon}
                        </ToolButton>
                    ))}
                    <ToolButton onClick={rotate} label="Döndür" disabled={!ready}>
                        <RotateCw />
                    </ToolButton>
                    <ToolButton onClick={undo} label="Geri al" disabled={!canUndo}>
                        <Undo2 />
                    </ToolButton>
                </div>
                <Button
                    onClick={() => {
                        commitText();
                        // Yazı kutusundaki metin tuvale geçtikten sonra kaydedilir
                        window.setTimeout(save, 0);
                    }}
                    disabled={!ready || saving}
                    className="gap-1.5"
                >
                    {saving ? <Loader2 className="animate-spin" /> : <Check />}
                    Bitti
                </Button>
            </header>

            {/* Fotoğraf */}
            <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center p-3 sm:p-6">
                {!ready && !error && <Loader2 className="size-8 animate-spin text-white/70" />}
                {error && <p className="text-sm text-white">{error}</p>}
                <canvas
                    ref={canvasRef}
                    className={cn(
                        "max-h-full max-w-full touch-none rounded-md shadow-2xl",
                        !ready && "hidden",
                        tool === "crop" ? "cursor-cell" : tool === "text" ? "cursor-text" : "cursor-crosshair",
                    )}
                    onPointerDown={(event) => {
                        if (!ready) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        const point = toCanvas(event);
                        if (tool === "draw") {
                            snapshot();
                            drawingRef.current = point;
                            strokeTo({ x: point.x + 0.01, y: point.y + 0.01 });
                        } else if (tool === "blur") {
                            snapshot();
                            drawingRef.current = point;
                            blurAt(point);
                        } else if (tool === "emoji") {
                            placeText(sticker, point, true);
                        } else if (tool === "text") {
                            // Tuval odağı almasın: açılan yazı kutusu odakta kalsın
                            event.preventDefault();
                            commitText();
                            const stage = stageRef.current!.getBoundingClientRect();
                            setTextAt({ ...point, left: event.clientX - stage.left, top: event.clientY - stage.top });
                        } else if (tool === "crop") {
                            cropStartRef.current = point;
                            setCrop({ x: point.x, y: point.y, w: 0, h: 0 });
                        }
                    }}
                    onPointerMove={(event) => {
                        if (tool === "draw" && drawingRef.current) strokeTo(toCanvas(event));
                        if (tool === "blur" && drawingRef.current) blurAt(toCanvas(event));
                        if (tool === "crop" && cropStartRef.current) setCrop(normalized(cropStartRef.current, toCanvas(event)));
                    }}
                    onPointerUp={() => {
                        drawingRef.current = null;
                        cropStartRef.current = null;
                    }}
                    onPointerCancel={() => {
                        drawingRef.current = null;
                        cropStartRef.current = null;
                    }}
                />
                {textAt && (
                    <input
                        ref={(element) => {
                            if (element && document.activeElement !== element) {
                                window.setTimeout(() => element.focus(), 0);
                            }
                        }}
                        value={textValue}
                        onChange={(event) => setTextValue(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter") commitText();
                        }}
                        onBlur={() => {
                            // Boşken odaktan çıkması kutuyu kapatmaz (dokunma sırasında odak kayabilir)
                            if (textValue.trim()) commitText();
                        }}
                        placeholder="Yazın"
                        maxLength={80}
                        className="absolute min-w-32 -translate-x-1/2 -translate-y-1/2 rounded-md border border-white/60 bg-black/50 px-2 py-1 text-center text-base font-bold outline-none"
                        style={{ left: textAt.left, top: textAt.top, color }}
                    />
                )}
                {cropBox && (
                    <div
                        aria-hidden
                        className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
                        style={cropBox}
                    />
                )}
            </div>

            {/* Alt çubuk: kaleme göre renk/kalınlık, kırpmada uygula */}
            <footer className="flex flex-wrap items-center justify-center gap-3 px-3 pt-1 pb-4 text-white">
                {tool === "emoji" ? (
                    <>
                        <p className="w-full text-center text-xs text-white/70">Çıkartmayı seçin, fotoğrafta koymak istediğiniz yere dokunun.</p>
                        <div className="flex flex-wrap justify-center gap-1">
                            {STICKERS.map((item) => (
                                <button
                                    key={item}
                                    type="button"
                                    onClick={() => setSticker(item)}
                                    className={cn(
                                        "flex size-10 items-center justify-center rounded-lg text-2xl",
                                        sticker === item ? "bg-white/25" : "hover:bg-white/10",
                                    )}
                                >
                                    {item}
                                </button>
                            ))}
                        </div>
                    </>
                ) : tool === "filter" ? (
                    <>
                        <p className="w-full text-center text-xs text-white/70">Filtreyi seçin; beğenmezseniz Geri al ile kaldırın.</p>
                        <div className="flex flex-wrap justify-center gap-1.5">
                            {FILTERS.map((item, index) => (
                                <button
                                    key={item.label}
                                    type="button"
                                    onClick={() => applyFilter(index)}
                                    className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20"
                                >
                                    {item.label}
                                </button>
                            ))}
                        </div>
                    </>
                ) : tool !== "crop" ? (
                    <>
                        {tool === "text" && (
                            <p className="w-full text-center text-xs text-white/70">Yazı eklemek istediğiniz yere dokunun.</p>
                        )}
                        {tool === "blur" && (
                            <p className="w-full text-center text-xs text-white/70">Gizlemek istediğiniz yerin üzerinden geçin (isim, numara gibi).</p>
                        )}
                        <div className={cn("flex items-center gap-1.5", tool === "blur" && "hidden")}>
                            {COLORS.map((value) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => setColor(value)}
                                    aria-label={`Renk ${value}`}
                                    className={cn(
                                        "size-7 rounded-full border-2 transition-transform",
                                        color === value ? "scale-110 border-white" : "border-white/30",
                                    )}
                                    style={{ backgroundColor: value }}
                                />
                            ))}
                        </div>
                        <div className="flex items-center gap-1 rounded-full bg-white/10 p-1">
                            {SIZES.map((item) => (
                                <button
                                    key={item.label}
                                    type="button"
                                    onClick={() => setSize(item.value)}
                                    className={cn(
                                        "rounded-full px-3 py-1 text-xs font-medium",
                                        size === item.value ? "bg-white text-black" : "text-white/80 hover:text-white",
                                    )}
                                >
                                    {item.label}
                                </button>
                            ))}
                        </div>
                    </>
                ) : (
                    <>
                        <p className="text-sm text-white/80">
                            {crop && crop.w > 8 ? "Seçilen alan kalacak." : "Kırpmak istediğiniz alanı parmağınızla ya da fareyle seçin."}
                        </p>
                        <Button size="sm" onClick={applyCrop} disabled={!crop || crop.w < 8 || crop.h < 8}>
                            <Crop /> Kırp
                        </Button>
                    </>
                )}
            </footer>
        </div>
    );
}

function ToolButton({
    active,
    onClick,
    label,
    disabled,
    children,
}: {
    active?: boolean;
    onClick: () => void;
    label: string;
    disabled?: boolean;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
            aria-pressed={active}
            className={cn(
                "flex size-10 items-center justify-center rounded-full text-white transition-colors disabled:opacity-40 [&_svg]:size-5",
                active ? "bg-white text-black" : "hover:bg-white/10",
            )}
        >
            {children}
        </button>
    );
}
