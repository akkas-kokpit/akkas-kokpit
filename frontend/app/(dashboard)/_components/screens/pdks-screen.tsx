"use client";

import { pdksLunchSeconds } from "@/lib/pdks-lunch";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Check,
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
  Timer,
} from "lucide-react";

import {
  formatPdksDuration,
  formatPdksTime,
  getPdksHistory,
  getPdksToday,
  pdksClockIn,
  recordPdksPresence,
  pdksScanQr,
  pdksClockOut,
  pdksBreakStart,
  pdksBreakEnd,
  type PdksEventType,
  type PdksHistory,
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

function historyDate(value: string) {
  return new Date(value).toLocaleDateString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  });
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
    blue: "bg-[#eaf5fc] text-[#1676b2]",
    green: "bg-[#eaf8f0] text-[#159b57]",
    purple: "bg-[#f2edfc] text-[#8056ca]",
    slate: "bg-[#f0f3f5] text-[#647687]",
  };

  return (
    <article className="flex min-h-14 min-w-0 items-center gap-2 rounded-xl border border-[#dce8ed] bg-white px-2.5 py-2 shadow-sm">
      <span
        className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded-full sm:flex ${tones[tone]}`}
      >
        <Icon className="h-4 w-4" strokeWidth={1.8} />
      </span>
      <div className="min-w-0">
        <p className="text-xs leading-4 text-[#40576b]">{title}</p>
        <p className="text-base font-semibold leading-tight tabular-nums text-[#122a45] sm:text-lg">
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
  onClick,
}: {
  label: string;
  icon: typeof LogIn;
  disabled: boolean;
  loading: boolean;
  variant: "entry" | "exit" | "break" | "resume";
  onClick: () => void;
}) {
  const variants = {
    entry: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
    exit: "border-red-200 bg-red-50 text-red-600 hover:bg-red-100",
    break: "border-sky-200 bg-sky-50 text-[#1474b6] hover:bg-sky-100",
    resume: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-[#f2f4f6] disabled:text-[#9ba6b2] ${variants[variant]}`}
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

