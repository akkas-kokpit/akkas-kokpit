"use client";

import { pdksCountedSince, pdksFinishAt, pdksLunchSeconds } from "@/lib/pdks-lunch";

import { PdksMesaiTakvimi } from "./pdks-mesai-takvimi";
import { PdksYaklasanCalismaGunleri } from "./pdks-yaklasan-calisma-gunleri";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Coffee,
  List,
  Loader2,
  LogIn,
  LogOut,
  Monitor,
  Play,
  RefreshCw,
} from "lucide-react";

import {
  formatPdksDuration,
  formatPdksTime,
  getPdksToday,
  pdksClockIn,
  recordPdksPresence,
  pdksScanQr,
  pdksClockOut,
  pdksBreakStart,
  pdksBreakEnd,
  type PdksEventType,
  type PdksToday,
} from "@/lib/pdks";

type Action = "clock-in" | "clock-out" | "break-start" | "break-end" | "qr-scan";

const EVENT_LABELS: Record<PdksEventType, string> = {
  CLOCK_IN: "Giriş yaptınız",
  CLOCK_OUT: "Çıkış yaptınız",
  BREAK_START: "Molaya başladınız",
  BREAK_END: "Moladan döndünüz",
};

const EVENT_ICONS: Record<PdksEventType, typeof LogIn> = {
  CLOCK_IN: LogIn,
  CLOCK_OUT: LogOut,
  BREAK_START: Coffee,
  BREAK_END: Play,
};

function getError(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Beklenmeyen bir hata oluştu.";
}

function displayDate(value: string) {
  return new Date(`${value}T12:00:00Z`).toLocaleDateString("tr-TR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  });
}

/** 31200 sn → "8 sa 40 dk" (kalan süre dakikaya yukarı yuvarlanır) */
function hoursMinutes(seconds: number) {
  const total = Math.ceil(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h && m ? `${h} sa ${m} dk` : h ? `${h} sa` : `${m} dk`;
}

function duration(seconds: number) {
  return formatPdksDuration(Math.max(0, Math.floor(seconds)));
}

function SummaryCard({
  title,
  value,
  icon: Icon,
  tone,
}: {
  title: string;
  value: string;
  icon: typeof Clock3;
  tone: "blue" | "green" | "purple" | "slate";
}) {
  const tones = {
    blue: "bg-[#eaf5fc] dark:bg-muted text-[#1676b2] dark:text-sky-400",
    green: "bg-[#eaf8f0] dark:bg-muted text-[#159b57] dark:text-emerald-400",
    purple: "bg-[#f2edfc] dark:bg-muted text-[#8056ca] dark:text-violet-300",
    slate: "bg-[#f0f3f5] dark:bg-muted text-[#647687] dark:text-muted-foreground",
  };

  return (
    <article className="flex min-h-14 min-w-0 items-center gap-2 rounded-xl border border-[#dce8ed] dark:border-border bg-white dark:bg-card px-2.5 py-2 shadow-sm">
      <span
        className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded-full sm:flex ${tones[tone]}`}
      >
        <Icon className="h-4 w-4" strokeWidth={1.8} />
      </span>
      <div className="min-w-0">
        <p className="text-xs leading-4 text-[#40576b] dark:text-muted-foreground">{title}</p>
        <p className="text-base font-semibold leading-tight tabular-nums text-[#122a45] dark:text-foreground sm:text-lg">
          {value}
        </p>
      </div>
    </article>
  );
}

function ActionButton({
  label,
  icon: Icon,
  disabled,
  loading,
  variant,
  title,
  onClick,
}: {
  label: string;
  icon: typeof LogIn;
  disabled: boolean;
  loading: boolean;
  variant: "entry" | "exit" | "break" | "resume";
  title?: string;
  onClick: () => void;
}) {
  const variants = {
    entry: "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40",
    exit: "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40",
    break: "border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-[#1474b6] dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-sky-900/40",
    resume: "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40",
  };

  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:border-slate-200 dark:disabled:border-border disabled:bg-[#f2f4f6] dark:disabled:bg-accent disabled:text-[#9ba6b2] dark:disabled:text-muted-foreground ${variants[variant]}`}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
      ) : (
        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
      )}
      {label}
    </button>
  );
}

type PdksIdleDetector = EventTarget & {
  userState: "active" | "idle" | null;
  start(options: { threshold: number; signal: AbortSignal }): Promise<void>;
};

