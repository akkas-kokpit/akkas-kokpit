import type { z } from "zod";

import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import {
  Prisma,
  type OfferContractKind,
  type OfferEventType,
  type OfferTemplateKind,
} from "../generated/prisma/client.js";
import type {
  contractSchema,
  createAreaSchema,
  createOfferSchema,
  bulkDeactivateOffersSchema,
  createTypeSchema,
  deactivateOfferSchema,
  emailOfferSchema,
  updateAreaSchema,
  updateOfferSchema,
  updateTypeSchema,
  whatsappOfferSchema,
} from "../schemas/offer.schema.js";
import {
  convertDocxBufferToPdf,
  PdfConverterMissingError,
  safeFileBaseName,
} from "../utils/checkup-report/storage.js";
import { resolveCustomer } from "./customer-registry.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { fromDateOnly, todayInIstanbul, toDateOnly } from "../utils/istanbul-date.js";
import { cleanFileName } from "../utils/report-storage.js";
import { fillDocx, findTags } from "../utils/offer/docx-fill.js";
import {
  computeTotal,
  detailFieldsOf,
  detailValues,
  HAZARD_CLASSES,
  hasPerPersonPricing,
  normalizeDetails,
  priceTableValues,
  priceText,
  PRICE_TEXT_TAG,
  usesPricingText,
  type DetailsInput,
  type OfferDetails,
} from "../utils/offer/fields.js";
import {
  amountInWords,
  formatAmount,
  formatDotDate,
  formatSlashDate,
} from "../utils/offer/format.js";
import {
  DOCX_MIME,
  PDF_MIME,
  readOfferFile,
  removeOfferFile,
  saveOfferFile,
} from "../utils/offer/storage.js";

export type OfferViewer = { id: number; permissions: Permission[] };

type CreateOfferInput = z.infer<typeof createOfferSchema>["body"];
type UpdateOfferInput = z.infer<typeof updateOfferSchema>["body"];
type EmailInput = z.infer<typeof emailOfferSchema>["body"];
type WhatsappInput = z.infer<typeof whatsappOfferSchema>["body"];
type ContractInput = z.infer<typeof contractSchema>["body"];
type DeactivateInput = z.infer<typeof deactivateOfferSchema>["body"];
type BulkDeactivateInput = z.infer<typeof bulkDeactivateOffersSchema>["body"];
type CreateAreaInput = z.infer<typeof createAreaSchema>["body"];
type UpdateAreaInput = z.infer<typeof updateAreaSchema>["body"];
type CreateTypeInput = z.infer<typeof createTypeSchema>["body"];
type UpdateTypeInput = z.infer<typeof updateTypeSchema>["body"];

export type OfferDocument = "offer" | "contract";

/**
 * Teklif türünün adı, seçilen ödeme dönemine göre: "ProKVK Aylık Üyelik"
 * türünde "Yıllık" seçildiyse "ProKVK Yıllık Üyelik". Adda dönem yoksa
 * dönem sona parantezle eklenir.
 */
export function typeNameWithPeriod(name: string, period: string | null | undefined): string {
  if (!period) return name;
  if (/(^|\s)(Aylık|Yıllık)(\s|$)/.test(name)) return name.replace(/(^|\s)(Aylık|Yıllık)(?=\s|$)/, `$1${period}`);
  return `${name} (${period})`;
}

/** Şablonlarda kullanılabilen etiketler ve açıklamaları (yönetim ekranında listelenir) */
export const TEMPLATE_TAGS: { tag: string; label: string; example: string; contractOnly?: boolean }[] = [
  { tag: "teklif_no", label: "Teklif no", example: "2026KVK10000" },
  { tag: "musteri_unvani", label: "Müşteri unvanı", example: "ÖRNEK SANAYİ A.Ş." },
  { tag: "teklif_tarihi", label: "Teklif tarihi", example: "18/11/2026" },
  { tag: "teklif_tarihi_nokta", label: "Teklif tarihi (noktalı)", example: "18.11.2026" },
  { tag: "fiyat", label: "Fiyat", example: "5.000" },
  { tag: "fiyat_yaziyla", label: "Fiyatın yazıyla hali", example: "BEŞBİN" },
  { tag: "musteri_adresi", label: "Müşteri adresi", example: "ATATÜRK MAH. … İSTANBUL" },
  { tag: "sozlesme_tarihi", label: "Sözleşme tarihi", example: "18/11/2026", contractOnly: true },
  { tag: "sozlesme_tarihi_nokta", label: "Sözleşme tarihi (noktalı)", example: "18.11.2026", contractOnly: true },
  { tag: "odeme_donemi", label: "Ödeme dönemi: Aylık / Yıllık (formda sorulur)", example: "Aylık" },
  { tag: "tehlike_sinifi", label: "Tehlike sınıfı (formda sorulur)", example: "ÇOK TEHLİKELİ" },
  { tag: "calisan_sayisi", label: "Çalışan sayısı (formda sorulur)", example: "10" },
  { tag: "kisi_araligi", label: "Kişi aralığı (formda sorulur)", example: "1-5" },
  { tag: "ilave_kisi_fiyati", label: "İlave kişi başı fiyat (formda sorulur)", example: "200" },
  { tag: "toplam_fiyat", label: "Toplam fiyat (hesaplanır)", example: "2.000" },
  {
    tag: PRICE_TEXT_TAG,
    label: "Ücret ifadesi: kişi aralığı ya da kişi başı (formda seçilir)",
    example: "1-10 KİŞİ ARASI 2.000 TL + KDV İLAVE KİŞİ BAŞI 200 TL + KDV",
  },
  { tag: "fiyat_kapsami", label: "Fiyat kapsamı: kişi aralığı ya da kişi başı (tablo için)", example: "1-10 KİŞİ" },
  { tag: "ilave_kisi_metni", label: "İlave kişi başı fiyat; kişi başında \"-\" (tablo için)", example: "200 TL" },
  { tag: "kisi_sayisi_metni", label: "Bütçe tablosu: Kişi Sayısı (kişi başında boş)", example: "Kişi Sayısı:  1-3" },
  { tag: "fiyat_etiketi", label: "Bütçe tablosu: TOPLAM: ya da KİŞİ BAŞI:", example: "TOPLAM:" },
  { tag: "fiyat_metni", label: "Bütçe tablosu: fiyat", example: "1.650 TL + KDV" },
  {
    tag: "ilave_etiketi",
    label: "Bütçe tablosu: İLAVE KİŞİ BAŞI: (kişi başında bu satır belgeden çıkar)",
    example: "İLAVE KİŞİ BAŞI:",
  },
  { tag: "ilave_metni", label: "Bütçe tablosu: ilave kişi başı fiyat", example: "550 TL + KDV" },
  { tag: "aralik_satiri", label: "Görünmez: kişi aralığında kalan satırı işaretler", example: "" },
  { tag: "kisi_basi_satiri", label: "Görünmez: kişi başında kalan satırı işaretler", example: "" },
];

