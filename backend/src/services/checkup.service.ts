import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { recordContacts, resolveCustomer } from "./customer-registry.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { CheckupReportRepository } from "../repositories/checkup-report.repository.js";
import type { CheckupRepository } from "../repositories/checkup.repository.js";
import { checkupBodySchema } from "../schemas/checkup.schema.js";
import type {
  CheckupData,
  CheckupDetail,
  CheckupInput,
  CheckupListItem,
} from "../types/checkup.js";
import { removeReportFile } from "../utils/checkup-report/storage.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  serializeCheckup,
  serializeCheckupListItem,
} from "../utils/serialize-checkup.js";

/** "YYYY-AA-GG" → veritabanı tarihi (boşsa null) */
function toDbDate(value: string | null | undefined): Date | null {
  return value ? new Date(`${value}T00:00:00.000Z`) : null;
}

export class CheckupService {
  constructor(
    private readonly checkupRepository: CheckupRepository,
    private readonly reportRepository: CheckupReportRepository,
  ) {}

  async list(): Promise<CheckupListItem[]> {
    const rows = await this.checkupRepository.findAll();
    return rows.map(serializeCheckupListItem);
  }

  /** Raporlar sayfasının filtreleri için tüm firmaların bütün form cevapları */
  async listDetails(): Promise<CheckupDetail[]> {
    const rows = await this.checkupRepository.findAll();
    return rows.map(({ reportFiles: _files, reportApprovals: _approvals, ...row }) =>
      serializeCheckup(row),
    );
  }

  async get(id: number): Promise<CheckupDetail> {
    const row = await this.checkupRepository.findById(id);

    if (!row) {
      throw this.createNotFoundError();
    }

    return serializeCheckup(row);
  }

  async create(
    payload: CheckupInput,
    userId: number,
    permissions: readonly string[],
  ): Promise<CheckupDetail> {
    const data = this.normalize(payload);
    await this.ensureUniqueName(data.companyName);

    // Firma kaydına bağla (yetkisi yoksa bağlanmaz)
    const link = await resolveCustomer(prisma, {
      firm: this.firmOf(data),
      userId,
      permissions,
    });

    const row = await this.checkupRepository.create({
      ...this.toDbFields(data),
      ...link,
      createdById: userId,
      updatedById: userId,
    });

    await this.recordCheckupContacts(row.id, link.customerId, data, userId);
    return serializeCheckup(row);
  }

  /**
   * Müşterinin girişsiz linkten gönderdiği form. Firma kaydına bağlanmaz.
   * Aynı ünvan zaten varsa eski kayda dokunulmaz ve müşteriye söylenmez;
   * form ayrı kayıt olur.
   */
  async createFromLink(
    payload: CheckupInput,
    linkOwnerId: number,
    linkId: number,
  ): Promise<number> {
    const data = this.normalize(payload);
    let companyName = data.companyName;
    if (await this.checkupRepository.findByCompanyName(companyName)) {
      const suffix = ` (müşteri formu #${linkId})`;
      companyName = companyName.slice(0, 200 - suffix.length) + suffix;
    }

    const row = await this.checkupRepository.create({
      ...this.toDbFields(data),
      companyName,
      consultantOpinions: null,
      createdById: linkOwnerId,
      updatedById: linkOwnerId,
    });
    return row.id;
  }

  async update(
    id: number,
    payload: CheckupInput,
    userId: number,
    permissions: readonly string[],
  ): Promise<CheckupDetail> {
    const existing = await this.checkupRepository.findById(id);
    if (!existing) {
      throw this.createNotFoundError();
    }

    const data = this.normalize(payload);
    await this.ensureUniqueName(data.companyName, id);

    // Firma adı değişmediyse mevcut bağlantı korunur
    const link = await resolveCustomer(prisma, {
      firm: this.firmOf(data),
      userId,
      permissions,
      existing: {
        customerId: existing.customerId,
        customerLink: existing.customerLink,
        name: existing.companyName,
      },
    });

    const row = await this.checkupRepository.update(id, {
      ...this.toDbFields(data),
      ...link,
      updatedById: userId,
    });

    await this.recordCheckupContacts(row.id, link.customerId, data, userId);
    return serializeCheckup(row);
  }

  private firmOf(data: CheckupData) {
    return {
      customerId: data.customerId,
      name: data.companyName,
      address: data.address,
      city: data.city,
      district: data.district,
    };
  }

  /** Bağlı firmanın kişi listesine görüşülen kişileri yazar */
  private async recordCheckupContacts(
    checkupId: number,
    customerId: number | null,
    data: CheckupData,
    userId: number,
  ): Promise<void> {
    if (!customerId || data.contactPersons.length === 0) return;
    await recordContacts(prisma, {
      customerId,
      persons: data.contactPersons,
      sourceType: "CHECKUP",
      sourceId: checkupId,
      userId,
      seenAt: new Date(),
    });
  }

  async remove(id: number): Promise<void> {
    if (!(await this.checkupRepository.findById(id))) {
      throw this.createNotFoundError();
    }

    // Rapor kayıtları veritabanında firmayla birlikte silinir; dosyaları da temizle
    const storedNames = await this.reportRepository.storedNames(id);
    await this.checkupRepository.delete(id);
    await Promise.all(storedNames.map(removeReportFile));
  }

  /** Boşlukları kırpar, boş metinleri null yapar (validate sonrası güvenli) */
  private normalize(payload: CheckupInput): CheckupData {
    return checkupBodySchema.parse(payload);
  }


private toDbFields({ customerId: _customerId, ...data }: CheckupData) {
  return {
    ...data,
    capacityReportExpiresAt: toDbDate(data.capacityReportExpiresAt),
    investmentIncentiveStartDate: toDbDate(data.investmentIncentiveStartDate),
    investmentIncentiveEndDate: toDbDate(data.investmentIncentiveEndDate),
    partners: data.partners as Prisma.InputJsonValue,
    contactPersons: data.contactPersons as Prisma.InputJsonValue,
  };
}


  private async ensureUniqueName(
    companyName: string,
    excludeId?: number,
  ): Promise<void> {
    if (await this.checkupRepository.findByCompanyName(companyName, excludeId)) {
      throw new AppError(`"${companyName}" ünvanlı firma zaten kayıtlı.`, {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "CHECKUP_COMPANY_EXISTS",
        errors: [
          {
            field: "companyName",
            message: "Bu ünvanla kayıtlı bir firma zaten var.",
          },
        ],
      });
    }
  }

  private createNotFoundError(): AppError {
    return new AppError("Firma kaydı bulunamadı.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "CHECKUP_NOT_FOUND",
    });
  }
}