export function PdksScreen() {
  const [today, setToday] = useState<PdksToday | null>(null);
  const [history, setHistory] = useState<PdksHistory | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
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
  const historyRequest = useRef(0);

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

  const loadHistory = useCallback(async (currentPage: number) => {
    const request = ++historyRequest.current;

    setHistoryLoading(true);

    try {
      const result = await getPdksHistory(currentPage, 10);

      if (request !== historyRequest.current) return;

      setHistory(result);
    } catch (err) {
      if (request === historyRequest.current) {
        setError(getError(err));
      }
    } finally {
      if (request === historyRequest.current) {
        setHistoryLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadToday(true);
  }, [loadToday]);

  useEffect(() => {
    void loadHistory(page);
  }, [page, loadHistory]);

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
      setPage(1);
      await loadHistory(1);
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
      setPage(1);
      await loadHistory(1);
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
  const isLunchBreak = working && pdksLunchSeconds(estimatedServerNow, 1) > 0;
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

  const gross = (today?.grossSeconds ?? 0) + (working || onBreak ? elapsed : 0);
  const lunch = today && working ? pdksLunchSeconds(Date.parse(today.serverTime), elapsed) : 0;
  const breaks = (today?.breakSeconds ?? 0) + (onBreak ? elapsed : lunch);
  const net = (today?.netSeconds ?? 0) + (working ? elapsed - lunch : 0);
  const target = (today?.dailyTargetMinutes ?? 545) * 60;
  const remaining = Math.max(0, target - net);

  const newestEvents = [...(today?.events ?? [])].reverse();
  const qrReadPending = action === "qr-scan" && !readingQr && !success && !error;
  const firstClockIn = today?.events.find((event) => event.type === "CLOCK_IN");
  const lastBreak = [...(today?.events ?? [])]
    .reverse()
    .find((event) => event.type === "BREAK_START");

  return (
    <main className="w-full min-w-0 space-y-2.5 pb-4 text-[#183047]">
      <header className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e9f5f7] text-[#126577]">
            <Clock3 className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-[#123447]">
              Çalışma Süresi Yönetim Sistemi (ÇSYS)
            </h1>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-[#dce8ed] bg-white px-2.5 py-1.5 shadow-sm">
            <CalendarDays className="h-4 w-4 shrink-0 text-[#216b7c]" />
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
              void loadHistory(page);
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#dce8ed] bg-white text-[#216b7c] shadow-sm disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {(qrReadPending || success) && createPortal(
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-4">
          <div className="pointer-events-auto flex aspect-square max-h-[calc(100dvh-2rem)] w-full max-w-[19rem] flex-col items-center gap-3 overflow-y-auto rounded-2xl border border-emerald-200 bg-white p-4 text-center text-slate-900 shadow-2xl sm:p-6">
            <div role="status" className={`${qrReadPending ? "my-auto" : "mt-auto"} flex w-full shrink-0 flex-col items-center gap-3 break-words`}>
              <span className="grid h-14 w-14 place-items-center rounded-full bg-emerald-100 text-emerald-700">
                {qrReadPending
                  ? <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
                  : <CheckCircle2 className="h-8 w-8" aria-hidden="true" />}
              </span>
              <p className="text-lg font-semibold">{qrReadPending ? "Konum doğrulanıyor" : success}</p>
              {qrReadPending && <p className="text-sm text-slate-600">Konum onaylanınca mesai işlemi kaydedilecek.</p>}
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

      <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <SummaryCard title="Bugünkü Çalışma Süresi" value={duration(net)} icon={CalendarClock} tone="blue" />
        <SummaryCard title="Toplam Mola Süresi" value={duration(breaks)} icon={Coffee} tone="green" />
        <SummaryCard title="Kalan Çalışma Süresi" value={duration(remaining)} icon={Clock3} tone="purple" />
        <SummaryCard title="Günlük Hedef" value={duration(target)} icon={CalendarCheck} tone="slate" />
      </section>

      <section className="grid min-w-0 gap-2.5 md:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-[#dce8ed] bg-white p-2.5 shadow-sm">
          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
              working
                ? "border-green-100 bg-[#effcf3]"
                : onBreak
                  ? "border-amber-100 bg-[#fff9ed]"
                  : "border-slate-200 bg-[#f4f7f8]"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  working ? "bg-green-100" : onBreak ? "bg-amber-100" : "bg-slate-200"
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    working ? "bg-green-500" : onBreak ? "bg-amber-500" : "bg-slate-400"
                  }`}
                />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#183047]">
                  {loading && !today
                    ? "Yükleniyor..."
                    : working
                      ? "Şu an çalışıyorsunuz"
                      : onBreak
                        ? "Şu an moladasınız"
                        : "Şu an mesaide değilsiniz"}
                </p>
                <p className="text-xs text-[#567368]">
                  {working && firstClockIn
                    ? `Başlangıç: ${formatPdksTime(firstClockIn.occurredAt)}`
                    : onBreak && lastBreak
                      ? `Mola başlangıcı: ${formatPdksTime(lastBreak.occurredAt)}`
                      : "Mesainizi başlatmak için giriş yapın"}
                </p>
              </div>
            </div>
            <Monitor
              className="hidden h-6 w-6 shrink-0 text-[#8b9daf] sm:block"
              strokeWidth={1.5}
            />
          </div>

          <div className="py-2.5 text-center">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#647987]">
              Toplam geçen süre
            </p>
            <p className="text-3xl font-medium leading-tight tracking-tight tabular-nums text-[#142a45]">
              {duration(net)}
            </p>
            <p className="text-[11px] text-slate-500">
              {working
                ? "Sayaç çalışıyor"
                : onBreak
                  ? "Mola süresi hesaplanıyor"
                  : "Mesai tamamlandığında sayaç durur"}
            </p>
          </div>

          {remoteSessionId != null && (
            <div className="mb-2 space-y-2 rounded-md border p-2 text-sm">
              <p>Uzaktan Mesai</p>
              <p className="text-slate-600">Hareketsizlik teyidi için Kokpit sekmesini açık tutun.</p>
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
                  className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-amber-200 bg-white p-6 text-slate-900 shadow-2xl backdrop:bg-transparent"
                >
                  <div className="space-y-4">
                    <h2 id="pdks-presence-title" className="text-xl font-semibold">
                      Mesaiye devam ediyor musunuz?
                    </h2>
                    <p id="pdks-presence-description" className="text-sm text-slate-600">
                      Uzaktan mesainizi teyit etmek için aşağıdaki düğmeye basın.
                    </p>
                    <p className="rounded-md bg-amber-50 px-3 py-2 font-semibold text-amber-900">
                      Kalan süre: {presenceSecondsLeft} saniye
                    </p>
                    <button
                      type="button"
                      className="w-full rounded-md bg-[#142a45] px-4 py-3 font-semibold text-white disabled:opacity-50"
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
                className="w-full rounded-md bg-[#142a45] px-3 py-2 text-sm text-white disabled:opacity-50"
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
                      <div className="aspect-square w-[min(76vw,40dvh,21rem)] rounded-2xl border-2 border-emerald-300 shadow-lg" />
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

        <div className="min-w-0 rounded-xl border border-[#dce8ed] bg-white p-2.5 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e9f5f7] text-[#216b7c]">
              <List className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-semibold">Bugünkü Hareketlerim</h2>
          </div>

          {(working || onBreak) && (
            <div className="mt-2 flex min-w-0 items-center gap-2 rounded-lg bg-[#eef6fa] px-2 py-1.5 text-xs font-medium text-[#344b62]">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-blue-100">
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
                      ? "bg-orange-100 text-orange-500"
                      : event.type === "CLOCK_OUT"
                        ? "bg-slate-100 text-slate-600"
                        : "bg-green-100 text-green-600";

                  return (
                    <div key={event.id} className="relative flex min-h-8 items-start gap-2">
                      {index < newestEvents.length - 1 && (
                        <div className="absolute inset-y-0 left-[11px] w-0.5 bg-[#dce9ec]" />
                      )}
                      <span
                        className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${circleStyle}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="flex min-w-0 flex-1 items-center justify-between gap-2 border-b border-[#edf1f3] py-1 text-xs">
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
              <p className="py-6 text-center text-xs text-slate-500">
                Bugün henüz hareket kaydı bulunmuyor.
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="min-w-0 rounded-xl border border-[#dce8ed] bg-white shadow-sm">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e9f5f7] text-[#216b7c]">
              <Clock3 className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-semibold">Son Kayıtlarım</h2>
          </div>
          <span className="text-xs text-slate-500">{history?.total ?? 0} kayıt</span>
        </div>

        <div className="min-w-0 px-2 pb-2 sm:px-3">
          <div className="rounded-lg border border-[#e5edf0]">
            <table className="w-full table-fixed text-left text-[10px] sm:text-xs [&_td]:px-1 [&_td]:[overflow-wrap:anywhere] [&_th]:px-1 [&_th]:[overflow-wrap:anywhere] sm:[&_td]:px-2 sm:[&_th]:px-2">
              <colgroup>
                <col className="w-[19%]" />
                <col className="w-[15%]" />
                <col className="w-[11%]" />
                <col className="w-[16%]" />
                <col className="w-[13%]" />
                <col className="w-[12%]" />
                <col className="w-[14%]" />
              </colgroup>
              <thead className="bg-[#f1f5f7] text-[#344c60] [&_th]:py-1.5 [&_th]:font-medium">
                <tr>
                  <th scope="col">Tarih</th>
                  <th scope="col">Saat</th>
                  <th scope="col">İşlem</th>
                  <th scope="col">Açıklama</th>
                  <th scope="col">Çalışma Süresi</th>
                  <th scope="col">Mola Süresi</th>
                  <th scope="col">Durum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef1]">
                {historyLoading && !history ? (
                  <tr>
                    <td colSpan={7} className="py-5 text-center text-slate-500">
                      Kayıtlar yükleniyor...
                    </td>
                  </tr>
                ) : history?.items.length ? (
                  history.items.map((session) => (
                    <tr key={session.id} className="hover:bg-[#f6fafb] [&_td]:py-1.5">
                      <td>{historyDate(session.startedAt)}</td>
                      <td className="tabular-nums">
                        {formatPdksTime(session.startedAt)}
                        {" – "}
                        {session.endedAt ? formatPdksTime(session.endedAt) : "—"}
                      </td>
                      <td>
                        <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-[#e5f5f2] px-0.5 py-0.5 font-medium text-[#186e66] sm:px-1.5">
                          <Monitor className="hidden h-3 w-3 shrink-0 lg:block" />
                          <span className="min-w-0">Çalışma</span>
                        </span>
                      </td>
                      <td className="text-[#506276]">
                        {session.status === "COMPLETED" ? "Mesai kaydı" : "Mesai devam ediyor"}
                      </td>
                      <td className="font-medium tabular-nums">{duration(session.netSeconds)}</td>
                      <td className="tabular-nums">{duration(session.breakSeconds)}</td>
                      <td>
                        {session.status === "COMPLETED" ? (
                          <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-green-50 px-0.5 py-0.5 font-medium text-green-700 sm:px-1.5">
                            <Check className="hidden h-3 w-3 shrink-0 lg:block" />
                            <span className="min-w-0">Tamamlandı</span>
                          </span>
                        ) : (
                          <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-blue-50 px-0.5 py-0.5 font-medium text-blue-700 sm:px-1.5">
                            <Timer className="hidden h-3 w-3 shrink-0 lg:block" />
                            <span className="min-w-0">Devam ediyor</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="py-5 text-center text-slate-500">
                      Henüz mesai kaydı bulunmuyor.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {history && history.totalPages > 1 && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                Sayfa {history.page} / {history.totalPages}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1 || historyLoading}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                  className="rounded-md border px-2 py-1 text-xs disabled:opacity-40"
                >
                  Önceki
                </button>
                <button
                  type="button"
                  disabled={page >= history.totalPages || historyLoading}
                  onClick={() => setPage((value) => value + 1)}
                  className="rounded-md border px-2 py-1 text-xs disabled:opacity-40"
                >
                  Sonraki
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}