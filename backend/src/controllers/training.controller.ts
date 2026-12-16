import type { NextFunction, Request, Response } from "express";

import type { TrainingService } from "../services/training.service.js";
import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { auditFieldChanges, writeAudit } from "../utils/audit.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import type { TrainingFileKind } from "../utils/training-storage.js";

type IdParams = { id: string };
type FileParams = { id: string; kind: TrainingFileKind };

const viewerOf = (req: Request) => ({
  id: req.user!.id,
  permissions: req.user!.permissions,
});

/** Tarayıcı ölçtüğü süreyi metin olarak gönderir ("83.4") */
function parseDuration(value: unknown): number | null {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 && seconds < 24 * 60 * 60
    ? Math.round(seconds)
    : null;
}

const FILE_KIND_LABELS: Record<TrainingFileKind, string> = {
  video: "Video",
  guide: "Kılavuz (PDF)",
};

/** Kayıt geçmişinde gösterilen eğitim alanları */
const TOPIC_FIELD_LABELS = {
  title: "Başlık",
  description: "Açıklama",
  pageHref: "Sayfa",
  pagePermission: "Sayfa izni",
  category: "Kategori",
  showInPage: "Sayfada göster",
} as const;

const findTopicForAudit = (id: number) =>
  prisma.trainingTopic
    .findUnique({
      where: { id },
      select: {
        title: true,
        description: true,
        pageHref: true,
        pagePermission: true,
        category: true,
        showInPage: true,
      },
    })
    .catch(() => null);

/** "Başlık (sayfa: /izinler)" ya da "Başlık (kategori: Genel)" */
const topicLabel = (
  topic: { title: string; pageHref?: string | null; category?: string | null } | null,
  id: number,
) =>
  topic
    ? `${topic.title}${topic.pageHref ? ` (sayfa: ${topic.pageHref})` : topic.category ? ` (kategori: ${topic.category})` : ""}`
    : `#${id}`;

export class TrainingController {
  constructor(private readonly trainingService: TrainingService) {}

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const topics = await this.trainingService.listForViewer(viewerOf(req));
      res.status(HTTP_STATUS.OK).json({ topics });
    } catch (error) {
      next(error);
    }
  };

  listAll = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const topics = await this.trainingService.listAll(viewerOf(req));
      res.status(HTTP_STATUS.OK).json({ topics });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const topic = await this.trainingService.create(req.body, req.user!.id);

      await writeAudit({
        userId: req.user!.id,
        action: AuditAction.CREATE,
        module: AuditModule.TRAINING,
        entityId: topic.id,
        details: `Eğitim eklendi: ${topicLabel(await findTopicForAudit(topic.id), topic.id)}`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.CREATED).json({ topic });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const topicId = Number(req.params.id);
      const before = await findTopicForAudit(topicId);
      const topic = await this.trainingService.update(
        topicId,
        req.body,
        req.user!.id,
      );
      const after = await findTopicForAudit(topicId);

      const changes = auditFieldChanges(before, after, TOPIC_FIELD_LABELS);
      await writeAudit({
        userId: req.user!.id,
        action: AuditAction.UPDATE,
        module: AuditModule.TRAINING,
        entityId: topicId,
        details: `Eğitim düzenlendi: ${topicLabel(after, topicId)}${changes ? ` — ${changes}` : ""}`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ topic });
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const topicId = Number(req.params.id);
      const before = await findTopicForAudit(topicId);
      await this.trainingService.remove(topicId);

      await writeAudit({
        userId: req.user?.id ?? null,
        action: AuditAction.DELETE,
        module: AuditModule.TRAINING,
        entityId: topicId,
        details: `Eğitim silindi: ${topicLabel(before, topicId)}`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  reorder = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { pageHref, category, ids } = req.body;
      await this.trainingService.reorder(
        pageHref ? { pageHref } : { category },
        ids,
      );

      await writeAudit({
        userId: req.user?.id ?? null,
        action: AuditAction.UPDATE,
        module: AuditModule.TRAINING,
        details: `Eğitimlerin sırası değişti (${pageHref ? `sayfa: ${pageHref}` : `kategori: ${category}`})`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  setWatched = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const topicId = Number(req.params.id);
      const watched = req.body.watched === true;
      await this.trainingService.setWatched(viewerOf(req), topicId, watched);

      await writeAudit({
        userId: req.user!.id,
        action: AuditAction.UPDATE,
        module: AuditModule.TRAINING,
        entityId: topicId,
        details: `Eğitim ${watched ? "izlendi olarak işaretlendi" : "izlenmedi olarak geri alındı"}: ${topicLabel(await findTopicForAudit(topicId), topicId)}`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  uploadFile = async (
    req: Request<FileParams>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const topicId = Number(req.params.id);
      const topic = await this.trainingService.attachFile(
        topicId,
        req.params.kind,
        req.file!,
        req.params.kind === "video" ? parseDuration(req.body?.duration) : null,
        req.user!.id,
      );

      await writeAudit({
        userId: req.user!.id,
        action: AuditAction.CREATE,
        module: AuditModule.TRAINING,
        entityId: topicId,
        details: `Eğitime ${FILE_KIND_LABELS[req.params.kind] ?? req.params.kind} yüklendi: ${req.file?.originalname ?? "-"} (${topicLabel(await findTopicForAudit(topicId), topicId)})`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ topic });
    } catch (error) {
      next(error);
    }
  };

  deleteFile = async (
    req: Request<FileParams>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const topicId = Number(req.params.id);
      const topic = await this.trainingService.detachFile(
        topicId,
        req.params.kind,
        req.user!.id,
      );

      await writeAudit({
        userId: req.user!.id,
        action: AuditAction.DELETE,
        module: AuditModule.TRAINING,
        entityId: topicId,
        details: `Eğitimden ${FILE_KIND_LABELS[req.params.kind] ?? req.params.kind} silindi (${topicLabel(await findTopicForAudit(topicId), topicId)})`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ topic });
    } catch (error) {
      next(error);
    }
  };

  /** Dosyanın süreli bağlantısı: { path: "/trainings/files/<anahtar>" } */
  fileLink = async (
    req: Request<FileParams>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const token = await this.trainingService.fileToken(
        viewerOf(req),
        Number(req.params.id),
        req.params.kind,
      );
      res.status(HTTP_STATUS.OK).json({ path: `/trainings/files/${token}` });
    } catch (error) {
      next(error);
    }
  };

  /**
   * Dosyanın kendisi. Oturum başlığı gerekmez, bağlantıdaki anahtar yeterli.
   * sendFile parça parça okumayı (Range) destekler: video ileri sarılabilir.
   */
  serveFile = async (
    req: Request<{ token: string }>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const file = await this.trainingService.resolveFileToken(req.params.token);

      // ?indir=1: tarayıcı açmak yerine indirir (İndir düğmesi)
      const disposition = req.query.indir === "1" ? "attachment" : "inline";
      res.setHeader("Content-Type", file.mimeType);
      res.setHeader(
        "Content-Disposition",
        `${disposition}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      );
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");

      res.sendFile(file.path, (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  };
}
