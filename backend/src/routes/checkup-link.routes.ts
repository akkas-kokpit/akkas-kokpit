import { Router, type Request } from "express";
import { z } from "zod";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { checkupLinkService } from "../modules/checkup/checkup.module.js";
import { createCheckupSchema } from "../schemas/checkup.schema.js";
import { HTTP_STATUS } from "../utils/http-status.js";

// ---------------------------------------------------------------
// Personel: link oluşturma / listeleme / iptal (giriş gerekir)
// ---------------------------------------------------------------

export const checkupLinkRouter = Router();

checkupLinkRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("checkup:manage"),
);

const createLinkSchema = z.object({
  body: z.object({
    companyName: z
      .string()
      .trim()
      .max(200, "Firma adı en fazla 200 karakter olabilir.")
      .nullish()
      .transform((value) => value || null),
  }),
});

const linkIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz link numarası."),
  }),
});

checkupLinkRouter.get("/", async (req, res) => {
  res.json({ links: await checkupLinkService.list(req.user!.id) });
});

checkupLinkRouter.post("/", validate(createLinkSchema), async (req, res) => {
  const link = await checkupLinkService.create(
    req.user!.id,
    req.body.companyName,
  );
  res.status(HTTP_STATUS.CREATED).json({ link });
});

checkupLinkRouter.delete("/:id", validate(linkIdSchema), async (req, res) => {
  await checkupLinkService.revoke(Number(req.params.id), req.user!.id);
  res.json({ success: true });
});

// ---------------------------------------------------------------
// Müşteri: giriş YOK. Sadece geçerli link koduyla boş form gönderilir.
// Buraya kayıtlı bilgi döndüren bir uç eklemeyin.
// ---------------------------------------------------------------

export const publicCheckupFormRouter = Router();

/** Kod adreste değil başlıkta taşınır: sunucu kayıtlarına (log) düşmez */
const tokenOf = (req: Request) => req.get("X-Form-Token") ?? "";

publicCheckupFormRouter.get("/", async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(await checkupLinkService.open(tokenOf(req)));
});

publicCheckupFormRouter.post(
  "/",
  // Alan kontrolünden önce link kontrolü
  async (req, _res, next) => {
    await checkupLinkService.open(tokenOf(req));
    next();
  },
  validate(createCheckupSchema),
  async (req, res) => {
    await checkupLinkService.submit(tokenOf(req), req.body);
    res.status(HTTP_STATUS.CREATED).json({ success: true });
  },
);
