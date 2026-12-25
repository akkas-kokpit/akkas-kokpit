import type { z } from "zod";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { createKvkFirmBody, updateKvkFirmBody } from "../schemas/kvk.schema.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { fromDateOnly, toDateOnly, todayInIstanbul } from "../utils/istanbul-date.js";
import { kvkRenewal } from "../utils/kvk-renewal.js";

/**
 * KVK Yönetim Paneli.
 *
 * - Sayfayı yalnız "kvk:manage" izni olanlar kullanır; KVK uzmanı kullanıcı değildir,
 *   firmaya bağlı bir bilgidir (KvkExpert).
 * - Renk kaydedilmez, ekranda takip ve fatura durumundan gelir.
 * - Kalan gün her okumada hesaplanır (utils/kvk-renewal.ts).
 * - Uzman değişikliği ve düzenlemeler KvkFirmLog'a yazılır.
 */

/** Kokpit firma aramasında ve Excel eşleştirmesinde önce gelen cari birimi */
export const KVK_CUSTOMER_UNIT = "TEKNOLOJİ";

type CreateInput = z.infer<typeof createKvkFirmBody>;
type UpdateInput = z.infer<typeof updateKvkFirmBody>;

export function kvkInvalid(message: string, field?: string, code = "KVK_INVALID") {
  return new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code,
    ...(field ? { errors: [{ field, message }] } : {}),
  });
}

function notFound(message: string) {
  return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code: "KVK_NOT_FOUND" });
}

const listSelect = {
  id: true, expertId: true, name: true, shortName: true, customerId: true, status: true, tracking: true, billing: true,
  notStarted: true, inAudit: true, mustVisitMonthly: true, startYear: true, returning: true, consultingDocument: true,
  prokvkDocument: true, contractDate: true, endDate: true, durationMonths: true, autoRenew: true, prokvkMonths: true,
  prokvkAutoRenew: true, currentFee: true,
} satisfies Prisma.KvkFirmSelect;

type ListRow = Prisma.KvkFirmGetPayload<{ select: typeof listSelect }>;

const dateText = (value: Date | null) => (value ? fromDateOnly(value) : null);

function toListItem(firm: ListRow, today: string) {
  const { prokvkMonths, prokvkAutoRenew, ...rest } = firm;
  const contractDate = dateText(firm.contractDate);
  const endDate = dateText(firm.endDate);
  // Danışmanlık sözleşmesi olmayan firmada süre ve uzama ProKVK sözleşmesinden gelir
  const autoRenew = firm.autoRenew ?? prokvkAutoRenew;
  return {
    ...rest,
    contractDate,
    endDate,
    autoRenew,
    displayName: firm.shortName ?? firm.name,
    renewal: kvkRenewal({ contractDate, endDate, months: firm.durationMonths ?? prokvkMonths, autoRenew }, today),
  };
}

/** Değişiklik kaydında görünen alan adları */
const LABELS: Partial<Record<keyof UpdateInput, string>> = {
  name: "Unvan", shortName: "Kısa ad", customerId: "Kokpit kaydı", status: "Durum", tracking: "Takip", billing: "Fatura durumu",
  notStarted: "İşlemlere başlanamadı", inAudit: "Denetim sürecinde", mustVisitMonthly: "Her ay ziyaret şart", startYear: "Başlangıç yılı",
  returning: "Yeniden başladı", contactName: "Yetkili", phone: "Telefon", email: "E-posta", address: "Adres", description: "Açıklama",
  signedBy: "Sözleşmeyi imzalayan", consultingDocument: "Danışmanlık sözleşmesi", consultingNo: "Danışmanlık sıra no",
  contractDate: "Sözleşme tarihi", endDate: "Bitiş tarihi", durationMonths: "Süre (ay)", autoRenew: "Otomatik uzama",
  prokvkDocument: "ProKVK sözleşmesi", prokvkNo: "ProKVK sıra no", prokvkOpenedAt: "ProKVK hesap açılışı", prokvkNote: "ProKVK notu",
  prokvkMonths: "ProKVK süresi (ay)", prokvkAutoRenew: "ProKVK otomatik uzama", prokvkCpi: "ProKVK TÜFE maddesi", salesperson: "Satışçı",
  meetingBy: "Randevuyu alan", visitedBy: "Randevuya giden", offerText: "Teklif", currentFee: "Güncel ücret", currentFeeInvoiced: "Güncel ücretin faturası", auditFee: "Denetim ücreti",
  auditCount: "Denetim sayısı", expertHistory: "Uzman geçmişi", verbisRegistered: "VERBİS kaydı",
};