/** Şablon türüne göre olmazsa olmaz etiketler (yüklemede eksikse uyarı verilir) */
const REQUIRED_TAGS: Record<OfferTemplateKind, string[]> = {
  OFFER: ["musteri_unvani", "fiyat"],
  CONTRACT_NEW: ["musteri_unvani", "musteri_adresi", "fiyat"],
  CONTRACT_EXISTING: ["musteri_unvani", "musteri_adresi", "fiyat"],
  EXTRA: [],
};

/** İlk yüklemede sözleşme seçeneklerinin adı (sonra şablondaki ad kullanılır) */
const DEFAULT_LABELS: Partial<Record<OfferTemplateKind, string>> = {
  CONTRACT_NEW: "Yeni firma",
  CONTRACT_EXISTING: "Mevcut firma",
};

const CONTRACT_TEMPLATE: Record<OfferContractKind, OfferTemplateKind> = {
  NEW_CUSTOMER: "CONTRACT_NEW",
  EXISTING_CUSTOMER: "CONTRACT_EXISTING",
};

const personSelect = { select: { id: true, firstName: true, lastName: true, email: true } } as const;

const offerInclude = {
  area: { select: { id: true, name: true, code: true } },
  type: { select: { id: true, name: true } },
  template: { select: { id: true, fileName: true, tags: true } },
  createdBy: personSelect,
  deactivatedBy: personSelect,
  salesVisit: {
    select: {
      id: true,
      date: true,
      firmName: true,
      address: true,
      contactName: true,
      email: true,
      phone: true,
    },
  },
  contract: {
    include: { createdBy: personSelect, template: { select: { fileName: true, label: true } } },
  },
  events: {
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { actor: personSelect },
  },
} satisfies Prisma.OfferInclude;

type OfferRow = Prisma.OfferGetPayload<{ include: typeof offerInclude }>;

