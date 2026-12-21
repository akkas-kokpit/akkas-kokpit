"use client";

import { useEffect, useRef } from "react";

import { fetchInboxStamp, type InboxStamp } from "@/lib/receivables";

/**
 * WhatsApp canlı güncelleme: sayfa açık ve görünürken 5 sn'de bir sunucuya "değişen var mı?"
 * diye sorulur (çok küçük bir istek). Damganın hangi parçası değiştiyse o yenilenir:
 * - reply: yeni gelen mesaj (ses çalar, listeler ve açık sohbet yenilenir)
 * - work:  bekleyen / görüldü / işlendi değişti (listeler yenilenir)
 * - chat:  giden mesaj ya da iletildi / okundu tiki (açık sohbet yenilenir)
 * Aynı sayfada birden çok dinleyici olsa da tek istek gider.
 */

export type LiveChange = { newReply: boolean; work: boolean; chat: boolean };
type Listener = (change: LiveChange) => void;

const POLL_MS = 5_000;
const listeners = new Set<Listener>();
let last: InboxStamp | null = null;
let timer: number | null = null;
let busy = false;

async function tick() {
  if (busy || document.visibilityState !== "visible") return;
  busy = true;
  try {
    const next = await fetchInboxStamp();
    const prev = last;
    last = next;
    if (!prev) return; // ilk okuma: yalnız başlangıç
    const change = {
      newReply: next.reply > prev.reply,
      work: next.work !== prev.work || next.reply !== prev.reply,
      chat: next.chat !== prev.chat || next.reply !== prev.reply,
    };
    if (change.newReply || change.work || change.chat) listeners.forEach((fn) => fn(change));
  } catch {
    /* ağ hatası: bir sonraki turda yine denenir */
  } finally {
    busy = false;
  }
}

const onVisible = () => {
  if (document.visibilityState === "visible") void tick();
};

function subscribe(fn: Listener) {
  listeners.add(fn);
  if (timer === null) {
    void tick();
    timer = window.setInterval(() => void tick(), POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size && timer !== null) {
      window.clearInterval(timer);
      timer = null;
      last = null;
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}

/** WhatsApp'ta bir şey değişince çağrılır (yalnız "WhatsApp mesajı gönder" yetkisi olanlarda açın) */
export function useReceivablesLive(enabled: boolean, onChange: Listener) {
  const ref = useRef(onChange);
  useEffect(() => {
    ref.current = onChange;
  });
  useEffect(() => {
    if (!enabled) return;
    return subscribe((c) => ref.current(c));
  }, [enabled]);
}

/* ---------- Yeni mesaj sesi ---------- */

const SOUND_KEY = "cari-borclar:whatsapp-ses";

export function soundEnabled() {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    window.localStorage.setItem(SOUND_KEY, on ? "1" : "0");
  } catch {
    /* depolama kapalı */
  }
}

let audio: AudioContext | null = null;

/** Kısa iki tonlu bildirim sesi (dosya gerekmez). Tarayıcı, sayfaya bir kez tıklanmadan ses çaldırmaz. */
export function playMessageSound() {
  if (!soundEnabled()) return;
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = now + i * 0.12;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.2);
    });
  } catch {
    /* ses desteklenmiyor */
  }
}
