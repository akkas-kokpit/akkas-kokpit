"use client";

/**
 * WhatsApp cevabındaki görsel / belge / ses.
 * Dosya Kokpit sunucusu üzerinden Kapso'dan gelir (anahtar tarayıcıya gitmez).
 * Görsel sohbet açılınca yüklenir; belge, ses ve video tıklanınca alınır.
 * WhatsApp gelen dosyaları 7 gün saklar; sonrası "alınamıyor" yazar.
 */

import { useEffect, useState } from "react";
import { Download, ExternalLink, FileText, ImageOff, Mic, Video, X } from "lucide-react";

import { fetchReplyMediaUrl, fetchSentMediaUrl, KAPSO_INBOX_URL, REPLY_MEDIA_LABELS, type ReplyMedia } from "@/lib/receivables";

type Loaded = { url: string; mime: string };

/** Gelen cevabın dosyası (replyId) ya da Kokpit'ten gönderilen dosya (messageId, negatif değil) */
function useMedia(replyId: number, auto: boolean, sent = false) {
  const [state, setState] = useState<{ loading: boolean; file: Loaded | null; error: string | null }>({
    loading: auto,
    file: null,
    error: null,
  });
  const [requested, setRequested] = useState(auto);

  useEffect(() => {
    if (!requested) return;
    let alive = true;
    let url: string | null = null;
    (sent ? fetchSentMediaUrl(replyId) : fetchReplyMediaUrl(replyId))
      .then((file) => {
        url = file.url;
        if (alive) setState({ loading: false, file, error: null });
        else URL.revokeObjectURL(file.url);
      })
      .catch((e: unknown) => {
        if (alive) setState({ loading: false, file: null, error: e instanceof Error ? e.message : "Dosya alınamadı." });
      });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [replyId, requested, sent]);

  return {
    ...state,
    load: () => {
      if (requested) return;
      setState({ loading: true, file: null, error: null });
      setRequested(true);
    },
  };
}

export function ReplyMediaView({
  replyId,
  media,
  sent = false,
}: {
  /** Cevap numarası; sent ise gönderilen mesajın numarası */
  replyId: number;
  media: ReplyMedia;
  /** Kokpit'ten gönderilen dosya (kopyası Kokpit'te) */
  sent?: boolean;
}) {
  const isImage = media.type === "image" || media.type === "sticker";
  const m = useMedia(replyId, isImage, sent);
  const [zoom, setZoom] = useState(false);
  const label = REPLY_MEDIA_LABELS[media.type];

  if (m.error) {
    return (
      <span className="flex flex-col gap-0.5 rounded-md border border-dashed border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600">
        <span className="flex items-center gap-1 font-medium">
          <ImageOff className="size-3.5 shrink-0" aria-hidden />
          {label} gönderdi
        </span>
        <span>{m.error}</span>
        <a href={KAPSO_INBOX_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-700 hover:underline">
          Kapso&apos;da aç <ExternalLink className="size-3" aria-hidden />
        </a>
      </span>
    );
  }

  if (isImage) {
    if (!m.file) {
      return (
        <span className="flex h-32 w-48 animate-pulse items-center justify-center rounded-md bg-slate-100 text-[11px] text-slate-500">
          {label} yükleniyor…
        </span>
      );
    }
    return (
      <>
        <button
          type="button"
          onClick={() => setZoom(true)}
          className="block overflow-hidden rounded-md"
          title="Büyüt"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- blob: adresi, next/image gerekmez */}
          <img
            src={m.file.url}
            alt={`WhatsApp ${label.toLocaleLowerCase("tr-TR")}`}
            className={media.type === "sticker" ? "max-h-32 w-auto" : "max-h-48 w-auto max-w-full object-contain"}
          />
        </button>
        {zoom && <Lightbox url={m.file.url} name={media.name} onClose={() => setZoom(false)} />}
      </>
    );
  }

  const Icon = media.type === "audio" ? Mic : media.type === "video" ? Video : FileText;
  const name = media.name ?? label;

  if (m.file && (media.type === "audio" || media.type === "video")) {
    return media.type === "audio" ? (
      <audio controls autoPlay src={m.file.url} className="h-9 w-60 max-w-full" />
    ) : (
      <video controls autoPlay src={m.file.url} className="max-h-64 max-w-full rounded-md" />
    );
  }

  return (
    <span className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5">
      <Icon className="size-5 shrink-0 text-slate-500" aria-hidden />
      <span className="min-w-0 flex-1 truncate font-medium" title={name}>
        {name}
      </span>
      {m.file ? (
        <a
          href={m.file.url}
          download={media.name ?? undefined}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium hover:bg-slate-100"
        >
          <Download className="size-3" aria-hidden />
          İndir
        </a>
      ) : (
        <button
          type="button"
          disabled={m.loading}
          onClick={m.load}
          className="shrink-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium hover:bg-slate-100 disabled:opacity-60"
        >
          {m.loading ? "Alınıyor…" : media.type === "document" ? "Aç" : "Oynat"}
        </button>
      )}
    </span>
  );
}

function Lightbox({ url, name, onClose }: { url: string; name: string | null; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Görsel"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-black/80 p-6"
      onClick={onClose}
    >
      <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
        <a
          href={url}
          download={name ?? "whatsapp-gorsel.jpg"}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100"
        >
          <Download className="size-3.5" aria-hidden />
          İndir
        </a>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100"
        >
          <X className="size-3.5" aria-hidden />
          Kapat
        </button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- blob: adresi */}
      <img src={url} alt="WhatsApp görseli" className="max-h-[85vh] max-w-full rounded-md object-contain" onClick={(e) => e.stopPropagation()} />
    </div>
  );
}
