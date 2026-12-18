/**
 * Toplu WhatsApp gönderimi arka planda.
 *
 * "Hepsine gönder" bir iş (ReceivableSendJob) açar ve hemen döner; sunucu firmaları
 * sırayla tek tek gönderir (sendReceivableMessages: kural her firmada yeniden
 * hesaplanır, günlük sınır orada uygulanır). Ekran işi birkaç saniyede bir okur.
 * - Aynı anda tek iş çalışır.
 * - "Durdur" denince sıradaki firmadan önce durur (STOPPED).
 * - Günlük WhatsApp sınırı dolunca durur (LIMIT); kalan firmalar ertesi gün yine
 *   "Mesaj gidecek" listesinde olur.
 * - Sunucu yeniden başlarsa RUNNING iş kaldığı firmadan devam eder (cursor). Yarıda
 *   kalan firma yeniden denense de kural "bugün gönderildi" der, çift mesaj gitmez.
 */
import { AppError } from "../errors/app-error.js";
import type { PrismaClient, ReceivableSendJob } from "../generated/prisma/client.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { DAILY_LIMIT_REASON, kapsoStatus, sendReceivableMessages } from "./receivable-message.service.js";
import { SEND_BLOCKED_PREFIX } from "./receivable-send-guard.service.js";
import { isFirmRef } from "../utils/cari-code.js";

type JobResult = { title: string; kind: "failed" | "skipped"; text: string };

/** Ekranda gösterilen son hata / atlananlar */
const MAX_RESULTS = 500;
/** Bu süreçte çalışan işler (aynı iş iki kez başlamasın) */
const running = new Set<number>();

const serialize = (job: ReceivableSendJob & { createdBy?: { firstName: string; lastName: string } | null }) => ({
  id: job.id,
  status: job.status,
  units: job.units,
  total: job.total,
  done: job.cursor,
  sent: job.sent,
  failed: job.failed,
  skipped: job.skipped,
  results: (job.results as JobResult[]).slice(-MAX_RESULTS),
  stopRequested: job.stopRequested,
  error: job.error,
  createdBy: job.createdBy ? `${job.createdBy.firstName} ${job.createdBy.lastName}`.trim() : null,
  createdAt: job.createdAt.toISOString(),
  finishedAt: job.finishedAt?.toISOString() ?? null,
});

export type SendJobView = ReturnType<typeof serialize>;

