import type { NextFunction, Request, Response } from "express";

import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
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
import { auditFieldChanges, auditJoin } from "../utils/audit.js";
import { auditFor, auditSafe } from "../utils/audit-request.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/** Oturumdaki kişi (authenticate sonrası her zaman vardır) */
function viewerOf(req: Request): OfferViewer {
  return { id: req.user!.id, permissions: req.user!.permissions };
}

/** İşlem kaydı (AuditLog): kayıt yazılamazsa kullanıcının işlemi bozulmaz */
const log = auditFor(AuditModule.OFFER);

type OfferDto = Awaited<ReturnType<OfferService["get"]>>["offer"];

/** Pasife alma kaydıyla aynı biçim: teklifin özeti ve ne yapıldığı */
function offerDetails(offer: OfferDto, event: string, extra: Record<string, string> = {}): string {
  return JSON.stringify({
    number: offer.number,
    customerName: offer.customerName,
    area: offer.area.name,
    type: offer.type.name,
    price: offer.price,
    totalPrice: offer.totalPrice,
    status: offer.status,
    createdBy: offer.createdBy.name,
    event,
    ...extra,
  });
}

/** KVKK: ilgili kişinin adı, telefonu ve e-postası yazılmaz, yalnız değiştiği yazılır */
const offerChanges = (before: OfferDto, after: OfferDto): string =>
  auditJoin(
    [
      auditFieldChanges<OfferDto>(
        before,
        after,
        {
          number: "Teklif no",
          customerName: "Firma",
          customerAddress: "Adres",
          contactName: "İlgili kişi",
          contactPhone: "Telefon",
          contactEmail: "E-posta",
          offerDate: "Teklif tarihi",
          price: "Fiyat",
          totalPrice: "Toplam",
        },
        ["customerAddress", "contactName", "contactPhone", "contactEmail"],
      ),
      JSON.stringify(before.details) !== JSON.stringify(after.details) && "Teklif ayrıntıları değişti",
    ],
    ", ",
  );

const DOCUMENT = { offer: "teklif", contract: "sözleşme" } as const;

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
    const result = await this.service.create(viewerOf(req), body);
    await log(req, AuditAction.CREATE, result.offer.id, () => offerDetails(result.offer, "Teklif oluşturuldu"));
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  get = handle(async (req, res) => {
    const { params } = offerIdSchema.parse({ params: req.params });
    res.status(HTTP_STATUS.OK).json(await this.service.get(viewerOf(req), params.id));
  });

  update = handle(async (req, res) => {
    const { params, body } = updateOfferSchema.parse({ params: req.params, body: req.body });
    const before = await auditSafe(() => this.service.get(viewerOf(req), params.id));
    const result = await this.service.update(viewerOf(req), params.id, body);
    await log(req, AuditAction.UPDATE, params.id, () => {
      const changes = before && offerChanges(before.offer, result.offer);
      return changes ? offerDetails(result.offer, "Teklif güncellendi", { changes }) : null;
    });
    res.status(HTTP_STATUS.OK).json(result);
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
    const result = await this.service.email(viewerOf(req), params.id, body);
    await log(req, AuditAction.UPDATE, params.id, () =>
      offerDetails(result.offer, "E-posta ile gönderildi", { document: DOCUMENT[body.document] }),
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  whatsapp = handle(async (req, res) => {
    const { params, body } = whatsappOfferSchema.parse({ params: req.params, body: req.body });
    const result = await this.service.whatsapp(viewerOf(req), params.id, body);
    await log(req, AuditAction.UPDATE, params.id, () =>
      offerDetails(result.offer, "WhatsApp'tan paylaşıldı", { document: DOCUMENT[body.document] }),
    );
    res.status(HTTP_STATUS.OK).json(result);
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
    const before = await auditSafe(() => this.service.get(viewerOf(req), params.id));
    const result = await this.service.saveContract(viewerOf(req), params.id, body);
    await log(req, AuditAction.UPDATE, params.id, () =>
      offerDetails(result.offer, before?.offer.contract ? "Sözleşme güncellendi" : "Sözleşme oluşturuldu"),
    );
    res.status(HTTP_STATUS.OK).json(result);
  });

  /* ---------- Teklif alanları ---------- */

  listAreas = handle(async (_req, res) => {
    res.status(HTTP_STATUS.OK).json(await this.service.listAreas());
  });

  createArea = handle(async (req, res) => {
    const { body } = createAreaSchema.parse({ body: req.body });
    const result = await this.service.createArea(body);
    await log(req, AuditAction.CREATE, null, `Teklif alanı eklendi: ${body.name} (${body.code})`);
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  updateArea = handle(async (req, res) => {
    const { params, body } = updateAreaSchema.parse({ params: req.params, body: req.body });
    const read = () => prisma.offerArea.findUnique({ where: { id: params.areaId } });
    const before = await auditSafe(read);
    const result = await this.service.updateArea(params.areaId, body);
    await log(req, AuditAction.UPDATE, null, async () => {
      const changes = auditFieldChanges(before, await read(), {
        name: "Ad",
        code: "Kod",
        startNumber: "Başlangıç no",
        isActive: "Aktif",
      });
      return changes && `Teklif alanı güncellendi: ${body.name ?? before?.name} — ${changes}`;
    });
    res.status(HTTP_STATUS.OK).json(result);
  });

  createType = handle(async (req, res) => {
    const { params, body } = createTypeSchema.parse({ params: req.params, body: req.body });
    const result = await this.service.createType(params.areaId, body);
    await log(req, AuditAction.CREATE, null, `Teklif türü eklendi: ${body.name}`);
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  updateType = handle(async (req, res) => {
    const { params, body } = updateTypeSchema.parse({ params: req.params, body: req.body });
    const read = async () => {
      const type = await prisma.offerType.findUnique({ where: { id: params.typeId } });
      return type && { ...type, priceUnit: type.priceUnit === "MONTHLY" ? "Aylık" : "Tek seferlik" };
    };
    const before = await auditSafe(read);
    const result = await this.service.updateType(params.typeId, body);
    await log(req, AuditAction.UPDATE, null, async () => {
      const changes = auditFieldChanges(before, await read(), { name: "Ad", priceUnit: "Fiyat birimi", isActive: "Aktif" });
      return changes && `Teklif türü güncellendi: ${body.name ?? before?.name} — ${changes}`;
    });
    res.status(HTTP_STATUS.OK).json(result);
  });

  uploadTemplate = handle(async (req, res) => {
    const { params } = uploadTemplateSchema.parse({ params: req.params });
    // Dosya yüklendikten sonra formdaki ad okunur
    const { label } = templateLabelSchema.parse(req.body ?? {});
    const result = await this.service.uploadTemplate(
      viewerOf(req),
      params.typeId,
      params.kind,
      req.file as Express.Multer.File,
      label || undefined,
    );
    await log(req, AuditAction.CREATE, null, async () => {
      const type = await prisma.offerType.findUnique({ where: { id: params.typeId }, select: { name: true } });
      return `Teklif şablonu yüklendi: ${type?.name ?? `#${params.typeId}`}${label ? `, ${label}` : ""}`;
    });
    res.status(HTTP_STATUS.CREATED).json(result);
  });

  downloadTemplate = handle(async (req, res) => {
    const { params } = templateIdSchema.parse({ params: req.params });
    sendFile(res, await this.service.downloadTemplate(params.templateId));
  });
}