const VALUES: Record<string, string> = {
  ACTIVE: "Hizmet sürüyor", ENDED: "Hizmet bitti", MONTHLY: "Aylık", PERIODIC: "2-3 ayda bir", YEARLY: "Yıllık", YEARLY_NEW: "Yeni yıllık",
  OK: "Sorun yok", WAITING: "Fatura bekliyor", PROBLEM: "Fatura sorunlu", NONE: "Yok", COPY: "Taranmışı var", ORIGINAL: "Var",
};

function shown(value: unknown): string {
  if (value === null || value === undefined || value === "") return "boş";
  if (typeof value === "boolean") return value ? "Var" : "Yok";
  if (value instanceof Date) return fromDateOnly(value).split("-").reverse().join(".");
  const text = VALUES[String(value)] ?? String(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

export class KvkService {
  /* ---------- Okuma ---------- */

  async overview() {
    const today = todayInIstanbul();
    const [experts, firms] = await Promise.all([
      prisma.kvkExpert.findMany({
        select: { id: true, name: true, isActive: true },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      }),
      prisma.kvkFirm.findMany({ select: listSelect, orderBy: { id: "asc" } }),
    ]);
    return { today, experts, firms: firms.map((firm) => toListItem(firm, today)) };
  }

  /** "Tüm liste": hizmeti süren bütün firmalar, bütün alanlarıyla (Excel'deki SÖZLEŞME sayfası) */
  async sheet() {
    const today = todayInIstanbul();
    const firms = await prisma.kvkFirm.findMany({
      where: { status: "ACTIVE" },
      include: {
        years: { select: { year: true, fee: true, training: true, feeInvoiced: true }, orderBy: { year: "desc" } },
        notes: { select: { text: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      },
      orderBy: { id: "asc" },
    });
    return firms.map((firm) => ({
      ...firm,
      ...toListItem(firm, today),
      consultingAutoRenew: firm.autoRenew,
      prokvkOpenedAt: dateText(firm.prokvkOpenedAt),
      notes: firm.notes.map((note) => note.text),
    }));
  }

  async detail(id: number) {
    const firm = await prisma.kvkFirm.findUnique({
      where: { id },
      include: {
        expert: { select: { id: true, name: true } },
        customer: {
          select: { id: true, name: true, units: true, address1: true, district: true, city: true, taxOffice: true, taxNumber: true, isActive: true },
        },
        years: { select: { year: true, fee: true, training: true, feeInvoiced: true }, orderBy: { year: "desc" } },
        notes: {
          select: { id: true, text: true, createdAt: true, createdBy: { select: { firstName: true, lastName: true } } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        },
        logs: {
          select: { id: true, text: true, createdAt: true, user: { select: { firstName: true, lastName: true } } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
        },
      },
    });
    if (!firm) throw notFound("Firma bulunamadı.");
    const person = (user: { firstName: string; lastName: string } | null) => (user ? `${user.firstName} ${user.lastName}` : null);
    return {
      ...firm,
      ...toListItem(firm, todayInIstanbul()),
      // Listede tek "otomatik uzama" gösterilir; düzenlemede iki sözleşme ayrı durur
      consultingAutoRenew: firm.autoRenew,
      prokvkOpenedAt: dateText(firm.prokvkOpenedAt),
      notes: firm.notes.map(({ createdBy, ...note }) => ({ ...note, author: person(createdBy) })),
      logs: firm.logs.map(({ user, ...log }) => ({ ...log, author: person(user) })),
    };
  }

  /** Kokpit cari kayıtlarında arama; KVK biriminin firmaları önce gelir */
  async searchCustomers(query: string) {
    const words = normalizeSearch(query).split(" ").filter(Boolean).slice(0, 6);
    if (words.join("").length < 2) return [];
    const customers = await prisma.customer.findMany({
      where: { isActive: true, mergedIntoId: null, AND: words.map((word) => ({ searchText: { contains: word } })) },
      select: { id: true, name: true, units: true, district: true, city: true, kvkFirm: { select: { id: true } } },
      orderBy: { name: "asc" },
      take: 200,
    });
    return customers
      .map(({ kvkFirm, ...customer }) => ({ ...customer, inList: kvkFirm !== null }))
      .sort((a, b) => Number(b.units.includes(KVK_CUSTOMER_UNIT)) - Number(a.units.includes(KVK_CUSTOMER_UNIT)))
      .slice(0, 20);
  }

  /* ---------- Firmalar ---------- */

  private async assertExpert(id: number | null | undefined) {
    if (!id) return null;
    const expert = await prisma.kvkExpert.findUnique({ where: { id }, select: { id: true, name: true, isActive: true } });
    if (!expert) throw notFound("Uzman bulunamadı.");
    if (!expert.isActive) throw kvkInvalid(`${expert.name} listeden kaldırılmış, firma verilemez.`, "expertId");
    return expert;
  }

  private async assertCustomer(id: number | null | undefined, firmId?: number) {
    if (!id) return null;
    const customer = await prisma.customer.findUnique({
      where: { id },
      select: { id: true, name: true, kvkFirm: { select: { id: true, name: true, shortName: true } } },
    });
    if (!customer) throw notFound("Kokpit'te bu firma bulunamadı.");
    if (customer.kvkFirm && customer.kvkFirm.id !== firmId) {
      throw kvkInvalid(`Bu kayıt zaten ${customer.kvkFirm.shortName ?? customer.kvkFirm.name} firmasına bağlı.`, "customerId", "KVK_CUSTOMER_TAKEN");
    }
    return customer;
  }

  private async assertName(name: string, firmId?: number) {
    const matchKey = normalizeSearch(name);
    const same = await prisma.kvkFirm.findUnique({ where: { matchKey }, select: { id: true, name: true } });
    if (same && same.id !== firmId) throw kvkInvalid(`${same.name} zaten listede.`, "name", "KVK_FIRM_EXISTS");
    return matchKey;
  }

  async createFirm(userId: number, input: CreateInput) {
    const matchKey = await this.assertName(input.name);
    await this.assertExpert(input.expertId);
    await this.assertCustomer(input.customerId);
    const firm = await prisma.kvkFirm.create({
      data: {
        name: input.name, shortName: input.shortName ?? null, matchKey, expertId: input.expertId ?? null, customerId: input.customerId ?? null,
        logs: { create: { text: "Firma eklendi", userId } },
      },
      select: { id: true },
    });
    return this.detail(firm.id);
  }

  async updateFirm(userId: number, id: number, input: UpdateInput) {
    const current = await prisma.kvkFirm.findUnique({ where: { id }, include: { customer: { select: { name: true } }, years: true } });
    if (!current) throw notFound("Firma bulunamadı.");

    const { years, contractDate, endDate, prokvkOpenedAt, ...plain } = input;
    const data: Prisma.KvkFirmUncheckedUpdateInput = { ...plain };
    for (const [key, value] of Object.entries({ contractDate, endDate, prokvkOpenedAt })) {
      if (value !== undefined) data[key as "endDate"] = value ? toDateOnly(value) : null;
    }
    // Excel'den gelen metin ("aralık'19"), tarih elle yazılınca geçersiz olur
    if (contractDate !== undefined && contractDate !== dateText(current.contractDate)) data.contractDateText = null;
    if (input.name !== undefined) data.matchKey = await this.assertName(input.name, id);
    const customer = await this.assertCustomer(input.customerId, id);
    if (input.status !== undefined && input.status !== current.status) data.endedAt = input.status === "ENDED" ? new Date() : null;

    const changes: string[] = [];
    for (const [key, label] of Object.entries(LABELS)) {
      const next = data[key as keyof typeof data];
      const before = current[key as keyof typeof current];
      if (next === undefined) continue;
      if (key === "customerId") {
        if (next !== before) changes.push(`${label}: ${shown(current.customer?.name)} → ${shown(customer?.name)}`);
      } else if (shown(next) !== shown(before)) {
        changes.push(`${label}: ${shown(before)} → ${shown(next)}`);
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.kvkFirm.update({ where: { id }, data });
      for (const { year, fee, training, feeInvoiced } of years ?? []) {
        const old = current.years.find((item) => item.year === year);
        const next = {
          fee: fee ?? null,
          training: training ?? null,
          feeInvoiced: fee ? (feeInvoiced === undefined ? (old?.feeInvoiced ?? null) : feeInvoiced) : null,
        };
        if (!next.fee && !next.training) await tx.kvkFirmYear.deleteMany({ where: { firmId: id, year } });
        else await tx.kvkFirmYear.upsert({ where: { firmId_year: { firmId: id, year } }, create: { firmId: id, year, ...next }, update: next });
        if ((old?.fee ?? null) !== next.fee) changes.push(`${year} ücreti: ${shown(old?.fee)} → ${shown(next.fee)}`);
        if ((old?.feeInvoiced ?? false) !== (next.feeInvoiced ?? false)) changes.push(`${year} faturası: ${next.feeInvoiced ? "kesildi" : "kesilmedi"}`);
        if ((old?.training ?? null) !== next.training) changes.push(`${year} eğitimi: ${shown(old?.training)} → ${shown(next.training)}`);
      }
      if (changes.length) await tx.kvkFirmLog.createMany({ data: changes.map((text) => ({ firmId: id, text, userId })) });
    });
    return this.detail(id);
  }

  /** Firmaları bir uzmana verir (null = atamayı kaldırır); her biri geçmişe yazılır */
  async moveFirms(userId: number, firmIds: number[], expertId: number | null) {
    const expert = await this.assertExpert(expertId);
    const ids = [...new Set(firmIds)];
    const firms = await prisma.kvkFirm.findMany({ where: { id: { in: ids } }, select: { id: true, expertId: true, expert: { select: { name: true } } } });
    if (firms.length !== ids.length) throw notFound("Seçilen firmalardan biri bulunamadı. Sayfayı yenileyin.");
    const moving = firms.filter((firm) => firm.expertId !== expertId);
    if (moving.length) {
      await prisma.$transaction([
        prisma.kvkFirm.updateMany({ where: { id: { in: moving.map((firm) => firm.id) } }, data: { expertId } }),
        prisma.kvkFirmLog.createMany({
          data: moving.map((firm) => ({ firmId: firm.id, userId, text: `Uzman: ${firm.expert?.name ?? "Atanmamış"} → ${expert?.name ?? "Atanmamış"}` })),
        }),
      ]);
    }
    return { moved: moving.length };
  }

  /* ---------- Notlar ---------- */

  async addNote(userId: number, firmId: number, text: string) {
    if (!(await prisma.kvkFirm.findUnique({ where: { id: firmId }, select: { id: true } }))) throw notFound("Firma bulunamadı.");
    await prisma.kvkNote.create({ data: { firmId, text, createdById: userId } });
    return this.detail(firmId);
  }

  async deleteNote(userId: number, id: number) {
    const note = await prisma.kvkNote.findUnique({ where: { id }, select: { firmId: true, text: true } });
    if (!note) throw notFound("Not bulunamadı.");
    await prisma.$transaction([
      prisma.kvkNote.delete({ where: { id } }),
      prisma.kvkFirmLog.create({ data: { firmId: note.firmId, userId, text: `Not silindi: ${shown(note.text)}` } }),
    ]);
    return this.detail(note.firmId);
  }

  /* ---------- Uzmanlar ---------- */

  private async assertExpertName(name: string, id?: number) {
    const matchKey = normalizeSearch(name);
    const same = await prisma.kvkExpert.findUnique({ where: { matchKey }, select: { id: true, isActive: true } });
    if (same && same.id !== id) {
      throw kvkInvalid(same.isActive ? "Bu uzman zaten listede." : "Bu uzman listeden kaldırılmış. Kaldırılanlardan geri alın.", "name", "KVK_EXPERT_EXISTS");
    }
    return matchKey;
  }

  async createExpert(name: string) {
    const matchKey = await this.assertExpertName(name);
    const last = await prisma.kvkExpert.aggregate({ _max: { sortOrder: true } });
    return prisma.kvkExpert.create({
      data: { name, matchKey, sortOrder: (last._max.sortOrder ?? 0) + 1 },
      select: { id: true, name: true, isActive: true },
    });
  }

  async updateExpert(id: number, input: { name?: string; isActive?: boolean }) {
    const expert = await prisma.kvkExpert.findUnique({ where: { id }, select: { _count: { select: { firms: true } } } });
    if (!expert) throw notFound("Uzman bulunamadı.");
    if (input.isActive === false && expert._count.firms > 0) {
      throw kvkInvalid(`Bu uzmanda ${expert._count.firms} firma var. Önce firmaları başka uzmana verin.`, undefined, "KVK_EXPERT_HAS_FIRMS");
    }
    return prisma.kvkExpert.update({
      where: { id },
      data: { ...input, ...(input.name ? { matchKey: await this.assertExpertName(input.name, id) } : {}) },
      select: { id: true, name: true, isActive: true },
    });
  }
}
