import type { NextFunction, Request, Response } from "express";

import {
  bulkDeactivateOffersSchema,
  bulkReactivateOffersSchema,
  contractSchema,
  createAreaSchema,
  createOfferSchema,
  createTypeSchema,
  deactivateOfferSchema,
  emailOfferSchema,
  nextNumberSchema,
  offerExtraSchema,
  offerFileSchema,
  offerIdSchema,
  templateIdSchema,
  templateLabelSchema,
  updateAreaSchema,
  updateOfferSchema,
  updateTypeSchema,
  uploadTemplateSchema,
  whatsappOfferSchema,
} from "../schemas/offer.schema.js";
import type { OfferService, OfferViewer } from "../services/offer.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/** Oturumdaki kişi (authenticate sonrası her zaman vardır) */
function viewerOf(req: Request): OfferViewer {
  return { id: req.user!.id, permissions: req.user!.permissions };
}

function sendFile(
  res: Response,
  file: { buffer: Buffer; fileName: string; mimeType: string },
): void {
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  // Frontend farklı adresteyse (yerelde 3000 → 4001) başlığı okuyabilsin
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );
  res.status(HTTP_STATUS.OK).send(file.buffer);
}

type Handler = (req: Request, res: Response) => Promise<void>;

/** try/catch tekrarını önler */
const handle =
  (handler: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };

/**
 * Doğrulama ara katmanı (validate) isteği yalnızca kontrol eder; kırpılmış
 * ve varsayılanları doldurulmuş değerler burada şemadan yeniden alınır.
 */
export class OfferController {
  constructor(private readonly service: OfferService) {}

  list = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.list(viewerOf(req)));
  });

  options = handle(async (_req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.options());
  });

  visits = handle(async (req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.recentVisits(viewerOf(req)));
  });

  nextNumber = handle(async (req, res) => {
    const { query } = nextNumberSchema.parse({ query: req.query });
    res.status(HTTP_STATUS.OK).json(await this.service.nextNumber(query.areaId));
  });

  create = handle(async (req, res) => {
    const { body } = createOfferSchema.parse({ body: req.body });
    res.status(HTTP_STATUS.CREATED).json(await this.service.create(viewerOf(req), body));
  });

  get = handle(async (req, res) => {
    const { params } = offerIdSchema.parse({ params: req.params });
    res.status(HTTP_STATUS.OK).json(await this.service.get(viewerOf(req), params.id));
  });

  update = handle(async (req, res) => {
    const { params, body } = updateOfferSchema.parse({ params: req.params, body: req.body });
    res.status(HTTP_STATUS.OK).json(await this.service.update(viewerOf(req), params.id, body));
  });

  download = handle(async (req, res) => {
    const { params } = offerFileSchema.parse({ params: req.params });
    sendFile(
      res,
      await this.service.download(viewerOf(req), params.id, params.document, params.format),
    );
  });

  downloadExtra = handle(async (req, res) => {
    const { params } = offerExtraSchema.parse({ params: req.params });
    sendFile(
      res,
      await this.service.downloadExtra(viewerOf(req), params.id, params.templateId, params.format),
    );
  });

  email = handle(async (req, res) => {
    const { params, body } = emailOfferSchema.parse({ params: req.params, body: req.body });
    res.status(HTTP_STATUS.OK).json(await this.service.email(viewerOf(req), params.id, body));
  });

  whatsapp = handle(async (req, res) => {
    const { params, body } = whatsappOfferSchema.parse({ params: req.params, body: req.body });
    res.status(HTTP_STATUS.OK).json(await this.service.whatsapp(viewerOf(req), params.id, body));
  });

  deactivate = handle(async (req, res) => {
    const { params, body } = deactivateOfferSchema.parse({ params: req.params, body: req.body });
    res
      .status(HTTP_STATUS.OK)
      .json(await this.service.deactivate(viewerOf(req), params.id, body, req.ip));
  });

  deactivateMany = handle(async (req, res) => {
    const { body } = bulkDeactivateOffersSchema.parse({ body: req.body });
    res.status(HTTP_STATUS.OK).json(await this.service.deactivateMany(viewerOf(req), body, req.ip));
  });

  reactivateMany = handle(async (req, res) => {
    const { body } = bulkReactivateOffersSchema.parse({ body: req.body });
    res.status(HTTP_STATUS.OK).json(await this.service.reactivateMany(viewerOf(req), body.ids, req.ip));
  });

  reactivate = handle(async (req, res) => {
    const { params } = offerIdSchema.parse({ params: req.params });
    res.status(HTTP_STATUS.OK).json(await this.service.reactivate(viewerOf(req), params.id, req.ip));
  });

  saveContract = handle(async (req, res) => {
    const { params, body } = contractSchema.parse({ params: req.params, body: req.body });
    res.status(HTTP_STATUS.OK).json(await this.service.saveContract(viewerOf(req), params.id, body));
  });

  /* ---------- Teklif alanları ---------- */

  listAreas = handle(async (_req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.listAreas());
  });

  createArea = handle(async (req, res) => {
    const { body } = createAreaSchema.parse({ body: req.body });
    res.status(HTTP_STATUS.CREATED).json(await this.service.createArea(body));
  });

  updateArea = handle(async (req, res) => {
    const { params, body } = updateAreaSchema.parse({ params: req.params, body: req.body });
    res.status(HTTP_STATUS.OK).json(await this.service.updateArea(params.areaId, body));
  });

  createType = handle(async (req, res) => {
    const { params, body } = createTypeSchema.parse({ params: req.params, body: req.body });
    res.status(HTTP_STATUS.CREATED).json(await this.service.createType(params.areaId, body));
  });

  updateType = handle(async (req, res) => {
    const { params, body } = updateTypeSchema.parse({ params: req.params, body: req.body });
    res.status(HTTP_STATUS.OK).json(await this.service.updateType(params.typeId, body));
  });

  uploadTemplate = handle(async (req, res) => {
    const { params } = uploadTemplateSchema.parse({ params: req.params });
    // Dosya yüklendikten sonra formdaki ad okunur
    const { label } = templateLabelSchema.parse(req.body ?? {});
    res
      .status(HTTP_STATUS.CREATED)
      .json(
        await this.service.uploadTemplate(
          viewerOf(req),
          params.typeId,
          params.kind,
          req.file as Express.Multer.File,
          label || undefined,
        ),
      );
  });

  downloadTemplate = handle(async (req, res) => {
    const { params } = templateIdSchema.parse({ params: req.params });
    sendFile(res, await this.service.downloadTemplate(params.templateId));
  });
}
