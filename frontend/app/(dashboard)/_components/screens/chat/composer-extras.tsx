"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, FileText, Image as ImageIcon, Pause, Play } from "lucide-react";

import { formatDuration } from "@/lib/chat";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Açılır kutu: dışarı tıklayınca ya da Esc ile kapanır                 */
/* ------------------------------------------------------------------ */

function usePopoverClose(open: boolean, onClose: () => void, ref: React.RefObject<HTMLElement | null>) {
    useEffect(() => {
        if (!open) return;
        function onPointer(event: PointerEvent) {
            if (ref.current && !ref.current.contains(event.target as Node)) onClose();
        }
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") {
                event.stopPropagation();
                onClose();
            }
        }
        document.addEventListener("pointerdown", onPointer);
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("pointerdown", onPointer);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [open, onClose, ref]);
}

/* ------------------------------------------------------------------ */
/* Ek menüsü                                                            */
/* ------------------------------------------------------------------ */

export type AttachKind = "media" | "document" | "camera";

/** Ataşa basınca açılan menü: Fotoğraf ve video, Belge, Kamera (dokunmatik cihazlarda) */
export function AttachMenu({
    open,
    onClose,
    onPick,
    anchorRef,
}: {
    open: boolean;
    onClose: () => void;
    onPick: (kind: AttachKind) => void;
    anchorRef: React.RefObject<HTMLElement | null>;
}) {
    const [touch] = useState(
        () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
    );
    usePopoverClose(open, onClose, anchorRef);
    if (!open) return null;

    const items: { kind: AttachKind; label: string; icon: typeof ImageIcon; tone: string }[] = [
        { kind: "media", label: "Fotoğraf ve video", icon: ImageIcon, tone: "bg-sky-500" },
        { kind: "document", label: "Belge", icon: FileText, tone: "bg-violet-500" },
        ...(touch ? [{ kind: "camera" as const, label: "Kamera", icon: Camera, tone: "bg-rose-500" }] : []),
    ];

    return (
        <div
            role="menu"
            className="absolute bottom-full left-0 z-20 mb-2 w-56 overflow-hidden rounded-xl border border-border bg-popover p-1.5 shadow-lg"
        >
            {items.map((item) => (
                <button
                    key={item.kind}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                        onClose();
                        onPick(item.kind);
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted"
                >
                    <span className={cn("flex size-8 items-center justify-center rounded-full text-white", item.tone)}>
                        <item.icon className="size-4" />
                    </span>
                    {item.label}
                </button>
            ))}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Emoji seçici                                                         */
/* ------------------------------------------------------------------ */

export const EMOJI_GROUPS: { title: string; emojis: string[] }[] = [
    {
        title: "Sık kullanılanlar",
        emojis: ["👍", "🙏", "😊", "😂", "❤️", "👏", "✅", "🎉", "🔥", "👌", "🤝", "💯", "🙂", "😉", "😅", "👀"],
    },
    {
        title: "Yüzler",
        emojis: [
            "😀", "😃", "😄", "😁", "😆", "🥹", "🤣", "😇", "🙃", "😍", "🥰", "😘", "😋", "😛", "😜", "🤪",
            "🤗", "🤭", "🤔", "🤨", "😐", "😑", "😶", "🙄", "😏", "😬", "😌", "😔", "😪", "😴", "😷", "🤒",
            "🥳", "😎", "🤓", "🧐", "😕", "😟", "🙁", "😮", "😯", "😲", "😳", "🥺", "😢", "😭", "😤", "😡",
        ],
    },
    {
        title: "Eller",
        emojis: ["👋", "🤚", "✋", "🖐️", "👌", "🤌", "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "👇", "☝️", "👎", "✊", "👊", "🙌", "👐", "🤲", "💪", "✍️"],
    },
    {
        title: "Kalpler ve semboller",
        emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🤍", "🖤", "💔", "❣️", "💕", "💖", "⭐", "🌟", "✨", "⚡", "❗", "❓", "⚠️", "❌", "✔️", "➕", "🔴", "🟢"],
    },
    {
        title: "İş ve nesneler",
        emojis: ["📌", "📎", "📄", "📁", "📊", "📈", "📉", "🗓️", "⏰", "⏳", "📞", "📧", "💻", "🖨️", "📝", "🔒", "🔑", "💡", "🚗", "🏢", "☕", "🍰", "🎂", "🎁"],
    },
];

export function EmojiPicker({
    open,
    onClose,
    onPick,
    anchorRef,
}: {
    open: boolean;
    onClose: () => void;
    onPick: (emoji: string) => void;
    anchorRef: React.RefObject<HTMLElement | null>;
}) {
    usePopoverClose(open, onClose, anchorRef);
    if (!open) return null;
    return (
        <div
            role="dialog"
            aria-label="Emoji seç"
            className="absolute bottom-full left-0 z-20 mb-2 max-h-72 w-[min(320px,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-border bg-popover p-2 shadow-lg"
        >
            {EMOJI_GROUPS.map((group) => (
                <div key={group.title} className="mb-1.5 last:mb-0">
                    <p className="px-1 pb-1 text-[11px] font-semibold text-muted-foreground">{group.title}</p>
                    <div className="grid grid-cols-8 gap-0.5">
                        {group.emojis.map((emoji, index) => (
                            <button
                                key={`${emoji}-${index}`}
                                type="button"
                                onClick={() => onPick(emoji)}
                                className="flex size-8 items-center justify-center rounded-md text-xl hover:bg-muted"
                                aria-label={emoji}
                            >
                                {emoji}
                            </button>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Sesli mesaj kaydı                                                    */
/* ------------------------------------------------------------------ */

/** Bir sesli mesaj en fazla bu kadar sürer; dolunca kayıt kendiliğinden durur */
export const VOICE_MAX_SECONDS = 5 * 60;

function pickRecorderType(): { mimeType: string; extension: string } {
    const candidates = [
        { mimeType: "audio/webm;codecs=opus", extension: "webm" },
        { mimeType: "audio/webm", extension: "webm" },
        { mimeType: "audio/mp4", extension: "mp4" },
        { mimeType: "audio/ogg;codecs=opus", extension: "ogg" },
    ];
    for (const candidate of candidates) {
        if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(candidate.mimeType)) return candidate;
    }
    return { mimeType: "", extension: "webm" };
}

export type VoiceResult = { file: File; durationSec: number };

/**
 * Mikrofonla kayıt. start() izin ister ve kaydı başlatır; stop() kaydı
 * bitirip dosyayı döner; cancel() kaydı atar.
 */
export function useVoiceRecorder() {
    const [recording, setRecording] = useState(false);
    const [seconds, setSeconds] = useState(0);
    const recorderRef = useRef<MediaRecorder | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const chunksRef = useRef<Blob[]>([]);
    const startedAtRef = useRef(0);
    const timerRef = useRef<number | null>(null);
    const resolveRef = useRef<((result: VoiceResult | null) => void) | null>(null);
    const typeRef = useRef(pickRecorderType());

    const cleanup = useCallback(() => {
        if (timerRef.current) window.clearInterval(timerRef.current);
        timerRef.current = null;
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecording(false);
        setSeconds(0);
    }, []);

    useEffect(() => cleanup, [cleanup]);

    const stop = useCallback((): Promise<VoiceResult | null> => {
        const recorder = recorderRef.current;
        if (!recorder || recorder.state === "inactive") return Promise.resolve(null);
        return new Promise((resolve) => {
            resolveRef.current = resolve;
            recorder.stop();
        });
    }, []);

    const start = useCallback(async (): Promise<string | null> => {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
            return "Bu tarayıcı ses kaydını desteklemiyor.";
        }
        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch {
            return "Mikrofona erişilemedi. Tarayıcının adres çubuğundan mikrofon iznini verin.";
        }

        const { mimeType, extension } = typeRef.current;
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        chunksRef.current = [];
        recorder.ondataavailable = (event) => {
            if (event.data.size > 0) chunksRef.current.push(event.data);
        };
        recorder.onstop = () => {
            const durationSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
            const type = recorder.mimeType || mimeType || "audio/webm";
            const blob = new Blob(chunksRef.current, { type });
            const file = new File([blob], `sesli-mesaj.${extension}`, { type: type.split(";")[0] });
            const resolve = resolveRef.current;
            resolveRef.current = null;
            cleanup();
            resolve?.(blob.size > 0 ? { file, durationSec } : null);
        };

        streamRef.current = stream;
        recorderRef.current = recorder;
        startedAtRef.current = Date.now();
        recorder.start(250);
        setRecording(true);
        setSeconds(0);
        timerRef.current = window.setInterval(() => {
            const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
            setSeconds(elapsed);
            if (elapsed >= VOICE_MAX_SECONDS && recorderRef.current?.state === "recording") {
                recorderRef.current.stop();
            }
        }, 250);
        return null;
    }, [cleanup]);

    const cancel = useCallback(() => {
        const recorder = recorderRef.current;
        resolveRef.current = null;
        if (recorder && recorder.state !== "inactive") {
            recorder.onstop = () => cleanup();
            recorder.stop();
        } else {
            cleanup();
        }
    }, [cleanup]);

    return { recording, seconds, start, stop, cancel };
}

/* ------------------------------------------------------------------ */
/* Sesli mesaj oynatıcı                                                 */
/* ------------------------------------------------------------------ */

export function VoicePlayer({ src, durationSec, mine }: { src: string; durationSec: number | null; mine: boolean }) {
    const audioRef = useRef<HTMLAudioElement>(null);
    const [playing, setPlaying] = useState(false);
    const [current, setCurrent] = useState(0);
    const [duration, setDuration] = useState(durationSec ?? 0);

    function toggle() {
        const audio = audioRef.current;
        if (!audio) return;
        if (audio.paused) {
            // Aynı anda tek ses çalsın
            document.querySelectorAll("audio").forEach((other) => {
                if (other !== audio) other.pause();
            });
            void audio.play();
        } else {
            audio.pause();
        }
    }

    return (
        <div className="flex w-56 max-w-full items-center gap-2.5 py-0.5">
            <button
                type="button"
                onClick={toggle}
                aria-label={playing ? "Duraklat" : "Oynat"}
                className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-full",
                    mine ? "bg-white/20 hover:bg-white/30" : "bg-primary/10 text-primary hover:bg-primary/15",
                )}
            >
                {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
            </button>
            <div className="min-w-0 flex-1">
                <input
                    type="range"
                    min={0}
                    max={duration || 1}
                    step={0.1}
                    value={current}
                    onChange={(event) => {
                        const audio = audioRef.current;
                        if (!audio) return;
                        audio.currentTime = Number(event.target.value);
                        setCurrent(audio.currentTime);
                    }}
                    aria-label="Sesli mesaj konumu"
                    className={cn("h-1 w-full cursor-pointer", mine ? "accent-white" : "accent-primary")}
                />
                <p className={cn("mt-1 text-[11px]", mine ? "text-primary-foreground/80" : "text-muted-foreground")}>
                    {formatDuration(playing || current > 0 ? current : duration)}
                </p>
            </div>
            <audio
                ref={audioRef}
                src={src}
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => {
                    setPlaying(false);
                    setCurrent(0);
                }}
                onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
                onLoadedMetadata={(event) => {
                    const value = event.currentTarget.duration;
                    if (Number.isFinite(value) && value > 0) setDuration(value);
                }}
                className="hidden"
            />
        </div>
    );
}
