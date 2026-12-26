"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, ChevronLeft, ChevronRight, ImagePlus, Paperclip, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { entryPhotoUrl, type EntryPhoto } from "@/lib/entry-photos";

/**
 * "Fotoğraf çek" telefonda doğrudan arka kamerayı açar; bilgisayarda kamera
 * açılamadığı için yalnız "Fotoğraf seç" görünür.
 */
export function PhotoPickerButtons({
    disabled,
    onPick,
}: {
    disabled?: boolean;
    onPick: (files: File[]) => void;
}) {
    const cameraRef = useRef<HTMLInputElement>(null);
    const galleryRef = useRef<HTMLInputElement>(null);

    function handleChange(input: HTMLInputElement) {
        const files = Array.from(input.files ?? []);
        // Aynı fotoğraf yeniden seçilebilsin
        input.value = "";
        if (files.length > 0) onPick(files);
    }

    return (
        <>
            <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                aria-label="Kamerayla fotoğraf çek"
                className="hidden"
                onChange={(event) => handleChange(event.currentTarget)}
            />
            <input
                ref={galleryRef}
                type="file"
                accept="image/*"
                multiple
                aria-label="Fotoğraf seç"
                className="hidden"
                onChange={(event) => handleChange(event.currentTarget)}
            />
            <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => cameraRef.current?.click()}
                className="hidden h-9 pointer-coarse:inline-flex"
            >
                <Camera aria-hidden />
                Fotoğraf çek
            </Button>
            <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => galleryRef.current?.click()}
                className="h-8 pointer-coarse:h-9"
            >
                <ImagePlus aria-hidden />
                Fotoğraf seç
            </Button>
        </>
    );
}

/** Küçük fotoğraf: basınca büyür, onRemove verilirse köşesinde çarpı çıkar */
export function PhotoThumb({
    src,
    label,
    disabled,
    onOpen,
    onRemove,
}: {
    src: string;
    label: string;
    disabled?: boolean;
    onOpen?: () => void;
    onRemove?: () => void;
}) {
    const image = (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} loading="lazy" className="size-full object-cover" />
    );
    const frame =
        "block size-16 overflow-hidden rounded-lg border border-border bg-secondary";

    return (
        <span className="relative inline-block">
            {onOpen ? (
                <button
                    type="button"
                    onClick={onOpen}
                    aria-label={`${label}, büyüt`}
                    className={`${frame} outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                >
                    {image}
                </button>
            ) : (
                <span className={frame}>{image}</span>
            )}
            {onRemove && (
                <button
                    type="button"
                    onClick={onRemove}
                    disabled={disabled}
                    aria-label={`${label}, kaldır`}
                    className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                    <X className="size-3.5" aria-hidden />
                </button>
            )}
        </span>
    );
}

/** Kaydın fotoğrafları; basınca tam ekran açılır */
export function EntryPhotoStrip({
    photos,
    disabled,
    onRemove,
}: {
    photos: EntryPhoto[];
    disabled?: boolean;
    onRemove?: (photo: EntryPhoto) => void;
}) {
    const [openIndex, setOpenIndex] = useState<number | null>(null);

    if (photos.length === 0) return null;

    return (
        <>
            <div className="flex flex-wrap gap-3 pt-1.5">
                {photos.map((photo, index) => (
                    <PhotoThumb
                        key={photo.id}
                        src={entryPhotoUrl(photo)}
                        label={`Araç fotoğrafı ${index + 1}`}
                        disabled={disabled}
                        onOpen={() => setOpenIndex(index)}
                        onRemove={onRemove ? () => onRemove(photo) : undefined}
                    />
                ))}
            </div>
            {openIndex !== null && photos[openIndex] && (
                <PhotoViewer
                    photos={photos}
                    index={openIndex}
                    onIndexChange={setOpenIndex}
                    onClose={() => setOpenIndex(null)}
                />
            )}
        </>
    );
}

/** Yer kaplamayan ek bağlantısı: "2 fotoğraf"; basınca tam ekran açılır */
export function EntryPhotoAttachment({ photos }: { photos: EntryPhoto[] }) {
    const [openIndex, setOpenIndex] = useState<number | null>(null);

    if (photos.length === 0) return null;

    return (
        <>
            <button
                type="button"
                onClick={() => setOpenIndex(0)}
                aria-label={`${photos.length} araç fotoğrafını aç`}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
                <Paperclip className="size-3.5" aria-hidden />
                {photos.length} fotoğraf
            </button>
            {openIndex !== null && photos[openIndex] && (
                <PhotoViewer
                    photos={photos}
                    index={openIndex}
                    onIndexChange={setOpenIndex}
                    onClose={() => setOpenIndex(null)}
                />
            )}
        </>
    );
}

function PhotoViewer({
    photos,
    index,
    onIndexChange,
    onClose,
}: {
    photos: EntryPhoto[];
    index: number;
    onIndexChange: (index: number) => void;
    onClose: () => void;
}) {
    const closeRef = useRef<HTMLButtonElement>(null);
    const count = photos.length;

    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        closeRef.current?.focus();
        return () => previous?.focus();
    }, []);

    useEffect(() => {
        function handleKey(event: KeyboardEvent) {
            if (event.key === "Escape") onClose();
            if (event.key === "ArrowLeft" && index > 0) onIndexChange(index - 1);
            if (event.key === "ArrowRight" && index < count - 1) {
                onIndexChange(index + 1);
            }
        }
        window.addEventListener("keydown", handleKey);
        return () => window.removeEventListener("keydown", handleKey);
    }, [index, count, onIndexChange, onClose]);

    const buttonClass =
        "flex size-11 items-center justify-center rounded-full bg-black/60 text-white outline-none hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-white disabled:opacity-30";

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Araç fotoğrafı ${index + 1} / ${count}`}
            onClick={onClose}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4"
        >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={entryPhotoUrl(photos[index])}
                alt={`Araç fotoğrafı ${index + 1}`}
                onClick={(event) => event.stopPropagation()}
                className="max-h-full max-w-full rounded-lg object-contain"
            />
            <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="Kapat"
                className={`${buttonClass} absolute top-[max(1rem,env(safe-area-inset-top))] right-4`}
            >
                <X className="size-5" aria-hidden />
            </button>
            {count > 1 && (
                <div
                    onClick={(event) => event.stopPropagation()}
                    className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 items-center gap-3 text-sm text-white"
                >
                    <button
                        type="button"
                        aria-label="Önceki fotoğraf"
                        disabled={index === 0}
                        onClick={() => onIndexChange(index - 1)}
                        className={buttonClass}
                    >
                        <ChevronLeft className="size-5" aria-hidden />
                    </button>
                    <span className="rounded-full bg-black/60 px-3 py-1 tabular-nums">
                        {index + 1} / {count}
                    </span>
                    <button
                        type="button"
                        aria-label="Sonraki fotoğraf"
                        disabled={index === count - 1}
                        onClick={() => onIndexChange(index + 1)}
                        className={buttonClass}
                    >
                        <ChevronRight className="size-5" aria-hidden />
                    </button>
                </div>
            )}
        </div>,
        document.body,
    );
}