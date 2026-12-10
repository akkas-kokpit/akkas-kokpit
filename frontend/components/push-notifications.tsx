"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Share, SquarePlus, X } from "lucide-react";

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
        <span>Ana ekrandaki Koqpit&apos;i açıp bildirimleri buradan aç.</span>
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

const PROMPT_DISMISSED_KEY = "koqpit:push-prompt-dismissed";

/**
 * Günlük Raporum'da küçük öneri: bildirim kapalıysa "Bildirimleri aç".
 * "Şimdi değil" denirse bu cihazda bir daha gösterilmez (Profilim'den açılır).
 */
export function PushPrompt() {
  const { state, setState } = usePushState();
  const [dismissed, setDismissed] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let value = true;
    try {
      value = window.localStorage.getItem(PROMPT_DISMISSED_KEY) === "1";
    } catch {
      value = false;
    }
    queueMicrotask(() => setDismissed(value));
  }, []);

  function dismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(PROMPT_DISMISSED_KEY, "1");
    } catch {
      // Tarayıcı saklamaya izin vermiyorsa yalnız bu açılışta gizlenir
    }
  }

  async function handleEnable() {
    setBusy(true);
    try {
      setState(await enablePush());
    } catch {
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  if (dismissed || (state !== "off" && state !== "ios-needs-install")) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card px-4 py-3 text-sm shadow-sm">
      <Bell className="size-4 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1 basis-56">
        {state === "ios-needs-install"
          ? "Rapor hatırlatmalarını telefon bildirimi olarak almak için Koqpit'i ana ekrana ekle (Paylaş → Ana Ekrana Ekle), sonra Profilim'den bildirimleri aç."
          : "Raporun gönderilmediğinde akşam telefonuna hatırlatma gelsin mi?"}
      </span>
      {state === "off" && (
        <Button type="button" size="sm" disabled={busy} onClick={() => void handleEnable()}>
          {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
          Bildirimleri aç
        </Button>
      )}
      <button
        type="button"
        onClick={dismiss}
        aria-label="Şimdi değil"
        title="Şimdi değil"
        className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