type PdksIdleDetectorConstructor = {
  new (): PdksIdleDetector;
  requestPermission(): Promise<PermissionState>;
};

const IDLE_THRESHOLD_MS = 5 * 60 * 1000;

function getIdleDetector() {
  return (window as Window & { IdleDetector?: PdksIdleDetectorConstructor }).IdleDetector;
}

// Hareketsizlik teyidi açık kaldığı süre boyunca uyarı sesi çalar (ses dosyası gerekmez).
// Tüm sesler baştan AudioContext zaman çizelgesine yazılır; arka plan sekmesinde
// zamanlayıcı kısıtlamasından etkilenmez. Dönen fonksiyon sesi anında durdurur.
function startPresenceAlarm(durationSec: number): () => void {
  const Ctx = window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx || durationSec <= 0) return () => {};
  let ctx: AudioContext;
  try {
    ctx = new Ctx();
  } catch {
    return () => {};
  }
  void ctx.resume().catch(() => {});
  const start = ctx.currentTime + 0.05;
  const end = start + durationSec;
  const notes = [880, 660, 880, 660];
  const PATTERN_GAP = 2.5; // her 2.5 saniyede bir "ding-dong ding-dong"
  for (let base = start; base < end; base += PATTERN_GAP) {
    notes.forEach((freq, i) => {
      const t = base + i * 0.28;
      if (t >= end) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }
  return () => void ctx.close().catch(() => {});
}

export function PdksScreen() {
  const [today, setToday] = useState<PdksToday | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [snapshotAt, setSnapshotAt] = useState(() => Date.now());

  const [idleEnabled, setIdleEnabled] = useState(false);
  const [presenceMessage, setPresenceMessage] = useState<string | null>(null);
  const [confirmingPresence, setConfirmingPresence] = useState(false);

  const presenceDialog = useRef<HTMLDialogElement>(null);
  const actionLock = useRef(false);
  const todayRequest = useRef(0);

  const loadToday = useCallback(async (showLoading = false) => {
    const request = ++todayRequest.current;

    if (showLoading) setLoading(true);

    try {
      const result = await getPdksToday();

      if (request !== todayRequest.current) return;

      const timestamp = Date.now();

      setToday(result);
      setSnapshotAt(timestamp);
      setNow(timestamp);
      setError(null);
    } catch (err) {
      if (request === todayRequest.current) {
        setError(getError(err));
      }
    } finally {
      if (request === todayRequest.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadToday(true);
  }, [loadToday]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const refresh = () => {
      if (!actionLock.current) {
        void loadToday();
      }
    };

    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [loadToday]);

  async function handleAction(nextAction: Action) {
    if (!today || actionLock.current || loading) return;

    if (
      nextAction === "clock-out" &&
      !window.confirm("Mesainizi bitirmek istiyor musunuz?")
    ) {
      return;
    }

    actionLock.current = true;
    todayRequest.current += 1;

    setAction(nextAction);
    setSuccess(null);
    setError(null);

    try {
      let message = "";

      switch (nextAction) {
        case "clock-in":
          await pdksClockIn();
          message = "Mesainiz başladı.";
          break;
        case "clock-out":
          await pdksClockOut();
          message = "Mesainiz tamamlandı.";
          break;
        case "break-start":
          await pdksBreakStart();
          message = "Molanız başladı.";
          break;
        case "break-end":
          await pdksBreakEnd();
          message = "Molanız tamamlandı.";
          break;
      }

      await loadToday();
      setSuccess(message);
    } catch (err) {
      setError(getError(err));
      await loadToday();
    } finally {
      actionLock.current = false;
      setAction(null);
    }
  }

  const qrVideo = useRef<HTMLVideoElement>(null);
  const qrDialog = useRef<HTMLDialogElement>(null);
  const qrScan = useRef<AbortController | null>(null);
  const [readingQr, setReadingQr] = useState(false);

  useEffect(() => () => qrScan.current?.abort(), []);

  async function handleQrScan() {
    const video = qrVideo.current;
    const dialog = qrDialog.current;
    if (!today || !video || !dialog || loading || actionLock.current) return;

    const scan = new AbortController();
    qrScan.current = scan;
    actionLock.current = true;
    todayRequest.current += 1;
    setAction("qr-scan");
    setReadingQr(true);
    setError(null);
    setSuccess(null);

    let stream: MediaStream | undefined;
    const stopCamera = () => {
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };
    scan.signal.addEventListener("abort", stopCamera, { once: true });

    try {
      dialog.showModal();
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Kamerayı kullanmak için Kokpit’i HTTPS üzerinden açın.");
      }

      const { default: decodeQr } = await import("jsqr");
      if (scan.signal.aborted) return;

      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });

      if (scan.signal.aborted) return;
      video.srcObject = stream;
      await video.play();
      const track = stream.getVideoTracks()[0];
      const focusModes = (track?.getCapabilities?.() as
        (MediaTrackCapabilities & { focusMode?: string[] }) | undefined)?.focusMode;
      if (focusModes?.includes("continuous")) {
        const focus: MediaTrackConstraintSet & { focusMode: string } = { focusMode: "continuous" };
        await track.applyConstraints({ advanced: [focus] }).catch(() => undefined);
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 750));
      if (scan.signal.aborted) return;

      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("QR okuyucu açılamadı.");

      const deadline = Date.now() + 30_000;
      let qrCode: string | undefined;
      let candidate: string | undefined;
      let candidateSince = 0;

      while (!qrCode && !scan.signal.aborted && Date.now() < deadline) {
        if (video.videoWidth && video.videoHeight) {
          const width = Math.min(960, video.videoWidth);
          const height = Math.max(1, Math.round(video.videoHeight * width / video.videoWidth));
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          context.drawImage(video, 0, 0, width, height);
          const frame = context.getImageData(0, 0, width, height);
          const decoded = decodeQr(frame.data, width, height)?.data;
          const now = performance.now();
          if (decoded !== candidate) {
            candidate = decoded;
            candidateSince = now;
          } else if (decoded && now - candidateSince >= 750) {
            qrCode = decoded;
          }
        }

        if (!qrCode) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 150));
        }
      }

      stopCamera();
      if (scan.signal.aborted) return;
      if (!qrCode) throw new Error("QR kod okunamadı. Tekrar deneyin.");
      dialog.close();
      setReadingQr(false);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 800));
      if (scan.signal.aborted) return;

      const coordinates = await new Promise<{
        latitude?: number;
        longitude?: number;
        accuracy?: number;
      }>((resolve) => {
        if (!navigator.geolocation) {
          resolve({});
          return;
        }

        const timeout = window.setTimeout(() => resolve({}), 8_000);
navigator.geolocation.getCurrentPosition(
  ({ coords }) => {
    window.clearTimeout(timeout);
    resolve({
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracy: coords.accuracy,
    });
  },
  () => {
    window.clearTimeout(timeout);
    resolve({});
  },
  { enableHighAccuracy: true, timeout: 8_000, maximumAge: 0 },
);
      });

      if (scan.signal.aborted) return;
      const result = await pdksScanQr({
        qrCode,
        expectedSessionId: today.activeSessionId,
        ...coordinates,
      });

      if (scan.signal.aborted) return;
      setSuccess(
        result.action === "CLOCK_IN" ? "Mesai girişi kaydedildi." : "Mesai çıkışı kaydedildi.",
      );
      await loadToday();
    } catch (err) {
      if (!scan.signal.aborted) {
        stopCamera();
        await loadToday();
        setError(
          err instanceof DOMException && err.name === "NotAllowedError"
            ? "Kamera izni verilmedi. Tarayıcı ayarlarından kamera iznini açın."
            : getError(err),
        );
      }
    } finally {
      scan.signal.removeEventListener("abort", stopCamera);
      stopCamera();
      dialog.close();
      qrScan.current = null;
      actionLock.current = false;
      setReadingQr(false);
      setAction(null);
    }
  }

  const working = today?.status === "WORKING";
  const onBreak = today?.status === "ON_BREAK";
  const outside = today?.status === "NOT_WORKING";
  const busy = action !== null;

  const remoteSessionId = today?.activeSessionIsRemote ? today.activeSessionId : null;
  const presence = today?.presence;
  const estimatedServerNow = today
    ? Date.parse(today.serverTime) + Math.max(0, now - snapshotAt)
    : 0;
  // Uzaktan mesaide planlı molalar uygulanmaz: sayaç ve teyit 12.20'de durmaz
  const isLunchBreak = working && !today?.activeSessionIsRemote && pdksLunchSeconds(estimatedServerNow, 1) > 0;
  const remoteWorking = remoteSessionId != null && working && !isLunchBreak;
  const pendingPresence = remoteWorking && presence?.status === "PENDING" &&
    Date.parse(presence.expiresAt) > estimatedServerNow ? presence : null;

  const presenceDialogOpen = pendingPresence != null;
  const presenceSecondsLeft = pendingPresence
    ? Math.ceil((Date.parse(pendingPresence.expiresAt) - estimatedServerNow) / 1000)
    : 0;

  useEffect(() => {
    const dialog = presenceDialog.current;
    if (presenceDialogOpen && dialog && !dialog.open) dialog.showModal();
  }, [presenceDialogOpen]);

  // Teyit düğmesi ekranda kaldığı sürece ses çal; teyit verilince veya süre dolunca sustur
  // (süre dolunca pendingPresence null olur ve cleanup sesi keser)
  const pendingPresenceKey = pendingPresence?.requestedAt ?? null;
  const pendingPresenceExpiresAt = pendingPresence?.expiresAt ?? null;
  useEffect(() => {
    if (!pendingPresenceKey || !pendingPresenceExpiresAt) return;
    const windowSec = (Date.parse(pendingPresenceExpiresAt) - Date.parse(pendingPresenceKey)) / 1000;
    return startPresenceAlarm(Number.isFinite(windowSec) ? windowSec : 60);
  }, [pendingPresenceKey, pendingPresenceExpiresAt]);

  useEffect(() => {
    if (remoteSessionId == null || !getIdleDetector()) return;

    let disposed = false;
    let permission: PermissionStatus | undefined;
    const syncPermission = () => {
      if (!disposed && permission) setIdleEnabled(permission.state === "granted");
    };

    void navigator.permissions.query({ name: "idle-detection" as PermissionName }).then(
      (status) => {
        if (disposed) return;
        permission = status;
        syncPermission();
        status.addEventListener("change", syncPermission);
      },
      () => {
        // The permission button is available when the browser requires a click.
      },
    );

    return () => {
      disposed = true;
      permission?.removeEventListener("change", syncPermission);
    };
  }, [remoteSessionId]);

  async function enablePresenceMonitoring() {
    const detector = getIdleDetector();
    if (!detector) {
      setPresenceMessage("Hareketsizlik teyidi için Kokpit’i Chrome’da açın.");
      return;
    }

    try {
      const permission = await detector.requestPermission();
      if (permission !== "granted") {
        setPresenceMessage("Hareketsizlik izni verilmedi. Chrome site ayarlarını kontrol edin.");
        return;
      }

      setIdleEnabled(true);
      setPresenceMessage(null);
    } catch {
      setPresenceMessage("Hareketsizlik izni alınamadı. Tekrar deneyin.");
    }
  }

  useEffect(() => {
    if (!remoteWorking || remoteSessionId == null || !idleEnabled) return;

    const Detector = getIdleDetector();
    if (!Detector) return;

    const controller = new AbortController();
    const detector = new Detector();
    let wasActive = false;

    const onChange = () => {
      if (detector.userState === "active") {
        wasActive = true;
        return;
      }
      if (detector.userState !== "idle" || !wasActive) return;

      wasActive = false;
      let retryDelay = 5000;
      const requestPresence = async () => {
        if (controller.signal.aborted || detector.userState !== "idle") return;
        try {
          const result = await recordPdksPresence(remoteSessionId);
          if (controller.signal.aborted) return;
          setPresenceMessage(null);
          await loadToday();
          if (result?.status === "PENDING" && (document.hidden || !document.hasFocus()) &&
              typeof Notification !== "undefined" && Notification.permission === "granted") {
            try {
              const notification = new Notification("Mesaiye devam ediyor musunuz?", {
                body: "Teyit vermek için Kokpit sekmesine dönün.",
                tag: `pdks-presence-${remoteSessionId}`,
              });
              notification.onclick = () => window.focus();
            } catch {
              // Sekme içindeki teyit düğmesi kullanılabilir.
            }
          }
        } catch (err) {
          if (controller.signal.aborted) return;
          setPresenceMessage(getError(err));
          if (retryDelay <= 20000) {
            const retry = window.setTimeout(() => void requestPresence(), retryDelay);
            controller.signal.addEventListener("abort", () => window.clearTimeout(retry), { once: true });
            retryDelay *= 2;
          }
        }
      };
      void requestPresence();
    };

    detector.addEventListener("change", onChange, { signal: controller.signal });
    void detector.start({ threshold: IDLE_THRESHOLD_MS, signal: controller.signal }).then(
      onChange,
      () => {
        if (!controller.signal.aborted) {
          setIdleEnabled(false);
          setPresenceMessage("Hareketsizlik algılama başlatılamadı. Chrome site izinlerini kontrol edin.");
        }
      },
    );

    return () => controller.abort();
  }, [idleEnabled, loadToday, remoteSessionId, remoteWorking]);

  async function confirmPresence() {
    if (!pendingPresence || remoteSessionId == null || confirmingPresence) return;

    setConfirmingPresence(true);
    try {
      await recordPdksPresence(remoteSessionId, pendingPresence.requestedAt);
      setPresenceMessage(null);
    } catch (err) {
      setPresenceMessage(getError(err));
    } finally {
      await loadToday();
      setConfirmingPresence(false);
    }
  }

  const elapsed = today
    ? Math.max(0, Math.floor((now - snapshotAt) / 1000))
    : 0;

  // Mesai başlama saatinden önceki süre sayılmaz
  const counted = today
    ? pdksCountedSince(Date.parse(today.serverTime), elapsed, today.countingStartsAt)
    : { from: 0, seconds: 0 };
  const gross = (today?.grossSeconds ?? 0) + (working || onBreak ? counted.seconds : 0);
  const lunch = today && working && !today.activeSessionIsRemote
    ? pdksLunchSeconds(counted.from, counted.seconds)
    : 0;
  const breaks = (today?.breakSeconds ?? 0) + (onBreak ? counted.seconds : lunch);
  const target = (today?.dailyTargetMinutes ?? 520) * 60;
  const net = (today?.netSeconds ?? 0) + (working ? counted.seconds - lunch : 0);
  const beforeShiftStart = Boolean(
    today?.shift?.startTime && today.countingStartsAt &&
    (working || onBreak) && estimatedServerNow < Date.parse(today.countingStartsAt),
  );
  const remaining = Math.max(0, target - net);
  // Günlük hedefi tamamlamak için en erken çıkış saati (geç gelen ne zaman çıkabilir)
  // Yalnız ofiste (QR ile) çalışırken; uzaktan mesaide gösterilmez
  const finishAt = today && (working || onBreak) && remaining > 0 && !today.activeSessionIsRemote
    ? pdksFinishAt(Math.max(estimatedServerNow, counted.from), remaining)
    : null;
  const lateMinutes = today?.lateMinutes ?? 0;

  const newestEvents = [...(today?.events ?? [])].reverse();
  const qrReadPending = action === "qr-scan" && !readingQr && !success && !error;
  const firstClockIn = today?.events.find((event) => event.type === "CLOCK_IN");
  const lastBreak = [...(today?.events ?? [])]
    .reverse()
    .find((event) => event.type === "BREAK_START");

  return (
    <main className="w-full min-w-0 space-y-2.5 pb-4 text-[#183047] dark:text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e9f5f7] dark:bg-muted text-[#126577] dark:text-primary">
            <Clock3 className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-[#123447] dark:text-foreground">
              Çalışma Süresi Yönetim Sistemi (ÇSYS)
            </h1>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-[#dce8ed] dark:border-border bg-white dark:bg-card px-2.5 py-1.5 shadow-sm">
            <CalendarDays className="h-4 w-4 shrink-0 text-[#216b7c] dark:text-primary" />
            <span className="text-xs font-medium">
              {today ? displayDate(today.date) : "Bugün"}
            </span>
          </div>
          <button
            type="button"
            title="Yenile"
            aria-label="Yenile"
            disabled={loading || busy}
            onClick={() => {
              void loadToday(true);
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#dce8ed] dark:border-border bg-white dark:bg-card text-[#216b7c] dark:text-primary shadow-sm disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {(qrReadPending || success) && createPortal(
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-4">
          <div className="pointer-events-auto flex aspect-square max-h-[calc(100dvh-2rem)] w-full max-w-[19rem] flex-col items-center gap-3 overflow-y-auto rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-card p-4 text-center text-slate-900 dark:text-foreground shadow-2xl sm:p-6">
            <div role="status" className={`${qrReadPending ? "my-auto" : "mt-auto"} flex w-full shrink-0 flex-col items-center gap-3 break-words`}>
              <span className="grid h-14 w-14 place-items-center rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                {qrReadPending
                  ? <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
                  : <CheckCircle2 className="h-8 w-8" aria-hidden="true" />}
              </span>
              <p className="text-lg font-semibold">{qrReadPending ? "Konum doğrulanıyor" : success}</p>
              {qrReadPending && <p className="text-sm text-slate-600 dark:text-muted-foreground">Konum onaylanınca mesai işlemi kaydedilecek.</p>}
            </div>
            {success && (
              <button
                type="button"
                onClick={() => setSuccess(null)}
                className="mb-auto min-h-11 min-w-28 shrink-0 rounded-lg bg-emerald-700 px-5 py-2.5 font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                Tamam
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}

      <PdksYaklasanCalismaGunleri />

      <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <SummaryCard title="Bugünkü Çalışma Süresi" value={duration(net)} icon={CalendarClock} tone="blue" />
        <SummaryCard title="Toplam Mola Süresi" value={duration(breaks)} icon={Coffee} tone="green" />
        <SummaryCard title="Kalan Çalışma Süresi" value={duration(remaining)} icon={Clock3} tone="purple" />
        <SummaryCard title="Günlük Hedef" value={duration(target)} icon={CalendarCheck} tone="slate" />
      </section>


      <section className="grid min-w-0 gap-2.5 md:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-[#dce8ed] dark:border-border bg-white dark:bg-card p-2.5 shadow-sm">
          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
              working
                ? "border-green-100 dark:border-green-800 bg-[#effcf3] dark:bg-muted"
                : onBreak
                  ? "border-amber-100 dark:border-amber-800 bg-[#fff9ed] dark:bg-muted"
                  : "border-slate-200 dark:border-border bg-[#f4f7f8] dark:bg-muted"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  working ? "bg-green-100 dark:bg-green-900/40" : onBreak ? "bg-amber-100 dark:bg-amber-900/40" : "bg-slate-200 dark:bg-muted"
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    working ? "bg-green-500" : onBreak ? "bg-amber-500" : "bg-slate-400"
                  }`}
                />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#183047] dark:text-foreground">
                  {loading && !today
                    ? "Yükleniyor..."
                    : working
                      ? "Şu an çalışıyorsunuz"
                      : onBreak
                        ? "Şu an moladasınız"
                        : "Şu an mesaide değilsiniz"}
                </p>
                <p className="text-xs text-[#567368] dark:text-muted-foreground">
                  {beforeShiftStart
                    ? `Mesainiz ${today?.shift?.startTime}'da başlıyor; bu saatten önceki süre çalışmaya sayılmaz.`
                    : working && firstClockIn
                    ? `Başlangıç: ${formatPdksTime(firstClockIn.occurredAt)}`
                    : onBreak && lastBreak
                      ? `Mola başlangıcı: ${formatPdksTime(lastBreak.occurredAt)}`
                      : "Mesainizi başlatmak için giriş yapın"}
                </p>
              </div>
            </div>
            <Monitor
              className="hidden h-6 w-6 shrink-0 text-[#8b9daf] dark:text-muted-foreground sm:block"
              strokeWidth={1.5}
            />
          </div>

          <div className="py-2.5 text-center">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#647987] dark:text-muted-foreground">
              Toplam geçen süre
            </p>
            <p className="text-3xl font-medium leading-tight tracking-tight tabular-nums text-[#142a45] dark:text-foreground">
              {duration(net)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-muted-foreground">
              {working
                ? "Sayaç çalışıyor"
                : onBreak
                  ? "Mola süresi hesaplanıyor"
                  : "Mesai tamamlandığında sayaç durur"}
            </p>
          </div>

          {finishAt !== null && (
            <div
              className={`mb-2 rounded-lg border px-2.5 py-2 text-center ${
                lateMinutes > 0
                  ? "border-amber-200 dark:border-amber-800 bg-[#fff9ed] dark:bg-amber-950/30"
                  : "border-[#dce8ed] dark:border-border bg-[#f4f9fa] dark:bg-muted"
              }`}
            >
              {lateMinutes > 0 && (
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                  Bugün mesaiye {lateMinutes} dk geç başladınız.
                </p>
              )}
              <p className="text-sm text-[#183047] dark:text-foreground">
                {hoursMinutes(target)} tamamlamak için en erken çıkış:{" "}
                <span className="text-lg font-semibold tabular-nums">{formatPdksTime(new Date(finishAt).toISOString()).slice(0, 5)}</span>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-muted-foreground">
                {onBreak
                  ? "Molayı şimdi bitirirseniz. Mola uzadıkça çıkış saati ileri kayar."
                  : `Kalan çalışma ${hoursMinutes(remaining)} + kalan molalar ${hoursMinutes(Math.max(0, (finishAt - Math.max(estimatedServerNow, counted.from)) / 1000 - remaining))} (öğle arası ve çay molaları, QR girişinde otomatik düşülür).`}
              </p>
            </div>
          )}
          {today && working && remaining === 0 && net > 0 && !today.activeSessionIsRemote && (
            <p className="mb-2 rounded-lg border border-green-100 dark:border-green-800 bg-[#effcf3] dark:bg-muted px-2.5 py-2 text-center text-sm text-green-800 dark:text-green-300">
              Günlük hedef ({hoursMinutes(target)}) tamamlandı.
            </p>
          )}

          {remoteSessionId != null && (
            <div className="mb-2 space-y-2 rounded-md border p-2 text-sm">
              <p>Uzaktan Mesai</p>
              <p className="text-slate-600 dark:text-muted-foreground">Hareketsizlik teyidi için Kokpit sekmesini açık tutun.</p>
              {!idleEnabled && (
                <button type="button" className="rounded-md border px-2 py-1" onClick={() => void enablePresenceMonitoring()}>
                  Hareketsizlik Algılamayı Aç
                </button>
              )}
              {pendingPresence && (
                <dialog
                  ref={presenceDialog}
                  aria-labelledby="pdks-presence-title"
                  aria-describedby="pdks-presence-description"
                  onCancel={(event) => event.preventDefault()}
                  className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-card p-6 text-slate-900 dark:text-foreground shadow-2xl backdrop:bg-transparent"
                >
                  <div className="space-y-4">
                    <h2 id="pdks-presence-title" className="text-xl font-semibold">
                      Mesaiye devam ediyor musunuz?
                    </h2>
                    <p id="pdks-presence-description" className="text-sm text-slate-600 dark:text-muted-foreground">
                      Uzaktan mesainizi teyit etmek için aşağıdaki düğmeye basın.
                    </p>
                    <p className="rounded-md bg-amber-50 dark:bg-amber-950/40 px-3 py-2 font-semibold text-amber-900 dark:text-amber-300">
                      Kalan süre: {presenceSecondsLeft} saniye
                    </p>
                    <button
                      type="button"
                      className="w-full rounded-md bg-[#142a45] px-4 py-3 font-semibold text-white dark:bg-primary dark:text-primary-foreground disabled:opacity-50"
                      disabled={confirmingPresence}
                      onClick={() => void confirmPresence()}
                    >
                      {confirmingPresence ? "Kaydediliyor…" : "Devam ediyorum"}
                    </button>
                    {presenceMessage && <p role="status">{presenceMessage}</p>}
                  </div>
                </dialog>
              )}
              {idleEnabled && typeof Notification !== "undefined" && Notification.permission === "default" && (
                <button
                  type="button"
                  className="rounded-md border px-2 py-1"
                  onClick={() => {
                    void Notification.requestPermission().then((permission) => {
                      setPresenceMessage(permission === "granted"
                        ? "Masaüstü bildirimleri açıldı."
                        : "Teyit uyarısı Kokpit sekmesinde gösterilecek.");
                    }, () => setPresenceMessage("Masaüstü bildirim izni alınamadı."));
                  }}
                >
                  Masaüstü Bildirimlerini Aç
                </button>
              )}
              {presenceMessage && <p role="status">{presenceMessage}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <div className="col-span-2">
              <button
                type="button"
                className="w-full rounded-md bg-[#142a45] px-3 py-2 text-sm text-white dark:bg-primary dark:text-primary-foreground disabled:opacity-50"
                disabled={!today || loading || busy || onBreak}
                onClick={() => void handleQrScan()}
              >
                {readingQr ? "QR okutuluyor…" : remoteSessionId != null ? "Çıkış QR Kodunu Okut" : "QR Okut"}
              </button>
              <dialog
                ref={qrDialog}
                aria-labelledby="pdks-qr-title"
                onCancel={(event) => {
                  event.preventDefault();
                  qrScan.current?.abort();
                  event.currentTarget.close();
                }}
                className="fixed inset-0 m-auto h-[100dvh] max-h-none w-full max-w-none bg-[#081522] p-0 text-white backdrop:bg-slate-950/70 sm:h-[min(90dvh,48rem)] sm:max-w-3xl sm:rounded-2xl"
              >
                <div className="flex h-full min-h-0 flex-col">
                  <header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
                    <h2 id="pdks-qr-title" className="text-lg font-semibold">QR Kod Okut</h2>
                    <button
                      type="button"
                      className="min-h-11 shrink-0 rounded-lg border border-white/40 px-3 text-sm font-semibold"
                      onClick={() => {
                        qrScan.current?.abort();
                        qrDialog.current?.close();
                      }}
                    >
                      İptal Et
                    </button>
                  </header>
                  <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
                    <video
                      ref={qrVideo}
                      autoPlay
                      muted
                      playsInline
                      className="absolute inset-0 h-full w-full object-contain"
                    />
                    <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
                      <div className="aspect-square w-[min(76vw,40dvh,21rem)] rounded-2xl border-2 border-emerald-300 dark:border-emerald-700 shadow-lg" />
                    </div>
                  </div>
                  <p className="shrink-0 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-sm">
                    QR kodu çerçevenin içinde sabit tutun.
                  </p>
                </div>
              </dialog>
            </div>
            <ActionButton
              label="Uzaktan Mesaiye Başla"
              icon={LogIn}
              variant="entry"
              disabled={!outside || loading || busy}
              loading={action === "clock-in"}
              onClick={() => {
                void enablePresenceMonitoring();
                void handleAction("clock-in");
              }}
            />
            <ActionButton
              label={remoteSessionId != null ? "Mesaiyi Bitir" : "Çıkış Yap"}
              icon={LogOut}
              variant="exit"
              disabled={!working || loading || busy}
              loading={action === "clock-out"}
              onClick={() => void handleAction("clock-out")}
            />
            <ActionButton
              label="Molaya Başla"
              icon={Coffee}
              variant="break"
              disabled={!working || loading || busy}
              loading={action === "break-start"}
              onClick={() => void handleAction("break-start")}
            />
            <ActionButton
              label="Moladan Dön"
              icon={Play}
              variant="resume"
              disabled={!onBreak || loading || busy}
              loading={action === "break-end"}
              onClick={() => void handleAction("break-end")}
            />
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-[#dce8ed] dark:border-border bg-white dark:bg-card p-2.5 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e9f5f7] dark:bg-muted text-[#216b7c] dark:text-primary">
              <List className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-semibold">Bugünkü Hareketlerim</h2>
          </div>

          {(working || onBreak) && (
            <div className="mt-2 flex min-w-0 items-center gap-2 rounded-lg bg-[#eef6fa] dark:bg-muted px-2 py-1.5 text-xs font-medium text-[#344b62] dark:text-foreground">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-blue-100 dark:bg-blue-900/40">
                <span className="h-2 w-2 rounded-full bg-blue-500" />
              </span>
              <span className="min-w-0 break-words">
                {working ? "Çalışmaya devam ediyorsunuz" : "Molanız devam ediyor"}
              </span>
            </div>
          )}

          <div key={newestEvents[0]?.id} className="mt-2 max-h-40 overflow-y-auto pr-1">
            {newestEvents.length > 0 ? (
              <>
                {newestEvents.map((event, index) => {
                  const Icon = EVENT_ICONS[event.type];
                  const circleStyle =
                    event.type === "BREAK_START"
                      ? "bg-orange-100 dark:bg-orange-900/40 text-orange-500"
                      : event.type === "CLOCK_OUT"
                        ? "bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground"
                        : "bg-green-100 dark:bg-green-900/40 text-green-600 dark:text-green-400";

                  return (
                    <div key={event.id} className="relative flex min-h-8 items-start gap-2">
                      {index < newestEvents.length - 1 && (
                        <div className="absolute inset-y-0 left-[11px] w-0.5 bg-[#dce9ec] dark:bg-muted" />
                      )}
                      <span
                        className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${circleStyle}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="flex min-w-0 flex-1 items-center justify-between gap-2 border-b border-[#edf1f3] dark:border-border py-1 text-xs">
                        <span className="font-medium">{EVENT_LABELS[event.type]}</span>
                        <span className="shrink-0 tabular-nums">
                          {formatPdksTime(event.occurredAt)}
                        </span>
                      </div>
                    </div>
                  );
                })}

              </>
            ) : !(working || onBreak) && (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-muted-foreground">
                Bugün henüz hareket kaydı bulunmuyor.
              </p>
            )}
          </div>
        </div>
      </section>

      <PdksMesaiTakvimi />
    </main>
  );
}
