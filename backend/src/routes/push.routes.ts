import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";

import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { writeAudit } from "../utils/audit.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { authenticate } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import {
  pushPublicKey,
  removeSubscription,
  saveSubscription,
  sendPushToUser,
} from "../services/push.service.js";
import {
  dailyEntryReminderPayload,
  todayPlateOf,
} from "../services/daily-entry-reminders.js";
import { listGreetings, sendGreetingTest } from "../services/greeting-push.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";

/**
 * Telefon bildirimi (Web Push) abonelikleri. Ayrı izin gerekmez: telefonun
 * bildirim izni verildiğinde Koqpit cihazı kendiliğinden kaydeder.
 */
export const pushRouter = Router();

const subscriptionBody = z.object({
  body: z.object({
    endpoint: z.string().url().max(2000),
    keys: z.object({
      p256dh: z.string().min(1).max(500),
      auth: z.string().min(1).max(500),
    }),
  }),
});

const unsubscribeBody = z.object({
  body: z.object({ endpoint: z.string().url().max(2000) }),
});

const statusBody = z.object({
  body: z.object({
    deviceId: z.string().min(8).max(64),
    device: z.string().max(40),
    iosVersion: z.string().max(20).nullable(),
    standalone: z.boolean(),
    permission: z.string().max(20),
    serviceWorker: z.string().max(40),
    subscribed: z.boolean(),
    error: z.string().max(500).nullable(),
  }),
});

const userIdOf = (req: Request) => Number(req.user?.id);

/** Kayıt geçmişi için kısa cihaz adı: "iPhone · Safari" */
function deviceName(userAgent: string | undefined): string {
  if (!userAgent) return "cihaz bilinmiyor";
  const device = /iPhone/.test(userAgent)
    ? "iPhone"
    : /iPad/.test(userAgent)
      ? "iPad"
      : /Android/.test(userAgent)
        ? "Android"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Mac OS X/.test(userAgent)
            ? "Mac"
            : "Diğer";
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /CriOS|Chrome\//.test(userAgent)
      ? "Chrome"
      : /FxiOS|Firefox\//.test(userAgent)
        ? "Firefox"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : "Tarayıcı";
  return `${device} · ${browser}`;
}

/** Sunucunun ortak anahtarı: null ise bildirim kurulmamış */
pushRouter.get("/public-key", authenticate, (_req: Request, res: Response) => {
  res.status(HTTP_STATUS.OK).json({ publicKey: pushPublicKey() });
});

pushRouter.post(
  "/subscriptions",
  authenticate,
  validate(subscriptionBody),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Uygulama her açılışta aboneliği tazeler; yalnız bu kişi için yeni cihaz loglanır
      const existing = await prisma.pushSubscription
        .findUnique({ where: { endpoint: req.body.endpoint }, select: { userId: true } })
        .catch(() => null);
      await saveSubscription(
        userIdOf(req),
        req.body,
        req.get("user-agent") ?? null,
      );
      if (existing?.userId !== userIdOf(req)) await writeAudit({
        userId: userIdOf(req),
        action: AuditAction.CREATE,
        module: AuditModule.NOTIFICATION,
        details: `Bildirimler bu cihazda açıldı (${deviceName(req.get("user-agent"))})`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  },
);

pushRouter.delete(
  "/subscriptions",
  authenticate,
  validate(unsubscribeBody),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await removeSubscription(userIdOf(req), req.body.endpoint);
      await writeAudit({
        userId: userIdOf(req),
        action: AuditAction.DELETE,
        module: AuditModule.NOTIFICATION,
        details: `Bildirimler bu cihazda kapatıldı (${deviceName(req.get("user-agent"))})`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Cihaz kendi bildirim durumunu yazar (Koqpit açıldığında, izin sorusundan
 * sonra). Kimde bildirim çalışmıyor ve neden, sunucudan listelenebilsin diye.
 */
pushRouter.post(
  "/status",
  authenticate,
  validate(statusBody),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = userIdOf(req);
      const { deviceId, error, ...state } = req.body as z.infer<typeof statusBody>["body"];
      const userAgent = req.get("user-agent")?.slice(0, 500) ?? null;
      // Yeni hata gelirse yazılır; cihaz kaydolunca eski hata silinir
      const errorFields = error
        ? { lastError: error, lastErrorAt: new Date() }
        : state.subscribed
          ? { lastError: null, lastErrorAt: null }
          : {};
      await prisma.pushDeviceStatus.upsert({
        where: { userId_deviceId: { userId, deviceId } },
        create: { userId, deviceId, ...state, ...errorFields, userAgent },
        update: { ...state, ...errorFields, userAgent },
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Deneme: isteği yapan kişinin bildirim açık bütün cihazlarına, gerçek
 * hatırlatmayla aynı bildirim gider (başkasına gitmez, kayıt tutulmaz).
 * Bildirim durumu sayfasındaki (/bildirim-durumu) düğmelerden çağrılır.
 * - { type: "daily-report" } (varsayılan): akşam rapor hatırlatması
 * - { type: "daily-entry" }: sabah araç planı hatırlatması (bugün aracı yoksa
 *   plaka yerine "ARAÇ YOK" yazar)
 * - { type: "greeting", greetingId }: doğum günü, yılbaşı, kandil ya da bayram kutlaması
 *   (seçenekler: GET /push/greetings)
 */
const testBody = z.object({
  body: z
    .object({
      type: z.enum(["daily-report", "daily-entry", "greeting"]).optional(),
      greetingId: z.string().max(60).optional(),
    })
    .optional()
    .default({}),
});

/** Bildirimi gönderilecek kutlamalar (deneme listesi için) */
pushRouter.get("/greetings", authenticate, (_req: Request, res: Response) => {
  res.status(HTTP_STATUS.OK).json({ greetings: listGreetings() });
});

pushRouter.post(
  "/test",
  authenticate,
  validate(testBody),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = userIdOf(req);
      const { type, greetingId } = (req.body ?? {}) as { type?: string; greetingId?: string };

      if (type === "greeting") {
        const result = await sendGreetingTest(userId, greetingId ?? "");
        if (!result) {
          res.status(HTTP_STATUS.NOT_FOUND).json({ message: "Kutlama bulunamadı." });
          return;
        }
        res.status(HTTP_STATUS.OK).json(result);
        return;
      }

      if (type === "daily-entry") {
        const plate = (await todayPlateOf(userId)) ?? "ARAÇ YOK";
        const result = await sendPushToUser(userId, {
          ...dailyEntryReminderPayload(plate, todayInIstanbul()),
          tag: "push-test-daily-entry",
        });
        res.status(HTTP_STATUS.OK).json(result);
        return;
      }

      const today = new Intl.DateTimeFormat("tr-TR", {
        timeZone: "Europe/Istanbul",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date());
      const result = await sendPushToUser(userId, {
        title: "Günlük raporunuz ulaşmadı",
        body: `${today} tarihli günlük raporunuz henüz gönderilmedi. Göndermek için dokunun.`,
        url: "/my-report",
        tag: "push-test",
      });
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  },
);