export async function startSendJob(
  prisma: PrismaClient,
  input: { firmRefs: string[]; units: string[] | null },
  userId: number,
): Promise<SendJobView> {
  if (!kapsoStatus().canSend) {
    throw new AppError("Kapso bağlantısı ayarlanmamış. Sunucu .env dosyasına eklenmeli.", {
      statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE,
      code: "KAPSO_NOT_CONFIGURED",
    });
  }
  const testTo = kapsoStatus().testTo;
  if (testTo) {
    throw new AppError(
      `Test modu açık (mesajlar yalnız +${testTo} numarasına gider): toplu gönderim kapalı. Firmaları tek tek gönderin.`,
      { statusCode: HTTP_STATUS.BAD_REQUEST, code: "TEST_MODE_LIMIT" },
    );
  }
  const refs = [...new Set(input.firmRefs)].filter((r) => isFirmRef(r)).slice(0, 20_000);
  if (!refs.length) {
    throw new AppError("Gönderilecek firma seçilmedi.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "NO_FIRMS" });
  }
  const active = await prisma.receivableSendJob.findFirst({ where: { status: "RUNNING" }, select: { id: true } });
  if (active) {
    throw new AppError("Şu an başka bir toplu gönderim sürüyor. Bitmesini bekleyin ya da durdurun.", {
      statusCode: HTTP_STATUS.CONFLICT,
      code: "SEND_JOB_RUNNING",
    });
  }
  const job = await prisma.receivableSendJob.create({
    data: { firmRefs: refs, units: input.units ?? [], total: refs.length, createdById: userId },
  });
  console.info(`[cari-borclar] toplu gönderim #${job.id} başladı: ${refs.length} firma (kullanıcı ${userId})`);
  void runJob(prisma, job.id);
  return serialize(job);
}

/**
 * Gönderimi durdur. onlyOwnerId: "Tüm tahsilatları gör" yetkisi olmayan kişi yalnız kendi
 * başlattığı gönderimi durdurabilir (başkasınınki bulunamadı sayılır).
 */
export async function stopSendJob(prisma: PrismaClient, id: number, onlyOwnerId: number | null = null) {
  if (onlyOwnerId !== null) {
    const owner = await prisma.receivableSendJob.findUnique({ where: { id }, select: { createdById: true } });
    if (!owner || owner.createdById !== onlyOwnerId) {
      throw new AppError("İş bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
    }
  }
  await prisma.receivableSendJob.updateMany({ where: { id, status: "RUNNING" }, data: { stopRequested: true } });
  return getSendJob(prisma, id);
}

export async function getSendJob(prisma: PrismaClient, id: number) {
  const job = await prisma.receivableSendJob.findUnique({
    where: { id },
    include: { createdBy: { select: { firstName: true, lastName: true } } },
  });
  return job ? serialize(job) : null;
}

/**
 * Son iş (çalışan ya da biten): ekrandaki ilerleme şeridi. onlyOwnerId: "Tüm tahsilatları gör"
 * yetkisi olmayan kişi yalnız kendi başlattığı gönderimi görür (başkasının firmaları sızmasın).
 */
export async function currentSendJob(prisma: PrismaClient, onlyOwnerId: number | null = null) {
  const job = await prisma.receivableSendJob.findFirst({
    where: onlyOwnerId !== null ? { createdById: onlyOwnerId } : {},
    orderBy: { id: "desc" },
    include: { createdBy: { select: { firstName: true, lastName: true } } },
  });
  return job ? serialize(job) : null;
}

/** Sunucu açılışında yarıda kalan işler */
export async function resumeSendJobs(prisma: PrismaClient) {
  const jobs = await prisma.receivableSendJob.findMany({ where: { status: "RUNNING" }, select: { id: true } });
  for (const job of jobs) {
    console.info(`[cari-borclar] toplu gönderim #${job.id} kaldığı yerden devam ediyor`);
    void runJob(prisma, job.id);
  }
}

async function runJob(prisma: PrismaClient, id: number) {
  if (running.has(id)) return;
  running.add(id);
  try {
    const job = await prisma.receivableSendJob.findUnique({ where: { id } });
    if (!job || job.status !== "RUNNING") return;
    if (!job.createdById) {
      await finish(prisma, id, "FAILED", "Gönderimi başlatan kullanıcı bulunamadı.");
      return;
    }
    const refs = job.firmRefs as string[];
    const units = job.units.length ? job.units : null;

    for (let i = job.cursor; i < refs.length; i++) {
      const state = await prisma.receivableSendJob.findUnique({ where: { id }, select: { stopRequested: true } });
      if (!state || state.stopRequested) {
        await finish(prisma, id, "STOPPED");
        return;
      }

      const results: JobResult[] = [];
      let sent = 0;
      let failed = 0;
      let skipped = 0;
      let limit = false;
      let blocked: string | null = null;
      try {
        const r = await sendReceivableMessages(prisma, [refs[i]], job.createdById, units);
        limit = r.skipped.some((s) => s.reason === DAILY_LIMIT_REASON);
        // Meta bütün gönderimi durdurdu (spam koruması, hesap kısıtlaması…): iş durur
        blocked = r.skipped.find((s) => s.reason.startsWith(SEND_BLOCKED_PREFIX))?.reason ?? null;
        sent = r.sent;
        failed = r.failed.length;
        skipped = limit ? 0 : r.skipped.length;
        for (const f of r.failed) results.push({ title: f.title, kind: "failed", text: f.error });
        if (!limit) for (const s of r.skipped) results.push({ title: s.title, kind: "skipped", text: s.reason });
      } catch (error) {
        failed = 1;
        results.push({ title: refs[i], kind: "failed", text: error instanceof Error ? error.message : "Bilinmeyen hata" });
      }

      if (blocked) {
        // Bu firma işlenmedi: cursor onda kalır; "Hepsine gönder" engel kalkınca yeniden başlatılır
        await finish(prisma, id, "FAILED", blocked.slice(0, 500));
        return;
      }
      if (limit) {
        // Bu firma işlenmedi: cursor onda kalır
        await finish(prisma, id, "LIMIT");
        return;
      }
      await prisma.$executeRaw`
        UPDATE "ReceivableSendJob"
        SET "cursor" = ${i + 1}, "sent" = "sent" + ${sent}, "failed" = "failed" + ${failed},
            "skipped" = "skipped" + ${skipped},
            "results" = CASE WHEN jsonb_array_length("results") >= ${MAX_RESULTS * 2}
                             THEN "results" ELSE "results" || ${JSON.stringify(results)}::jsonb END
        WHERE "id" = ${id}`;
    }
    await finish(prisma, id, "DONE");
  } catch (error) {
    console.error(`[cari-borclar] toplu gönderim #${id} hata:`, error);
    await finish(prisma, id, "FAILED", error instanceof Error ? error.message.slice(0, 500) : "Bilinmeyen hata").catch(
      () => undefined,
    );
  } finally {
    running.delete(id);
  }
}

async function finish(prisma: PrismaClient, id: number, status: "DONE" | "STOPPED" | "LIMIT" | "FAILED", error?: string) {
  const job = await prisma.receivableSendJob.update({
    where: { id },
    data: { status, finishedAt: new Date(), error: error ?? null },
  });
  console.info(
    `[cari-borclar] toplu gönderim #${id} ${status}: ${job.cursor}/${job.total} firma, ` +
      `${job.sent} mesaj, ${job.failed} hata, ${job.skipped} atlandı`,
  );
}
