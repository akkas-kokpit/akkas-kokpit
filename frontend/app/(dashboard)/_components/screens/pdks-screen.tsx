
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  pdksClockOut,
  pdksBreakStart,
  pdksBreakEnd,
  type PdksEventType,
  type PdksHistory,
  type PdksToday,
} from "@/lib/pdks";

type Action =
  | "clock-in"
  | "clock-out"
  | "break-start"
  | "break-end";

const EVENT_LABELS: Record<PdksEventType, string> = {
  CLOCK_IN: "Giriş yaptınız",
  CLOCK_OUT: "Çıkış yaptınız",
  BREAK_START: "Molaya başladınız",
  BREAK_END: "Moladan döndünüz",
};

function getError(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Beklenmeyen bir hata oluştu.";
}

function displayDate(value: string) {
  return new Date(`${value}T12:00:00Z`).toLocaleDateString(
    "tr-TR",
    {
      timeZone: "UTC",
      day: "numeric",
      month: "long",
      year: "numeric",
      weekday: "long",
    },
  );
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

// Tüm sayaçları saat:dakika:saniye olarak göster.
function duration(seconds: number) {
  return formatPdksDuration(
    Math.max(0, Math.floor(seconds)),
  );
}

function EventIcon({ type }: { type: PdksEventType }) {
  if (type === "CLOCK_IN") {
    return <LogIn className="h-4 w-4" />;
  }

  if (type === "CLOCK_OUT") {
    return <LogOut className="h-4 w-4" />;
  }

  if (type === "BREAK_START") {
    return <Coffee className="h-4 w-4" />;
  }

  return <Play className="h-4 w-4" />;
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
    <article className="flex min-h-[105px] min-w-0 items-center gap-3 rounded-2xl border border-[#dce8ed] bg-white px-4 py-4 shadow-sm">
      <div
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${tones[tone]}`}
      >
        <Icon className="h-6 w-6" strokeWidth={1.8} />
      </div>

      <div className="min-w-0">
        <p className="text-[12px] font-normal leading-5 text-[#40576b]">
          {title}
        </p>

        <p className="mt-1 whitespace-nowrap text-[clamp(1.12rem,1.6vw,1.55rem)] font-semibold leading-tight tracking-tight tabular-nums text-[#122a45]">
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
    entry:
      "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
    exit:
      "border-red-200 bg-red-50 text-red-600 hover:bg-red-100",
    break:
      "border-sky-200 bg-sky-50 text-[#1474b6] hover:bg-sky-100",
    resume:
      "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-[53px] items-center justify-center gap-2 rounded-xl border px-2 py-3 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-[#f2f4f6] disabled:text-[#9ba6b2] ${variants[variant]}`}
    >
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin" />
      ) : (
        <Icon className="h-5 w-5" strokeWidth={1.8} />
      )}

      {label}
    </button>
  );
}