const fullName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`.trim();

function notFound(message = "Teklif bulunamadı."): AppError {
  return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code: "NOT_FOUND" });
}

function invalid(message: string, code = "INVALID_INPUT", field?: string): AppError {
  return new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code,
    errors: field ? [{ field, message }] : undefined,
  });
}

const TURKISH_ASCII: Record<string, string> = {
  ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U",
};

/** "SÖZLEŞME ŞİRKET" → "SOZLESME SIRKET"; kalan özel harflerin işaretleri atılır */
function asciiFileName(name: string): string {
  return name
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (ch) => TURKISH_ASCII[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "");
}

function canViewAll(viewer: OfferViewer): boolean {
  return viewer.permissions.includes("offers:view-all");
}

/**
 * Pasife alma / aktif yapma hakkı. Sözleşmesi yapılmış teklif pasife alınmaz.
 * Kendi hazırladığı, henüz gönderilmemiş teklifte hazırlayan; gönderilmiş ya da
 * başkasının teklifinde sadece "Teklifleri pasife al" (offers:deactivate) izni olan.
 */
function canToggleActive(
  viewer: OfferViewer,
  offer: { status: string; createdById: number },
): boolean {
  if (offer.status === "CONTRACTED") return false;
  if (viewer.permissions.includes("offers:deactivate")) return true;
  return offer.status === "PREPARED" && offer.createdById === viewer.id;
}

/** Pasif teklifte değişiklik, gönderim ve sözleşme yapılamaz */
function assertActive(offer: { deactivatedAt: Date | null }): void {
  if (offer.deactivatedAt) {
    throw invalid(
      "Bu teklif pasif. İşlem yapmak için önce teklifi aktif yapın.",
      "OFFER_INACTIVE",
    );
  }
}

/** Prisma benzersizlik hatası mı (aynı anda aynı numara vb.) */
function isUniqueError(error: unknown): boolean {
  return (error as { code?: string })?.code === "P2002";
}

export class OfferService {
  /* =========================================================
   * Liste, seçenekler
   * ========================================================= */

  async list(viewer: OfferViewer) {
    const all = canViewAll(viewer);
    const rows = await prisma.offer.findMany({
      where: all ? {} : { createdById: viewer.id },
      orderBy: [{ offerDate: "desc" }, { id: "desc" }],
      include: {
        area: { select: { name: true } },
        type: { select: { name: true } },
        createdBy: personSelect,
        template: { select: { tags: true } },
        contract: { select: { kind: true, template: { select: { label: true } } } },
      },
    });

    return {
      canViewAll: all,
      canManageAreas: viewer.permissions.includes("offers:manage-areas"),
      /** Listede seçip çoklu pasife alma / aktif yapma: "Teklifleri pasife al" izni */
      canBulkToggle: viewer.permissions.includes("offers:deactivate"),
      offers: rows.map((row) => ({
        id: row.id,
        number: row.number,
        // Teklif no belgede yazmıyorsa (OSGB) listede de gösterilmez
        usesNumber: row.template.tags.includes("teklif_no"),
        areaName: row.area.name,
        typeName: row.type.name,
        customerName: row.customerName,
        contactName: row.contactName,
        contactPhone: row.contactPhone,
        contactEmail: row.contactEmail,
        price: row.price,
        totalPrice: row.totalPrice,
        priceUnit: row.priceUnit,
        // ProKVK: aylık ya da yıllık (teklifte seçilir)
        paymentPeriod: (row.details as OfferDetails | null)?.odeme_donemi ?? null,
        offerDate: fromDateOnly(row.offerDate),
        status: row.status,
        contractKind: row.contract?.kind ?? null,
        contractLabel: row.contract ? (row.contract.template.label ?? "Sözleşme") : null,
        createdBy: { id: row.createdBy.id, name: fullName(row.createdBy) },
        createdAt: row.createdAt.toISOString(),
        /** Pasif teklifler listede ayrı süzgeçle gösterilir */
        isActive: row.deactivatedAt === null,
        canToggleActive: canToggleActive(viewer, row),
      })),
    };
  }

  /** Yeni teklif ekranı: kullanılabilir alanlar ve türler (teklif şablonu olanlar) */
  async options() {
    const areas = await prisma.offerArea.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        types: {
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          include: {
            templates: {
              select: { kind: true, tags: true },
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            },
          },
        },
      },
    });

    return {
      today: todayInIstanbul(),
      hazardClasses: HAZARD_CLASSES,
      areas: areas
        .map((area) => ({
          id: area.id,
          name: area.name,
          code: area.code,
          types: area.types
            .filter((type) => type.templates.some((t) => t.kind === "OFFER"))
            .map((type) => {
              // En son yüklenen teklif şablonu geçerli
              const tags = type.templates.find((t) => t.kind === "OFFER")?.tags ?? [];
              return {
                id: type.id,
                name: type.name,
                priceUnit: type.priceUnit,
                hasContract: type.templates.some((t) => t.kind.startsWith("CONTRACT")),
                fields: detailFieldsOf(tags),
                perPersonPricing: hasPerPersonPricing(tags),
                // Teklif no belgede yazmıyorsa formda sorulmaz (OSGB); Kokpit yine numara verir
                usesNumber: tags.includes("teklif_no"),
              };
            }),
        }))
        .filter((area) => area.types.length > 0),
    };
  }

  /** Kişinin son ziyaretleri (teklifi bir ziyaretle ilişkilendirmek için) */
  async recentVisits(viewer: OfferViewer) {
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 120);

    const visits = await prisma.salesVisit.findMany({
      where: { repId: viewer.id, date: { gte: toDateOnly(since.toISOString().slice(0, 10)) } },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: 60,
      select: {
        id: true,
        date: true,
        firmName: true,
        address: true,
        contactName: true,
        email: true,
        phone: true,
      },
    });

    return {
      visits: visits.map((visit) => ({ ...visit, date: fromDateOnly(visit.date) })),
    };
  }

  /* =========================================================
   * Teklif numarası
   * ========================================================= */

  private yearPrefix(code: string): string {
    return `${todayInIstanbul().slice(0, 4)}${code}`;
  }

  /** Sıradaki kullanılmamış numara (ekranda öneri; sırayı ilerletmez) */
  async nextNumber(areaId: number) {
    const area = await prisma.offerArea.findUnique({ where: { id: areaId } });
    if (!area) throw notFound("Teklif alanı bulunamadı.");

    const prefix = this.yearPrefix(area.code);
    const used = new Set(
      (
        await prisma.offer.findMany({
          where: { number: { startsWith: prefix } },
          select: { number: true },
        })
      ).map((row) => row.number),
    );

    let sequence = area.nextNumber;
    while (used.has(`${prefix}${sequence}`)) sequence++;
    return { number: `${prefix}${sequence}` };
  }

  /**
   * Sıradaki numarayı ayırır. Alan satırı güncellenirken kilitlendiği için
   * aynı anda teklif oluşturan iki kişi aynı numarayı alamaz. Elle girilip
   * kullanılmış numaralar atlanır.
   */
  private async allocateNumber(tx: Prisma.TransactionClient, areaId: number): Promise<string> {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const area = await tx.offerArea.update({
        where: { id: areaId },
        data: { nextNumber: { increment: 1 } },
        select: { code: true, nextNumber: true },
      });
      const number = `${this.yearPrefix(area.code)}${area.nextNumber - 1}`;
      const taken = await tx.offer.findUnique({ where: { number }, select: { id: true } });
      if (!taken) return number;
    }
    throw new Error("Boş teklif numarası bulunamadı.");
  }

  private async assertNumberFree(number: string, exceptOfferId?: number): Promise<void> {
    const existing = await prisma.offer.findFirst({
      where: {
        number: { equals: number, mode: "insensitive" },
        ...(exceptOfferId ? { id: { not: exceptOfferId } } : {}),
      },
      select: { number: true, customerName: true },
    });
    if (existing) {
      throw new AppError(
        `Bu numara ${existing.number} numaralı teklifte (${existing.customerName}) kullanılmış.`,
        {
          statusCode: HTTP_STATUS.CONFLICT,
          code: "OFFER_NUMBER_TAKEN",
          errors: [{ field: "body.number", message: "Bu numara kullanılmış." }],
        },
      );
    }
  }

  /* =========================================================
   * Belge oluşturma
   * ========================================================= */

  private offerValues(offer: {
    number: string;
    customerName: string;
    customerAddress: string | null;
    offerDate: Date;
    price: number;
    details?: OfferDetails | null;
    totalPrice?: number | null;
  }): Record<string, string> {
    return {
      ...detailValues(offer.details ?? null, offer.totalPrice ?? null),
      teklif_no: offer.number,
      musteri_unvani: offer.customerName,
      musteri_adresi: offer.customerAddress ?? "",
      teklif_tarihi: formatSlashDate(offer.offerDate),
      teklif_tarihi_nokta: formatDotDate(offer.offerDate),
      fiyat: formatAmount(offer.price),
      fiyat_yaziyla: amountInWords(offer.price),
      [PRICE_TEXT_TAG]: priceText(offer.details ?? null, offer.price),
      ...priceTableValues(offer.details ?? null, offer.price),
    };
  }

  private async buildDocx(templateStoredName: string, values: Record<string, string>) {
    let template: Buffer;
    try {
      template = await readOfferFile(templateStoredName);
    } catch {
      throw new AppError("Şablon dosyası bulunamadı. Teklif alanları ekranından şablonu yeniden yükleyin.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "TEMPLATE_MISSING",
      });
    }
    return saveOfferFile(await fillDocx(template, values), "docx");
  }

  /** Şablonun istediği ek bilgileri doğrular; eksik varsa alan hatalarıyla durdurur */
  private checkDetails(tags: string[], input: DetailsInput | undefined) {
    const { details, errors } = normalizeDetails(tags, input);
    if (errors.length > 0) {
      throw new AppError(errors[0].message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "VALIDATION_ERROR",
        errors: errors.map((error) => ({ field: `body.${error.field}`, message: error.message })),
      });
    }
    return details;
  }

  private async latestTemplate(typeId: number, kind: OfferTemplateKind) {
    return prisma.offerTemplate.findFirst({
      where: { typeId, kind },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  /* =========================================================
   * Teklif oluşturma / güncelleme / görüntüleme
   * ========================================================= */

  private async checkVisit(viewer: OfferViewer, salesVisitId: number | null): Promise<void> {
    if (!salesVisitId) return;
    const visit = await prisma.salesVisit.findUnique({
      where: { id: salesVisitId },
      select: { repId: true },
    });
    if (!visit || (visit.repId !== viewer.id && !canViewAll(viewer))) {
      throw invalid("Seçilen ziyaret bulunamadı.", "VISIT_NOT_FOUND", "body.salesVisitId");
    }
  }

  async create(viewer: OfferViewer, input: CreateOfferInput) {
    const type = await prisma.offerType.findUnique({
      where: { id: input.typeId },
      include: { area: true },
    });
    if (!type || !type.isActive || !type.area.isActive) {
      throw invalid("Teklif türü bulunamadı.", "TYPE_NOT_FOUND", "body.typeId");
    }

    const template = await this.latestTemplate(type.id, "OFFER");
    if (!template) {
      throw invalid("Bu teklif türünün şablonu yüklenmemiş.", "TEMPLATE_MISSING", "body.typeId");
    }

    const details = this.checkDetails(template.tags, input.details);
    const totalPrice = computeTotal(input.price, details);
    await this.checkVisit(viewer, input.salesVisitId);
    if (input.number) await this.assertNumberFree(input.number);

    // Firma kaydına bağla; listede olmayan firma yeni kullanıcı firması olur
    const { customerId } = await resolveCustomer(prisma, {
      firm: { customerId: input.customerId, name: input.customerName, address: input.customerAddress },
      userId: viewer.id,
      permissions: viewer.permissions,
    });

    const offerDate = toDateOnly(input.offerDate);
    let docxStoredName: string | null = null;

    try {
      const offer = await prisma.$transaction(async (tx) => {
        const number = input.number ?? (await this.allocateNumber(tx, type.areaId));
        docxStoredName = await this.buildDocx(
          template.storedName,
          this.offerValues({ ...input, number, offerDate, details, totalPrice }),
        );

        const created = await tx.offer.create({
          data: {
            number,
            areaId: type.areaId,
            typeId: type.id,
            templateId: template.id,
            customerId,
            customerName: input.customerName,
            customerAddress: input.customerAddress,
            contactName: input.contactName,
            contactPhone: input.contactPhone,
            contactEmail: input.contactEmail,
            offerDate,
            price: input.price,
            totalPrice,
            details: details ?? undefined,
            priceUnit: type.priceUnit,
            salesVisitId: input.salesVisitId,
            docxStoredName,
            createdById: viewer.id,
          },
        });
        await tx.offerEvent.create({
          data: { offerId: created.id, actorId: viewer.id, type: "CREATED" },
        });
        return created;
      });

      return this.get(viewer, offer.id);
    } catch (error) {
      await removeOfferFile(docxStoredName);
      if (isUniqueError(error)) {
        throw new AppError("Bu teklif numarası az önce kullanıldı. Tekrar deneyin.", {
          statusCode: HTTP_STATUS.CONFLICT,
          code: "OFFER_NUMBER_TAKEN",
        });
      }
      throw error;
    }
  }

  private async findAccessible(viewer: OfferViewer, id: number) {
    const offer = await prisma.offer.findUnique({ where: { id }, include: offerInclude });
    if (!offer || (offer.createdById !== viewer.id && !canViewAll(viewer))) throw notFound();
    return offer;
  }

  /** Bu teklif türünün sözleşme seçenekleri ve ek belgeleri (her biri için en son şablon) */
  private async typeDocuments(typeId: number) {
    const templates = await prisma.offerTemplate.findMany({
      where: { typeId, kind: { in: ["CONTRACT_NEW", "CONTRACT_EXISTING", "EXTRA"] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, kind: true, label: true, tags: true },
    });

    const contractOptions = (["NEW_CUSTOMER", "EXISTING_CUSTOMER"] as const)
      .map((kind) => {
        const template = templates.find((t) => t.kind === CONTRACT_TEMPLATE[kind]);
        return template
          ? {
              kind,
              label: template.label ?? DEFAULT_LABELS[template.kind] ?? "Sözleşme",
              fields: detailFieldsOf(template.tags).filter(
                (tag) => tag === "kisi_araligi" || tag === "ilave_kisi_fiyati",
              ),
            }
          : null;
      })
      .filter((option) => option !== null);

    // Ek belgeler: aynı addaki şablonlardan en sonuncusu
    const seen = new Set<string>();
    const extras = templates
      .filter((t) => t.kind === "EXTRA")
      .filter((t) => {
        const key = t.label ?? String(t.id);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((t) => ({ templateId: t.id, label: t.label ?? "Ek belge" }));

    return { contractOptions, extras };
  }

  private async serialize(viewer: OfferViewer, offer: OfferRow) {
    const documents = await this.typeDocuments(offer.typeId);
    const extras = documents.extras;
    // Kişi başı fiyatlı teklifte sözleşmede kişi aralığı ve ilave fiyat sorulmaz
    const unitPricing = (offer.details as OfferDetails | null)?.pricing === "unit";
    const contractOptions = documents.contractOptions.map((option) =>
      unitPricing ? { ...option, fields: [] } : option,
    );

    return {
      id: offer.id,
      number: offer.number,
      area: offer.area,
      type: offer.type,
      templateFileName: offer.template.fileName,
      customerId: offer.customerId,
      customerName: offer.customerName,
      customerAddress: offer.customerAddress,
      contactName: offer.contactName,
      contactPhone: offer.contactPhone,
      contactEmail: offer.contactEmail,
      offerDate: fromDateOnly(offer.offerDate),
      price: offer.price,
      totalPrice: offer.totalPrice,
      details: (offer.details as OfferDetails | null) ?? null,
      fields: detailFieldsOf(offer.template.tags),
      perPersonPricing: hasPerPersonPricing(offer.template.tags),
      usesNumber: offer.template.tags.includes("teklif_no"),
      priceUnit: offer.priceUnit,
      status: offer.status,
      createdBy: { id: offer.createdBy.id, name: fullName(offer.createdBy) },
      createdAt: offer.createdAt.toISOString(),
      salesVisit: offer.salesVisit
        ? { ...offer.salesVisit, date: fromDateOnly(offer.salesVisit.date) }
        : null,
      contract: offer.contract
        ? {
            kind: offer.contract.kind,
            label: offer.contract.template.label ?? "Sözleşme",
            details: (offer.contract.details as OfferDetails | null) ?? null,
            customerName: offer.contract.customerName,
            customerAddress: offer.contract.customerAddress,
            price: offer.contract.price,
            contractDate: fromDateOnly(offer.contract.contractDate),
            templateFileName: offer.contract.template.fileName,
            createdBy: fullName(offer.contract.createdBy),
            updatedAt: offer.contract.updatedAt.toISOString(),
          }
        : null,
      contractOptions,
      extras,
      /** Sözleşme yapıldıktan sonra ve pasifken teklif değiştirilmez */
      canEdit: offer.status !== "CONTRACTED" && offer.deactivatedAt === null,
      isActive: offer.deactivatedAt === null,
      deactivation: offer.deactivatedAt
        ? {
            at: offer.deactivatedAt.toISOString(),
            by: offer.deactivatedBy ? fullName(offer.deactivatedBy) : null,
            reason: offer.deactivationReason,
          }
        : null,
      canDeactivate: offer.deactivatedAt === null && canToggleActive(viewer, offer),
      canReactivate: offer.deactivatedAt !== null && canToggleActive(viewer, offer),
      events: offer.events.map((event) => ({
        id: event.id,
        type: event.type,
        document: event.document,
        detail: event.detail,
        actor: event.actor ? fullName(event.actor) : null,
        createdAt: event.createdAt.toISOString(),
      })),
    };
  }

  async get(viewer: OfferViewer, id: number) {
    return { offer: await this.serialize(viewer, await this.findAccessible(viewer, id)) };
  }

  async update(viewer: OfferViewer, id: number, input: UpdateOfferInput) {
    const offer = await this.findAccessible(viewer, id);
    assertActive(offer);
    if (offer.status === "CONTRACTED") {
      throw invalid("Sözleşmesi yapılmış teklif değiştirilemez.", "OFFER_LOCKED");
    }

    const number = input.number ?? offer.number;
    if (number !== offer.number) await this.assertNumberFree(number, offer.id);
    await this.checkVisit(viewer, input.salesVisitId);

    // Firma adı değişmediyse mevcut bağlantı korunur
    const { customerId } = await resolveCustomer(prisma, {
      firm: { customerId: input.customerId, name: input.customerName, address: input.customerAddress },
      userId: viewer.id,
      permissions: viewer.permissions,
      existing: { customerId: offer.customerId, customerLink: null, name: offer.customerName },
    });

    const offerDate = toDateOnly(input.offerDate);
    const template = await prisma.offerTemplate.findUniqueOrThrow({ where: { id: offer.templateId } });
    const details = this.checkDetails(template.tags, input.details);
    const totalPrice = computeTotal(input.price, details);
    const docxStoredName = await this.buildDocx(
      template.storedName,
      this.offerValues({ ...input, number, offerDate, details, totalPrice }),
    );

    try {
      await prisma.$transaction([
        prisma.offer.update({
          where: { id },
          data: {
            number,
            customerId,
            customerName: input.customerName,
            customerAddress: input.customerAddress,
            contactName: input.contactName,
            contactPhone: input.contactPhone,
            contactEmail: input.contactEmail,
            offerDate,
            price: input.price,
            totalPrice,
            details: details ?? Prisma.DbNull,
            salesVisitId: input.salesVisitId,
            docxStoredName,
            pdfStoredName: null,
          },
        }),
        prisma.offerEvent.create({ data: { offerId: id, actorId: viewer.id, type: "UPDATED" } }),
      ]);
    } catch (error) {
      await removeOfferFile(docxStoredName);
      if (isUniqueError(error)) await this.assertNumberFree(number, offer.id);
      throw error;
    }

    await removeOfferFile(offer.docxStoredName);
    await removeOfferFile(offer.pdfStoredName);
    return this.get(viewer, id);
  }

  /* =========================================================
   * Pasife alma / aktif yapma (teklif silinmez)
   * ========================================================= */

  private assertCanToggle(viewer: OfferViewer, offer: OfferRow): void {
    if (offer.status === "CONTRACTED") {
      throw invalid("Sözleşmesi yapılmış teklif pasife alınamaz.", "OFFER_LOCKED");
    }
    if (!canToggleActive(viewer, offer)) {
      throw new AppError(
        "Bu işlem için yetkiniz yok. Gönderilmiş ya da başkasına ait teklifleri sadece yetkili kişiler pasife alabilir.",
        { statusCode: HTTP_STATUS.FORBIDDEN, code: "FORBIDDEN" },
      );
    }
  }

  /** İşlem kaydına (AuditLog) yazılan teklif özeti */
  private auditDetails(
    offer: {
      number: string;
      customerName: string;
      area: { name: string };
      type: { name: string };
      price: number;
      totalPrice: number | null;
      status: string;
      createdBy: { firstName: string; lastName: string };
    },
    extra: Record<string, string | null>,
  ): string {
    return JSON.stringify({
      number: offer.number,
      customerName: offer.customerName,
      area: offer.area.name,
      type: offer.type.name,
      price: offer.price,
      totalPrice: offer.totalPrice,
      status: offer.status,
      createdBy: fullName(offer.createdBy),
      ...extra,
    });
  }

  /**
   * Teklifi pasife alır: listeden çıkar, üzerinde işlem yapılamaz; bilgileri
   * ve belgeleri durur. Gerekçe teklifin geçmişine ve işlem kaydına yazılır.
   */
  async deactivate(viewer: OfferViewer, id: number, input: DeactivateInput, ipAddress?: string) {
    const offer = await this.findAccessible(viewer, id);
    if (offer.deactivatedAt) throw invalid("Bu teklif zaten pasif.", "OFFER_INACTIVE");
    this.assertCanToggle(viewer, offer);

    const reason = input.reason === "Diğer" ? `Diğer: ${input.note}` : input.reason;

    await prisma.$transaction(async (tx) => {
      // Bu arada sözleşmesi yapıldıysa ya da başkası pasife aldıysa işlem yapılmaz
      const { count } = await tx.offer.updateMany({
        where: { id, deactivatedAt: null, status: { not: "CONTRACTED" } },
        data: { deactivatedAt: new Date(), deactivatedById: viewer.id, deactivationReason: reason },
      });
      if (count === 0) {
        throw invalid("Teklif pasife alınamadı; sayfayı yenileyip tekrar deneyin.", "OFFER_LOCKED");
      }
      await tx.offerEvent.create({
        data: { offerId: id, actorId: viewer.id, type: "DEACTIVATED", detail: reason.slice(0, 500) },
      });
      await tx.auditLog.create({
        data: {
          userId: viewer.id,
          action: "CANCEL",
          module: "OFFER",
          entityId: String(id),
          details: this.auditDetails(offer, { event: "Pasife alındı", reason }),
          ipAddress: ipAddress ?? null,
        },
      });
    });

    return this.get(viewer, id);
  }

  /** Çoklu işlem için seçilen teklifleri getirir; görmediği ya da bulunamayan varsa durur */
  private async findManyForToggle(viewer: OfferViewer, ids: number[]) {
    const offers = await prisma.offer.findMany({
      where: { id: { in: ids }, ...(canViewAll(viewer) ? {} : { createdById: viewer.id }) },
      include: {
        area: { select: { name: true } },
        type: { select: { name: true } },
        createdBy: personSelect,
      },
    });
    if (offers.length !== ids.length) {
      throw notFound("Seçilen tekliflerden bazıları bulunamadı. Listeyi yenileyip tekrar deneyin.");
    }
    return offers;
  }

  /**
   * Seçilen teklifleri aynı gerekçeyle pasife alır. Ya hepsi ya hiçbiri:
   * biri bile alınamıyorsa hangileri olduğu söylenir, hiçbir şey değişmez.
   */
  async deactivateMany(viewer: OfferViewer, input: BulkDeactivateInput, ipAddress?: string) {
    const offers = await this.findManyForToggle(viewer, input.ids);
    const blocked = offers.filter((offer) => offer.deactivatedAt || !canToggleActive(viewer, offer));
    if (blocked.length > 0) {
      throw invalid(
        `Şu teklifler pasife alınamaz (zaten pasif, sözleşmesi yapılmış ya da yetkiniz yok): ${blocked
          .map((offer) => offer.number)
          .join(", ")}. Hiçbir teklif değiştirilmedi.`,
        "OFFER_LOCKED",
      );
    }

    const reason = input.reason === "Diğer" ? `Diğer: ${input.note}` : input.reason;

    await prisma.$transaction(async (tx) => {
      const { count } = await tx.offer.updateMany({
        where: { id: { in: input.ids }, deactivatedAt: null, status: { not: "CONTRACTED" } },
        data: { deactivatedAt: new Date(), deactivatedById: viewer.id, deactivationReason: reason },
      });
      if (count !== input.ids.length) {
        // Bu arada biri değiştiyse hiçbiri pasife alınmaz (işlem geri alınır)
        throw invalid("Teklifler pasife alınamadı; listeyi yenileyip tekrar deneyin.", "OFFER_LOCKED");
      }
      await tx.offerEvent.createMany({
        data: offers.map((offer) => ({
          offerId: offer.id,
          actorId: viewer.id,
          type: "DEACTIVATED" as const,
          detail: reason.slice(0, 500),
        })),
      });
      await tx.auditLog.createMany({
        data: offers.map((offer) => ({
          userId: viewer.id,
          action: "CANCEL" as const,
          module: "OFFER" as const,
          entityId: String(offer.id),
          details: this.auditDetails(offer, { event: "Pasife alındı (çoklu)", reason }),
          ipAddress: ipAddress ?? null,
        })),
      });
    });

    return { count: offers.length };
  }

  /** Seçilen pasif teklifleri tekrar aktif yapar (ya hepsi ya hiçbiri) */
  async reactivateMany(viewer: OfferViewer, ids: number[], ipAddress?: string) {
    const offers = await this.findManyForToggle(viewer, ids);
    const blocked = offers.filter((offer) => !offer.deactivatedAt || !canToggleActive(viewer, offer));
    if (blocked.length > 0) {
      throw invalid(
        `Şu teklifler aktif yapılamaz (zaten aktif ya da yetkiniz yok): ${blocked
          .map((offer) => offer.number)
          .join(", ")}. Hiçbir teklif değiştirilmedi.`,
        "OFFER_ACTIVE",
      );
    }

    await prisma.$transaction(async (tx) => {
      const { count } = await tx.offer.updateMany({
        where: { id: { in: ids }, deactivatedAt: { not: null } },
        data: { deactivatedAt: null, deactivatedById: null, deactivationReason: null },
      });
      if (count !== ids.length) {
        throw invalid("Teklifler aktif yapılamadı; listeyi yenileyip tekrar deneyin.", "OFFER_ACTIVE");
      }
      await tx.offerEvent.createMany({
        data: offers.map((offer) => ({ offerId: offer.id, actorId: viewer.id, type: "REACTIVATED" as const })),
      });
      await tx.auditLog.createMany({
        data: offers.map((offer) => ({
          userId: viewer.id,
          action: "UPDATE" as const,
          module: "OFFER" as const,
          entityId: String(offer.id),
          details: this.auditDetails(offer, {
            event: "Aktif yapıldı (çoklu)",
            previousReason: offer.deactivationReason,
          }),
          ipAddress: ipAddress ?? null,
        })),
      });
    });

    return { count: offers.length };
  }

  /** Pasif teklifi tekrar aktif yapar */
  async reactivate(viewer: OfferViewer, id: number, ipAddress?: string) {
    const offer = await this.findAccessible(viewer, id);
    if (!offer.deactivatedAt) throw invalid("Bu teklif zaten aktif.", "OFFER_ACTIVE");
    this.assertCanToggle(viewer, offer);

    await prisma.$transaction(async (tx) => {
      const { count } = await tx.offer.updateMany({
        where: { id, deactivatedAt: { not: null } },
        data: { deactivatedAt: null, deactivatedById: null, deactivationReason: null },
      });
      if (count === 0) {
        throw invalid("Teklif aktif yapılamadı; sayfayı yenileyip tekrar deneyin.", "OFFER_ACTIVE");
      }
      await tx.offerEvent.create({
        data: { offerId: id, actorId: viewer.id, type: "REACTIVATED" },
      });
      await tx.auditLog.create({
        data: {
          userId: viewer.id,
          action: "UPDATE",
          module: "OFFER",
          entityId: String(id),
          details: this.auditDetails(offer, {
            event: "Aktif yapıldı",
            previousReason: offer.deactivationReason,
          }),
          ipAddress: ipAddress ?? null,
        },
      });
    });

    return this.get(viewer, id);
  }

  /* =========================================================
   * Dosyalar
   * ========================================================= */

  /**
   * Dosya adı Türkçe karakter içermez (ö → o, ş → s, İ → I): WhatsApp ve bazı
   * e-posta programları bu karakterli dosya adlarını bozuk gösteriyor.
   */
  private fileBaseName(offer: OfferRow, document: OfferDocument): string {
    const period = (offer.details as OfferDetails | null)?.odeme_donemi ?? null;
    // "A.Ş." ile bitince uzantıyla çift nokta olmasın
    const firm = safeFileBaseName(
      document === "contract" ? offer.contract!.customerName : offer.customerName,
    ).replace(/\.+$/, "");
    // Teklif no dosya adında yok: firmaya gönderilen dosyada firma adı ve teklif türü yeterli
    return asciiFileName(
      document === "contract" ? `${firm} - Sozlesme` : `${firm} - ${typeNameWithPeriod(offer.type.name, period)} Teklifi`,
    );
  }

  /** PDF yoksa Word'den üretir ve saklar (sonraki indirmelerde hazır gelir) */
  private async ensurePdf(offer: OfferRow, document: OfferDocument): Promise<Buffer> {
    const owner = document === "contract" ? offer.contract! : offer;
    if (owner.pdfStoredName) {
      try {
        return await readOfferFile(owner.pdfStoredName);
      } catch {
        // Dosya kaybolmuş: yeniden üret
      }
    }

    let pdf: Buffer;
    try {
      pdf = await convertDocxBufferToPdf(await readOfferFile(owner.docxStoredName));
    } catch (error) {
      if (error instanceof PdfConverterMissingError) {
        throw new AppError(
          "PDF oluşturma servisi şu an çalışmıyor. Word dosyasını indirebilir ya da biraz sonra tekrar deneyebilirsiniz.",
          { statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE, code: "PDF_SERVICE_UNAVAILABLE" },
        );
      }
      throw error;
    }

    const storedName = await saveOfferFile(pdf, "pdf");
    if (document === "contract") {
      await prisma.offerContract.update({ where: { offerId: offer.id }, data: { pdfStoredName: storedName } });
    } else {
      await prisma.offer.update({ where: { id: offer.id }, data: { pdfStoredName: storedName } });
    }
    return pdf;
  }

  private async loadDocument(offer: OfferRow, document: OfferDocument, format: "docx" | "pdf") {
    if (document === "contract" && !offer.contract) {
      throw notFound("Bu teklifin sözleşmesi henüz oluşturulmadı.");
    }
    const owner = document === "contract" ? offer.contract! : offer;
    const buffer =
      format === "pdf" ? await this.ensurePdf(offer, document) : await readOfferFile(owner.docxStoredName);

    return {
      buffer,
      fileName: `${this.fileBaseName(offer, document)}.${format}`,
      mimeType: format === "pdf" ? PDF_MIME : DOCX_MIME,
    };
  }

  async download(viewer: OfferViewer, id: number, document: OfferDocument, format: "docx" | "pdf") {
    const offer = await this.findAccessible(viewer, id);
    const file = await this.loadDocument(offer, document, format);
    await this.logEvent(offer.id, viewer.id, format === "pdf" ? "PDF_DOWNLOADED" : "WORD_DOWNLOADED", document);
    return file;
  }

  private async logEvent(
    offerId: number,
    actorId: number,
    type: OfferEventType,
    document?: OfferDocument,
    detail?: string,
  ): Promise<void> {
    await prisma.offerEvent.create({
      data: { offerId, actorId, type, document: document ?? null, detail: detail ?? null },
    });
  }

  /** Gönderilen teklif "Gönderildi" olur (sözleşme yapılmışsa durum değişmez) */
  private async markSent(offerId: number): Promise<void> {
    await prisma.offer.updateMany({
      where: { id: offerId, status: "PREPARED" },
      data: { status: "SENT" },
    });
  }

  /* =========================================================
   * Gönderim
   * ========================================================= */

  /**
   * E-posta gönderim kaydı. E-posta satışçının kendi e-posta programından,
   * o an açık olan hesabından gider (Kokpit e-posta göndermez).
   */
  async email(viewer: OfferViewer, id: number, input: EmailInput) {
    const offer = await this.findAccessible(viewer, id);
    assertActive(offer);
    if (input.document === "contract" && !offer.contract) {
      throw notFound("Bu teklifin sözleşmesi henüz oluşturulmadı.");
    }
    const recipients = [...input.to, ...input.cc.map((cc) => `bilgi: ${cc}`)].join(", ");
    await this.logEvent(offer.id, viewer.id, "EMAILED", input.document, recipients.slice(0, 500) || undefined);
    await this.markSent(offer.id);
    return this.get(viewer, id);
  }

  /** WhatsApp ile paylaşım kaydı (paylaşımın kendisi tarayıcıda yapılır) */
  async whatsapp(viewer: OfferViewer, id: number, input: WhatsappInput) {
    const offer = await this.findAccessible(viewer, id);
    assertActive(offer);
    if (input.document === "contract" && !offer.contract) {
      throw notFound("Bu teklifin sözleşmesi henüz oluşturulmadı.");
    }
    await this.logEvent(offer.id, viewer.id, "WHATSAPP_SHARED", input.document, input.phone ?? undefined);
    await this.markSent(offer.id);
    return this.get(viewer, id);
  }

  /* =========================================================
   * Sözleşme
   * ========================================================= */

  async saveContract(viewer: OfferViewer, id: number, input: ContractInput) {
    const offer = await this.findAccessible(viewer, id);
    assertActive(offer);
    const template = await this.latestTemplate(offer.typeId, CONTRACT_TEMPLATE[input.kind]);
    if (!template) {
      throw invalid("Bu sözleşme seçeneğinin şablonu yüklenmemiş.", "TEMPLATE_MISSING", "body.kind");
    }

    // Sözleşmedeki fiyat bilgileri: girilen yoksa teklifteki kullanılır
    const offerDetails = (offer.details as OfferDetails | null) ?? {};
    const contractTags = template.tags.filter(
      (tag) => tag === "kisi_araligi" || tag === "ilave_kisi_fiyati" || tag === PRICE_TEXT_TAG,
    );
    const details = this.checkDetails(contractTags, {
      pricing: input.details?.pricing ?? offerDetails.pricing,
      kisi_araligi: input.details?.kisi_araligi ?? offerDetails.kisi_araligi,
      ilave_kisi_fiyati: input.details?.ilave_kisi_fiyati ?? offerDetails.ilave_kisi_fiyati,
    });
    // Sabit fiyatta aralık yerine çalışan sayısı yazılır
    const contractDetails = details ? { ...details, calisan_sayisi: offerDetails.calisan_sayisi } : null;

    const contractDate = toDateOnly(input.contractDate);
    const docxStoredName = await this.buildDocx(template.storedName, {
      ...this.offerValues({
        ...offer,
        details: offerDetails,
        totalPrice: offer.totalPrice,
      }),
      ...detailValues(contractDetails, null),
      musteri_unvani: input.customerName,
      musteri_adresi: input.customerAddress,
      fiyat: formatAmount(input.price),
      fiyat_yaziyla: amountInWords(input.price),
      // Ücret ifadesi sözleşmedeki fiyatla; şablonda alan yoksa teklifteki fiyat şekliyle
      [PRICE_TEXT_TAG]: priceText(contractDetails ?? offerDetails, input.price),
      sozlesme_tarihi: formatSlashDate(contractDate),
      sozlesme_tarihi_nokta: formatDotDate(contractDate),
    });

    const data = {
      kind: input.kind,
      templateId: template.id,
      customerName: input.customerName,
      customerAddress: input.customerAddress,
      price: input.price,
      details: contractDetails ?? Prisma.DbNull,
      contractDate,
      docxStoredName,
      pdfStoredName: null,
      createdById: viewer.id,
    };

    try {
      await prisma.$transaction([
        prisma.offerContract.upsert({
          where: { offerId: id },
          create: { offerId: id, ...data },
          update: data,
        }),
        prisma.offer.update({ where: { id }, data: { status: "CONTRACTED" } }),
        prisma.offerEvent.create({
          data: {
            offerId: id,
            actorId: viewer.id,
            type: offer.contract ? "CONTRACT_UPDATED" : "CONTRACT_CREATED",
            document: "contract",
            detail: template.label ?? DEFAULT_LABELS[template.kind] ?? null,
          },
        }),
      ]);
    } catch (error) {
      await removeOfferFile(docxStoredName);
      throw error;
    }

    if (offer.contract) {
      await removeOfferFile(offer.contract.docxStoredName);
      await removeOfferFile(offer.contract.pdfStoredName);
    }
    return this.get(viewer, id);
  }

  /* =========================================================
   * Teklif alanları ve şablonlar (yönetim)
   * ========================================================= */

  async listAreas() {
    const areas = await prisma.offerArea.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        _count: { select: { offers: true } },
        types: {
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          include: {
            _count: { select: { offers: true } },
            templates: {
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              include: { uploadedBy: personSelect },
            },
          },
        },
      },
    });

    const result = [];
    for (const area of areas) {
      result.push({
        id: area.id,
        name: area.name,
        code: area.code,
        startNumber: area.startNumber,
        nextNumber: (await this.nextNumber(area.id)).number,
        isActive: area.isActive,
        offerCount: area._count.offers,
        types: area.types.map((type) => ({
          id: type.id,
          name: type.name,
          priceUnit: type.priceUnit,
          isActive: type.isActive,
          offerCount: type._count.offers,
          templates: (["OFFER", "CONTRACT_NEW", "CONTRACT_EXISTING"] as const).map((kind) => {
            const list = type.templates.filter((t) => t.kind === kind);
            const current = list[0];
            return {
              kind,
              label: current?.label ?? DEFAULT_LABELS[kind] ?? null,
              current: current
                ? {
                    id: current.id,
                    fileName: current.fileName,
                    uploadedAt: current.createdAt.toISOString(),
                    uploadedBy: current.uploadedBy ? fullName(current.uploadedBy) : null,
                  }
                : null,
              previousCount: Math.max(0, list.length - 1),
            };
          }),
          // Ek belgeler: her ad için en son yüklenen
          extras: [...new Map(
            type.templates
              .filter((t) => t.kind === "EXTRA")
              .map((t) => [t.label ?? String(t.id), t] as const)
              .reverse(),
          ).values()]
            .reverse()
            .map((t) => ({
              id: t.id,
              label: t.label ?? "Ek belge",
              fileName: t.fileName,
              uploadedAt: t.createdAt.toISOString(),
              uploadedBy: t.uploadedBy ? fullName(t.uploadedBy) : null,
            })),
        })),
      });
    }

    return { areas: result, tags: TEMPLATE_TAGS };
  }

  private areaConflict(error: unknown): never {
    if (isUniqueError(error)) {
      throw new AppError("Bu ad ya da kodla başka bir alan var.", {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "AREA_EXISTS",
      });
    }
    throw error;
  }

  async createArea(input: CreateAreaInput) {
    try {
      await prisma.offerArea.create({
        data: {
          name: input.name,
          code: input.code,
          startNumber: input.startNumber,
          nextNumber: input.startNumber,
          sortOrder: (await prisma.offerArea.count()) + 1,
        },
      });
    } catch (error) {
      this.areaConflict(error);
    }
    return this.listAreas();
  }

  async updateArea(areaId: number, input: UpdateAreaInput) {
    const area = await prisma.offerArea.findUnique({ where: { id: areaId } });
    if (!area) throw notFound("Teklif alanı bulunamadı.");

    try {
      await prisma.offerArea.update({
        where: { id: areaId },
        data: {
          name: input.name,
          code: input.code,
          isActive: input.isActive,
          ...(input.startNumber !== undefined
            ? {
                startNumber: input.startNumber,
                // Sıra geriye alınmaz: daha önce verilen numaralar tekrar çıkmasın
                nextNumber: Math.max(area.nextNumber, input.startNumber),
              }
            : {}),
        },
      });
    } catch (error) {
      this.areaConflict(error);
    }
    return this.listAreas();
  }

  async createType(areaId: number, input: CreateTypeInput) {
    const area = await prisma.offerArea.findUnique({ where: { id: areaId } });
    if (!area) throw notFound("Teklif alanı bulunamadı.");

    try {
      await prisma.offerType.create({
        data: {
          areaId,
          name: input.name,
          priceUnit: input.priceUnit,
          sortOrder: (await prisma.offerType.count({ where: { areaId } })) + 1,
        },
      });
    } catch (error) {
      if (isUniqueError(error)) {
        throw new AppError("Bu alanda aynı adlı bir teklif türü var.", {
          statusCode: HTTP_STATUS.CONFLICT,
          code: "TYPE_EXISTS",
        });
      }
      throw error;
    }
    return this.listAreas();
  }

  async updateType(typeId: number, input: UpdateTypeInput) {
    const type = await prisma.offerType.findUnique({ where: { id: typeId } });
    if (!type) throw notFound("Teklif türü bulunamadı.");

    try {
      await prisma.offerType.update({
        where: { id: typeId },
        data: { name: input.name, priceUnit: input.priceUnit, isActive: input.isActive },
      });
    } catch (error) {
      if (isUniqueError(error)) {
        throw new AppError("Bu alanda aynı adlı bir teklif türü var.", {
          statusCode: HTTP_STATUS.CONFLICT,
          code: "TYPE_EXISTS",
        });
      }
      throw error;
    }
    return this.listAreas();
  }

  /**
   * Yeni şablon yükler. Eski şablon silinmez (eski teklifler onunla kalır).
   * Bulunan etiketler ve eksik zorunlu etiketler yanıtla döner.
   */
  async uploadTemplate(
    viewer: OfferViewer,
    typeId: number,
    kind: OfferTemplateKind,
    file: Express.Multer.File,
    label?: string,
  ) {
    const type = await prisma.offerType.findUnique({ where: { id: typeId } });
    if (!type) throw notFound("Teklif türü bulunamadı.");

    let tags: string[];
    try {
      tags = await findTags(file.buffer);
    } catch {
      throw invalid("Dosya okunamadı. Geçerli bir Word (.docx) dosyası yükleyin.", "INVALID_DOCX");
    }

    const known = new Set(TEMPLATE_TAGS.map((t) => t.tag));
    const unknownTags = tags.filter((tag) => !known.has(tag));
    if (unknownTags.length > 0) {
      throw invalid(
        `Şablonda tanınmayan etiket var: ${unknownTags.map((t) => `{${t}}`).join(", ")}. Yazımı kontrol edin.`,
        "UNKNOWN_TAGS",
      );
    }

    // Fiyatı yazan etiketlerden biri ({ucret_metni}, {fiyat_metni}…) varsa {fiyat} aranmaz
    const missing = REQUIRED_TAGS[kind].filter(
      (tag) => !tags.includes(tag) && !(tag === "fiyat" && usesPricingText(tags)),
    );
    if (missing.length > 0) {
      throw invalid(
        `Şablonda şu etiketler bulunamadı: ${missing.map((t) => `{${t}}`).join(", ")}. Bunlar olmadan teklif doğru dolmaz.`,
        "MISSING_TAGS",
      );
    }

    if (kind === "EXTRA" && !label) {
      throw invalid("Ek belgenin adını yazın (ör. Mail Order formu).", "LABEL_REQUIRED", "label");
    }
    // Ad verilmezse önceki şablonun adı korunur
    const previous = kind === "EXTRA" ? null : await this.latestTemplate(typeId, kind);
    const finalLabel = label || previous?.label || DEFAULT_LABELS[kind] || null;

    const storedName = await saveOfferFile(file.buffer, "docx");
    const fileName = cleanFileName(file.originalname);
    await prisma.offerTemplate.create({
      data: {
        typeId,
        kind,
        label: finalLabel,
        tags,
        fileName,
        storedName,
        size: file.size,
        uploadedById: viewer.id,
      },
    });

    return { ...(await this.listAreas()), uploadedTags: tags };
  }

  /** Ek belge (ör. Mail Order formu): teklifin bilgileriyle doldurulup verilir */
  async downloadExtra(viewer: OfferViewer, id: number, templateId: number, format: "docx" | "pdf") {
    const offer = await this.findAccessible(viewer, id);
    const template = await prisma.offerTemplate.findFirst({
      where: { id: templateId, typeId: offer.typeId, kind: "EXTRA" },
    });
    if (!template) throw notFound("Belge bulunamadı.");

    const docx = await fillDocx(
      await readOfferFile(template.storedName),
      this.offerValues({
        ...offer,
        details: (offer.details as OfferDetails | null) ?? null,
        totalPrice: offer.totalPrice,
      }),
    );

    let buffer: Buffer = docx;
    if (format === "pdf") {
      try {
        buffer = await convertDocxBufferToPdf(docx);
      } catch (error) {
        if (error instanceof PdfConverterMissingError) {
          throw new AppError("PDF oluşturma servisi şu an çalışmıyor. Word dosyasını indirebilirsiniz.", {
            statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE,
            code: "PDF_SERVICE_UNAVAILABLE",
          });
        }
        throw error;
      }
    }

    const firm = safeFileBaseName(offer.customerName).replace(/\.+$/, "");
    return {
      buffer,
      fileName: `${asciiFileName(`${firm} - ${template.label ?? "Ek belge"}`)}.${format}`,
      mimeType: format === "pdf" ? PDF_MIME : DOCX_MIME,
    };
  }

  async downloadTemplate(templateId: number) {
    const template = await prisma.offerTemplate.findUnique({ where: { id: templateId } });
    if (!template) throw notFound("Şablon bulunamadı.");
    return { buffer: await readOfferFile(template.storedName), fileName: template.fileName, mimeType: DOCX_MIME };
  }
}
