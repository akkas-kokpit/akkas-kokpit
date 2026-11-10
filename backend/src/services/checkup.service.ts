import { AppError } from "../errors/app-error.js";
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
  ): Promise<CheckupDetail> {
    const data = this.normalize(payload);
    await this.ensureUniqueName(data.companyName);

    const row = await this.checkupRepository.create({
      ...this.toDbFields(data),
      createdById: userId,
      updatedById: userId,
    });

    return serializeCheckup(row);
  }

  async update(
    id: number,
    payload: CheckupInput,
    userId: number,
  ): Promise<CheckupDetail> {
    if (!(await this.checkupRepository.findById(id))) {
      throw this.createNotFoundError();
    }

    const data = this.normalize(payload);
    await this.ensureUniqueName(data.companyName, id);

    const row = await this.checkupRepository.update(id, {
      ...this.toDbFields(data),
      updatedById: userId,
    });

    return serializeCheckup(row);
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


private toDbFields(data: CheckupData) {
  return {
    ...data,
    capacityReportExpiresAt: data.capacityReportExpiresAt
      ? new Date(`${data.capacityReportExpiresAt}T00:00:00.000Z`)
      : null,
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