export function PdksScreen() {
  const [today, setToday] = useState<PdksToday | null>(null);
  const [history, setHistory] = useState<PdksHistory | null>(
    null,
  );

  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [action, setAction] = useState<Action | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Canlı sayaç için zaman bilgileri
  const [now, setNow] = useState(() => Date.now());
  const [snapshotAt, setSnapshotAt] = useState(
    () => Date.now(),
  );

  const actionLock = useRef(false);
  const todayRequest = useRef(0);
  const historyRequest = useRef(0);

  const loadToday = useCallback(
    async (showLoading = false) => {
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
    },
    [],
  );

  const loadHistory = useCallback(
    async (currentPage: number) => {
      const request = ++historyRequest.current;

      setHistoryLoading(true);

      try {
        const result = await getPdksHistory(
          currentPage,
          10,
        );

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
    },
    [],
  );

  // İlk yükleme
  useEffect(() => {
    void loadToday(true);
  }, [loadToday]);

  useEffect(() => {
    void loadHistory(page);
  }, [page, loadHistory]);

  // Her saniye canlı sayaçları güncelle.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  // Her 30 saniyede backend ile senkronizasyon.
  useEffect(() => {
    const refresh = () => {
      if (!actionLock.current) {
        void loadToday();
      }
    };

    const timer = window.setInterval(
      refresh,
      30000,
    );

    window.addEventListener("focus", refresh);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [loadToday]);

  async function handleAction(nextAction: Action) {
    if (!today || actionLock.current || loading) {
      return;
    }

    if (
      nextAction === "clock-out" &&
      !window.confirm(
        "Mesainizi bitirmek istiyor musunuz?",
      )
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

  const working = today?.status === "WORKING";
  const onBreak = today?.status === "ON_BREAK";
  const outside = today?.status === "NOT_WORKING";
  const busy = action !== null;

  // API'den son veri alındığından beri geçen saniye
  const elapsed = today
    ? Math.max(
        0,
        Math.floor((now - snapshotAt) / 1000),
      )
    : 0;

  // Toplam süre: çalışma + mola
  const gross =
    (today?.grossSeconds ?? 0) +
    (working || onBreak ? elapsed : 0);

  // Moladaysa mola sayacı artar.
  const breaks =
    (today?.breakSeconds ?? 0) +
    (onBreak ? elapsed : 0);

  // Çalışıyorsa net çalışma sayacı artar.
  const net =
    (today?.netSeconds ?? 0) +
    (working ? elapsed : 0);

  const target =
    (today?.dailyTargetMinutes ?? 480) * 60;

  // Kalan süre çalışırken azalır.
  const remaining = Math.max(0, target - net);

  const firstClockIn = today?.events.find(
    (event) => event.type === "CLOCK_IN",
  );

  const lastBreak = [...(today?.events ?? [])]
    .reverse()
    .find((event) => event.type === "BREAK_START");

  return (
    <main className="w-full space-y-4 pb-10 text-[#183047]">
      {/* BAŞLIK */}
      <header className="flex flex-wrap items-center justify-between gap-4 px-1 py-2">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#e9f5f7] text-[#126577]">
            <Clock3 className="h-7 w-7" strokeWidth={1.8} />
          </span>

          <div>
            <h1 className="text-[27px] font-semibold tracking-tight text-[#123447]">
              PDKS
            </h1>

            <p className="text-sm text-[#4b7280]">
              Personel Devam Kontrol Sistemi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-3 rounded-2xl border border-[#dce8ed] bg-white px-4 py-3 shadow-sm">
            <CalendarDays
              className="h-5 w-5 text-[#216b7c]"
            />

            <span className="text-[13px] font-medium">
              {today
                ? displayDate(today.date)
                : "Bugün"}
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
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#dce8ed] bg-white text-[#216b7c] shadow-sm disabled:opacity-50"
          >
            <RefreshCw
              className={`h-5 w-5 ${
                loading ? "animate-spin" : ""
              }`}
            />
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
        >
          <CheckCircle2 className="h-4 w-4" />
          {success}
        </div>
      )}

      {/* ÜST SAYAÇ KARTLARI */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          title="Bugünkü Çalışma Süresi"
          value={duration(net)}
          icon={CalendarClock}
          tone="blue"
        />

        <SummaryCard
          title="Toplam Mola Süresi"
          value={duration(breaks)}
          icon={Coffee}
          tone="green"
        />

        <SummaryCard
          title="Kalan Çalışma Süresi"
          value={duration(remaining)}
          icon={Clock3}
          tone="purple"
        />

        <SummaryCard
          title="Günlük Hedef"
          value={duration(target)}
          icon={CalendarCheck}
          tone="slate"
        />
      </section>

      {/* ORTA PANELLER */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1.05fr_1fr]">
        {/* SOL: MESAI PANELİ */}
        <div className="rounded-[20px] border border-[#dce8ed] bg-white p-3 shadow-sm">
          <div
            className={`flex min-h-[103px] items-center justify-between gap-3 rounded-2xl border px-4 py-4 ${
              working
                ? "border-green-100 bg-[#effcf3]"
                : onBreak
                  ? "border-amber-100 bg-[#fff9ed]"
                  : "border-slate-200 bg-[#f4f7f8]"
            }`}
          >
            <div className="flex items-center gap-4">
              <span
                className={`flex h-11 w-11 items-center justify-center rounded-full ${
                  working
                    ? "bg-green-100"
                    : onBreak
                      ? "bg-amber-100"
                      : "bg-slate-200"
                }`}
              >
                <span
                  className={`h-[18px] w-[18px] rounded-full ${
                    working
                      ? "bg-green-500"
                      : onBreak
                        ? "bg-amber-500"
                        : "bg-slate-400"
                  }`}
                />
              </span>

              <div>
                <p className="text-[17px] font-semibold text-[#183047]">
                  {loading && !today
                    ? "Yükleniyor..."
                    : working
                      ? "Şu an çalışıyorsunuz"
                      : onBreak
                        ? "Şu an moladasınız"
                        : "Şu an mesaide değilsiniz"}
                </p>

                <p className="mt-1 text-[13px] text-[#567368]">
                  {working && firstClockIn
                    ? `Başlangıç: ${formatPdksTime(
                        firstClockIn.occurredAt,
                      )}`
                    : onBreak && lastBreak
                      ? `Mola başlangıcı: ${formatPdksTime(
                          lastBreak.occurredAt,
                        )}`
                      : "Mesainizi başlatmak için giriş yapın"}
                </p>
              </div>
            </div>

            <Monitor
              className="hidden h-11 w-11 text-[#8b9daf] sm:block"
              strokeWidth={1.5}
            />
          </div>

          {/* ANA SAYAÇ */}
          <div className="py-7 text-center">
            <p className="mb-2 text-xs font-medium uppercase tracking-[0.12em] text-[#8298a2]">
              Toplam geçen süre
            </p>

            <p className="text-[clamp(2.6rem,5.5vw,3.5rem)] font-medium leading-tight tabular-nums tracking-tight text-[#142a45]">
              {duration(gross)}
            </p>

            <p className="mt-2 text-xs text-slate-400">
              {working
                ? "Sayaç çalışıyor"
                : onBreak
                  ? "Mola süresi hesaplanıyor"
                  : "Mesai tamamlandığında sayaç durur"}
            </p>
          </div>

          {/* BUTONLAR */}
          <div className="grid grid-cols-2 gap-2.5 px-1 pb-1">
            <ActionButton
              label="Giriş Yap"
              icon={LogIn}
              variant="entry"
              disabled={!outside || loading || busy}
              loading={action === "clock-in"}
              onClick={() => void handleAction("clock-in")}
            />

            <ActionButton
              label="Çıkış Yap"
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
              onClick={() =>
                void handleAction("break-start")
              }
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

        {/* SAĞ: HAREKETLER */}
        <div className="min-h-[340px] rounded-[20px] border border-[#dce8ed] bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e9f5f7] text-[#216b7c]">
              <List className="h-5 w-5" />
            </span>

            <h2 className="text-[17px] font-semibold">
              Bugünkü Hareketlerim
            </h2>
          </div>

          <div className="mt-6 pl-2">
            {today?.events.length ? (
              <div>
                {today.events.map((event, index) => {
                  const isBreak =
                    event.type === "BREAK_START";

                  const isExit =
                    event.type === "CLOCK_OUT";

                  const circleStyle = isBreak
                    ? "bg-orange-100 text-orange-500"
                    : isExit
                      ? "bg-slate-100 text-slate-600"
                      : "bg-green-100 text-green-600";

                  return (
                    <div
                      key={event.id}
                      className="relative flex min-h-[55px] items-start gap-4"
                    >
                      {index < today.events.length - 1 && (
                        <div className="absolute left-[17px] top-8 h-[calc(100%-20px)] w-[2px] bg-[#dce9ec]" />
                      )}

                      <span
                        className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${circleStyle}`}
                      >
                        <EventIcon type={event.type} />
                      </span>

                      <div className="flex min-w-0 flex-1 items-center justify-between gap-3 border-b border-[#edf1f3] pb-4 pt-1.5">
                        <span className="text-[13px] font-medium">
                          {EVENT_LABELS[event.type]}
                        </span>

                        <span className="whitespace-nowrap text-[13px] tabular-nums">
                          {formatPdksTime(event.occurredAt)}
                        </span>
                      </div>
                    </div>
                  );
                })}

                {(working || onBreak) && (
                  <div className="flex items-center gap-4">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100">
                      <span className="h-3 w-3 rounded-full bg-blue-500" />
                    </span>

                    <span className="text-[13px] text-[#344b62]">
                      {working
                        ? "Çalışmaya devam ediyorsunuz"
                        : "Molanız devam ediyor"}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="py-12 text-center text-sm text-slate-400">
                Bugün henüz hareket kaydı bulunmuyor.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* GEÇMİŞ KAYITLAR */}
      <section className="overflow-hidden rounded-[20px] border border-[#dce8ed] bg-white shadow-sm">
        <div className="flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e9f5f7] text-[#216b7c]">
              <Clock3 className="h-5 w-5" />
            </span>

            <h2 className="text-[17px] font-semibold">
              Son Kayıtlarım
            </h2>
          </div>

          <span className="text-xs text-slate-500">
            {history?.total ?? 0} kayıt
          </span>
        </div>

        <div className="px-3 pb-4 sm:px-4">
          <div className="overflow-x-auto rounded-xl border border-[#e5edf0]">
            <table className="w-full min-w-[930px] text-left text-[13px]">
              <thead className="bg-[#f1f5f7] text-[#344c60]">
                <tr>
                  <th className="px-4 py-3 font-medium">Tarih</th>
                  <th className="px-4 py-3 font-medium">Saat</th>
                  <th className="px-4 py-3 font-medium">İşlem</th>
                  <th className="px-4 py-3 font-medium">
                    Açıklama
                  </th>
                  <th className="px-4 py-3 font-medium">
                    Çalışma Süresi
                  </th>
                  <th className="px-4 py-3 font-medium">
                    Mola Süresi
                  </th>
                  <th className="px-4 py-3 font-medium">
                    Durum
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#e9eef1]">
                {historyLoading && !history ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-10 text-center text-slate-500"
                    >
                      Kayıtlar yükleniyor...
                    </td>
                  </tr>
                ) : history?.items.length ? (
                  history.items.map((session) => (
                    <tr
                      key={session.id}
                      className="hover:bg-[#f6fafb]"
                    >
                      <td className="whitespace-nowrap px-4 py-3">
                        {historyDate(session.startedAt)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {formatPdksTime(session.startedAt)}
                        {" – "}
                        {session.endedAt
                          ? formatPdksTime(session.endedAt)
                          : "—"}
                      </td>

                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-2 rounded-full bg-[#e5f5f2] px-3 py-1 text-xs font-medium text-[#186e66]">
                          <Monitor className="h-4 w-4" />
                          Çalışma
                        </span>
                      </td>

                      <td className="px-4 py-3 text-[#506276]">
                        {session.status === "COMPLETED"
                          ? "Mesai kaydı"
                          : "Mesai devam ediyor"}
                      </td>

                      {/* SANİYELERİ GÖSTER */}
                      <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">
                        {duration(session.netSeconds)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {duration(session.breakSeconds)}
                      </td>

                      <td className="px-4 py-3">
                        {session.status === "COMPLETED" ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-xs font-medium text-green-700">
                            <Check className="h-4 w-4" />
                            Tamamlandı
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">
                            <Timer className="h-4 w-4" />
                            Devam ediyor
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-10 text-center text-slate-500"
                    >
                      Henüz mesai kaydı bulunmuyor.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {history && history.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Sayfa {history.page} / {history.totalPages}
              </span>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || historyLoading}
                  onClick={() =>
                    setPage((value) =>
                      Math.max(1, value - 1),
                    )
                  }
                  className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40"
                >
                  Önceki
                </button>

                <button
                  type="button"
                  disabled={
                    page >= history.totalPages ||
                    historyLoading
                  }
                  onClick={() =>
                    setPage((value) => value + 1)
                  }
                  className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40"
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
