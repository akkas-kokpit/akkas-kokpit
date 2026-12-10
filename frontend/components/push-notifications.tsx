"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Share, SquarePlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  disablePush,
  enablePush,
  getPushState,
  sendTestPush,
  syncPushSubscription,
  type PushState,
} from "@/lib/push";

/**
 * Giriş yapılmış her sayfada bir kez: bildirim açık cihazda aboneliği bu
 * kişiye bağlar (izin istemez, ekranda bir şey göstermez).
 */
export function PushSync() {
  useEffect(() => {
    void syncPushSubscription();
  }, []);
  return null;
}

function usePushState() {
  const [state, setState] = useState<PushState | null>(null);
  const refresh = useCallback(() => {
    getPushState()
      .then(setState)
      .catch(() => setState("unsupported"));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { state, setState, refresh };
}

/** iPhone: ana ekrana ekleme adımları */
function IosInstallSteps() {
  return (
    <ol className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
      <li className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground">
          1
        </span>
        <span>
          Safari&apos;de alttaki <Share className="inline size-3.5 align-[-2px]" aria-label="Paylaş" /> Paylaş düğmesine dokun.
        </span>
      </li>
      <li className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground">
          2
        </span>
        <span>
          <SquarePlus className="inline size-3.5 align-[-2px]" aria-hidden /> &quot;Ana Ekrana Ekle&quot;yi seç.
        </span>
      </li>
      <li className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground">
          3
        </span>
        <span>Ana ekrandaki Koqpit&apos;i aç; bildirim izni orada sorulacak.</span>
      </li>
    </ol>
  );
}

/**
 * Profilim'deki "Telefon bildirimleri" kartı: bu cihazda bildirimi açar /
 * kapatır, deneme bildirimi gönderir.
 */
export function PushSettingsCard() {
  const { state, setState, refresh } = usePushState();
  const [busy, setBusy] = useState<"enable" | "disable" | "test" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function handleEnable() {
    setBusy("enable");
    setMessage(null);
    try {
      const next = await enablePush();
      setState(next);
      if (next === "on") setMessage({ tone: "ok", text: "Bildirimler bu cihazda açıldı." });
      if (next === "denied") {
        setMessage({ tone: "error", text: "Bildirim izni verilmedi. Telefonun ayarlarından açabilirsin." });
      }
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Bildirimler açılamadı.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleDisable() {
    setBusy("disable");
    setMessage(null);
    try {
      await disablePush();
      refresh();
      setMessage({ tone: "ok", text: "Bu cihazda bildirimler kapatıldı." });
    } finally {
      setBusy(null);
    }
  }

  async function handleTest() {
    setBusy("test");
    setMessage(null);
    try {
      const result = await sendTestPush();
      setMessage(
        result.delivered > 0
          ? { tone: "ok", text: "Deneme bildirimi gönderildi. Birkaç saniye içinde gelmeli." }
          : { tone: "error", text: "Deneme bildirimi hiçbir cihaza ulaşmadı. Bildirimi kapatıp yeniden aç." },
      );
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Deneme bildirimi gönderilemedi.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <Bell className="size-4" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col">
          <h2 className="text-[15px] font-semibold leading-tight">Telefon bildirimleri</h2>
          <p className="text-xs text-muted-foreground">
            Rapor hatırlatmaları bu cihaza bildirim olarak gelir
          </p>
        </div>
      </div>

      {state === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Kontrol ediliyor…
        </p>
      ) : state === "on" ? (
        <>
          <p className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
            <BellRing className="size-4" aria-hidden /> Bu cihazda açık
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void handleTest()}>
              {busy === "test" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
              Deneme bildirimi gönder
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onClick={() => void handleDisable()}
              className="text-muted-foreground"
            >
              <BellOff className="size-3.5" aria-hidden /> Kapat
            </Button>
          </div>
        </>
      ) : state === "off" ? (
        <>
          <p className="text-sm text-muted-foreground">
            Günlük raporun gönderilmediğinde akşam telefonuna hatırlatma gelsin.
          </p>
          <Button type="button" size="sm" className="w-fit" disabled={busy !== null} onClick={() => void handleEnable()}>
            {busy === "enable" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Bell className="size-3.5" aria-hidden />}
            Bildirimleri aç
          </Button>
        </>
      ) : state === "ios-needs-install" ? (
        <>
          <p className="text-sm text-muted-foreground">
            iPhone&apos;da bildirim için önce Koqpit&apos;i ana ekrana eklemen gerekiyor:
          </p>
          <IosInstallSteps />
        </>
      ) : state === "denied" ? (
        <p className="text-sm text-muted-foreground">
          Bu cihazda Koqpit bildirimleri engellenmiş. Telefonun (ya da tarayıcının) ayarlarından
          Koqpit için bildirime izin verip bu sayfayı yenile.
        </p>
      ) : state === "server-off" ? (
        <p className="text-sm text-muted-foreground">Telefon bildirimleri henüz kullanıma açılmadı.</p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Bu tarayıcı bildirimleri desteklemiyor. Telefonda Chrome ya da ana ekrana eklenmiş Koqpit kullan.
        </p>
      )}

      {message && (
        <p
          role="status"
          className={
            message.tone === "ok"
              ? "text-[13px] text-emerald-700 dark:text-emerald-400"
              : "text-[13px] text-destructive"
          }
        >
          {message.text}
        </p>
      )}
    </section>
  );
}

/** "Şimdi değil" denince bu cihazda kaç gün sonra yeniden sorulur */
const ASK_AGAIN_DAYS = 7;
const ASK_LATER_KEY = "koqpit:push-ask-later";

function askedRecently(): boolean {
  try {
    const at = Number(window.localStorage.getItem(ASK_LATER_KEY) ?? 0);
    return Date.now() - at < ASK_AGAIN_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

/** Başka bir açılır pencere (duyuru, aydınlatma metni) açık mı? */
function otherDialogOpen(self: HTMLElement | null): boolean {
  return Array.from(document.querySelectorAll('[aria-modal="true"]')).some(
    (el) => el !== self && !self?.contains(el),
  );
}

/**
 * Girişten sonra bir kez: "Bildirimlere izin ver" penceresi. Telefon
 * uygulamalarındaki ilk açılış sorusu gibi; "İzin ver"e basınca telefonun
 * kendi izin sorusu çıkar (tarayıcılar izni yalnız bir dokunuşla sorar).
 * "Şimdi değil" denirse bu cihazda 7 gün sonra yeniden sorulur; izin
 * verilmiş ya da engellenmişse hiç sorulmaz. Duyuru / aydınlatma metni
 * penceresi açıksa o kapanana kadar bekler.
 */
export function PushAskDialog() {
  const { state, setState } = usePushState();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const wanted = state === "off" || state === "ios-needs-install";

  useEffect(() => {
    if (!wanted || askedRecently()) return;
    // Diğer pencereler kapanınca ve sayfa yerleşince göster
    const timer = window.setInterval(() => {
      if (!otherDialogOpen(null)) {
        window.clearInterval(timer);
        setOpen(true);
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [wanted]);

  function later() {
    try {
      window.localStorage.setItem(ASK_LATER_KEY, String(Date.now()));
    } catch {
      // Saklanamıyorsa yalnız bu açılışta kapanır
    }
    setOpen(false);
  }

  async function allow() {
    setBusy(true);
    try {
      const next = await enablePush();
      setState(next);
      if (next === "off") later();
      else setOpen(false);
    } catch {
      later();
    } finally {
      setBusy(false);
    }
  }

  if (!open || !wanted) return null;

  const ios = state === "ios-needs-install";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="push-ask-title"
      className="fixed inset-0 z-[55] flex items-end justify-center p-3 sm:items-center sm:p-6"
    >
      <div aria-hidden className="fixed inset-0 bg-black/40" onClick={later} />
      <div className="relative flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <BellRing className="size-5" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="push-ask-title" className="text-base font-semibold leading-snug">
              {ios ? "Koqpit'i ana ekrana ekle" : "Bildirimlere izin ver"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {ios
                ? "Günlük raporun gönderilmediğinde akşam telefonuna hatırlatma gelmesi için Koqpit'i ana ekrana ekle:"
                : "Günlük raporun gönderilmediğinde akşam telefonuna hatırlatma gelsin. Bir kez izin vermen yeterli."}
            </p>
          </div>
        </div>

        {ios && <IosInstallSteps />}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={later} disabled={busy}>
            {ios ? "Tamam" : "Şimdi değil"}
          </Button>
          {!ios && (
            <Button type="button" onClick={() => void allow()} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Bell className="size-4" aria-hidden />}
              İzin ver
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
