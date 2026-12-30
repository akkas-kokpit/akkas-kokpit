import { createHash, randomBytes } from "node:crypto";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import type { CheckupInput } from "../types/checkup.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import type { CheckupService } from "./checkup.service.js";

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** Şu an kullanılabilir link: gönderilmemiş ve iptal edilmemiş (süre sınırı yok) */
const usable = (token: string) => ({
  tokenHash: hashToken(token),
  usedAt: null,
  revokedAt: null,
  createdBy: { isActive: true },
});

/**
 * Müşteriye gönderilen tek kullanımlık form linkleri. Link sadece boş form
 * göndermeye yarar; kayıtlı hiçbir bilgiyi okutmaz. Kodun kendisi saklanmaz,
 * sadece özeti (hash) saklanır; bu yüzden link sonradan tekrar gösterilemez.
 */
export class CheckupLinkService {
  constructor(private readonly checkupService: CheckupService) {}

  async create(userId: number, companyName: string | null) {
    const token = randomBytes(32).toString("base64url");
    const link = await prisma.checkupFormLink.create({
      data: {
        tokenHash: hashToken(token),
        companyName,
        createdById: userId,
      },
      select: { id: true },
    });
    return { ...link, token };
  }

  /** Kişinin kendi oluşturduğu son linkler */
  list(userId: number) {
    return prisma.checkupFormLink.findMany({
      where: { createdById: userId },
      select: {
        id: true,
        companyName: true,
        createdAt: true,
        usedAt: true,
        revokedAt: true,
        checkupId: true,
      },
      orderBy: { id: "desc" },
      take: 20,
    });
  }

  async revoke(id: number, userId: number): Promise<void> {
    const { count } = await prisma.checkupFormLink.updateMany({
      where: { id, createdById: userId, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      throw new AppError("Link bulunamadı ya da artık kullanılamıyor.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "FORM_LINK_NOT_FOUND",
      });
    }
  }

  /** Müşteri linki açınca: geçerli mi, firma adı dolu mu gelsin */
  async open(token: string): Promise<{ companyName: string | null }> {
    const link = await prisma.checkupFormLink.findFirst({
      where: usable(token),
      select: { companyName: true },
    });
    if (!link) throw this.invalidLink();
    return link;
  }

  async submit(token: string, payload: CheckupInput): Promise<number> {
    // Önce link "kullanıldı" yapılır: aynı anda iki gönderimden sadece biri geçer
    const { count } = await prisma.checkupFormLink.updateMany({
      where: usable(token),
      data: { usedAt: new Date() },
    });
    if (count === 0) throw this.invalidLink();

    const tokenHash = hashToken(token);
    try {
      const link = await prisma.checkupFormLink.findUniqueOrThrow({
        where: { tokenHash },
        select: { id: true, createdById: true },
      });
      const checkupId = await this.checkupService.createFromLink(
        payload,
        link.createdById,
        link.id,
      );
      await prisma.checkupFormLink.update({
        where: { tokenHash },
        data: { checkupId },
      });
      return checkupId;
    } catch (error) {
      // Kayıt oluşmadıysa müşteri aynı linkle tekrar deneyebilsin
      await prisma.checkupFormLink.updateMany({
        where: { tokenHash, checkupId: null },
        data: { usedAt: null },
      });
      throw error;
    }
  }

  private invalidLink(): AppError {
    return new AppError(
      "Bu link geçersiz, iptal edilmiş ya da form daha önce gönderilmiş.",
      { statusCode: HTTP_STATUS.NOT_FOUND, code: "FORM_LINK_INVALID" },
    );
  }
}
