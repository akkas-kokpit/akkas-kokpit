import { AppError } from "../errors/app-error.js";
import type {
  SalesVisitRepository,
  SalesVisitWithRep,
} from "../repositories/sales-visit.repository.js";
import type {
  MySalesVisitDay,
  SalesService,
  SalesVisitInput,
  SalesVisitItem,
  TeamMemberDay,
} from "../types/sales-visit.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  fromDateOnly,
  toDateOnly,
  todayInIstanbul,
} from "../utils/istanbul-date.js";

export class SalesVisitService {
  constructor(private readonly salesVisitRepository: SalesVisitRepository) { }

  async getMyDay(userId: number, date?: string): Promise<MySalesVisitDay> {
    const day = date ?? todayInIstanbul();
    const dbDate = toDateOnly(day);

    const [dayStatus, visits] = await Promise.all([
      this.salesVisitRepository.findDayStatus(userId, dbDate),
      this.salesVisitRepository.findByRepAndDate(userId, dbDate),
    ]);

    return {
      date: day,
      status: dayStatus?.status ?? "DRAFT",
      submittedAt: dayStatus?.submittedAt?.toISOString() ?? null,
      visits: visits.map((visit) => this.serialize(visit)),
    };
  }

  async create(
    userId: number,
    input: SalesVisitInput,
  ): Promise<SalesVisitItem> {
    const date = toDateOnly(input.date);
    await this.assertDayIsEditable(userId, date);

    const visit = await this.salesVisitRepository.create({
      date,
      visitedAt: this.toVisitedAt(input.date, input.time),
      repId: userId,
      firmName: input.firmName.trim(),
      address: input.address,
      meetingType: input.meetingType,
      employeeCount: input.employeeCount,
      contactName: input.contactName.trim(),
      contactTitle: input.contactTitle,
      phone: input.phone,
      email: input.email,
      notes: input.notes,
      potentialJobs: input.potentialJobs,
      services: input.services,
    });

    return this.serialize(visit);
  }

  async update(
    userId: number,
    visitId: number,
    input: SalesVisitInput,
  ): Promise<SalesVisitItem> {
    const existing = await this.findOwnedVisitOrThrow(userId, visitId);
    await this.assertDayIsEditable(
      userId,
      toDateOnly(fromDateOnly(existing.date)),
    );
    await this.assertDayIsEditable(userId, toDateOnly(input.date));

    const updated = await this.salesVisitRepository.update(visitId, {
      date: toDateOnly(input.date),
      visitedAt: this.toVisitedAt(input.date, input.time),
      firmName: input.firmName.trim(),
      address: input.address,
      meetingType: input.meetingType,
      employeeCount: input.employeeCount,
      contactName: input.contactName.trim(),
      contactTitle: input.contactTitle,
      phone: input.phone,
      email: input.email,
      notes: input.notes,
      potentialJobs: input.potentialJobs,
      services: input.services,
    });

    return this.serialize(updated);
  }

  async remove(userId: number, visitId: number): Promise<void> {
    const visit = await this.findOwnedVisitOrThrow(userId, visitId);
    await this.assertDayIsEditable(
      userId,
      toDateOnly(fromDateOnly(visit.date)),
    );

    await this.salesVisitRepository.delete(visitId);
  }
  async submitDay(userId: number, date: string): Promise<MySalesVisitDay> {
    const dbDate = toDateOnly(date);
    await this.assertDayIsEditable(userId, dbDate);

    const visits = await this.salesVisitRepository.findByRepAndDate(
      userId,
      dbDate,
    );

    if (visits.length === 0) {
      throw new AppError("Göndermek için en az bir ziyaret girilmelidir.", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: "SALES_VISIT_DAY_EMPTY",
      });
    }

    await this.salesVisitRepository.submitDay(userId, dbDate, new Date());

    return this.getMyDay(userId, date);
  }

  private async assertDayIsEditable(userId: number, date: Date): Promise<void> {
    const day = await this.salesVisitRepository.findDayStatus(userId, date);

    if (day?.status === "SUBMITTED") {
      throw new AppError("Bu günün raporu gönderildi, değiştirilemez.", {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "SALES_VISIT_DAY_SUBMITTED",
      });
    }
  }

  private async findOwnedVisitOrThrow(
    userId: number,
    visitId: number,
  ): Promise<SalesVisitWithRep> {
    const visit = await this.salesVisitRepository.findById(visitId);

    if (!visit || visit.repId !== userId) {
      throw new AppError("Ziyaret bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "SALES_VISIT_NOT_FOUND",
      });
    }

    return visit;
  }

  private toVisitedAt(date: string, time: string): Date {
    return new Date(`${date}T${time}:00+03:00`);
  }

  private serialize(visit: SalesVisitWithRep): SalesVisitItem {
    return {
      id: visit.id,
      date: fromDateOnly(visit.date),
      visitedAt: visit.visitedAt.toISOString(),
      rep: visit.rep,
      firmName: visit.firmName,
      address: visit.address,
      meetingType: visit.meetingType,
      employeeCount: visit.employeeCount,
      contactName: visit.contactName,
      contactTitle: visit.contactTitle,
      phone: visit.phone,
      email: visit.email,
      notes: visit.notes,
      potentialJobs: visit.potentialJobs,
      services: visit.services,
      isRead: visit.isRead,
    };
  }
  async list(from: string, to: string): Promise<SalesVisitItem[]> {
    const visits = await this.salesVisitRepository.findBetweenDates(
      toDateOnly(from),
      toDateOnly(to),
    );

    return visits.map((visit) => this.serialize(visit));
  }

  async search(query: string): Promise<SalesVisitItem[]> {
    const normalizedQuery = query.trim();

    const serviceByCode: Record<string, SalesService> = {
      YTB: "YTB",
      STS: "STS",
      OSGB: "OSGB",
      MARKA: "MARKA",
      YURT_DISI_MARKA: "YURT_DISI_MARKA",
      ISO: "ISO",
      CE_TSE: "CE_TSE",
      KVKK: "KVKK",
      KOSGEB: "KOSGEB",
      KARBON: "KARBON",
    };

    const serviceByLabel: Record<string, SalesService> = {
      "yurt dışı marka": "YURT_DISI_MARKA",
      "ce-tse": "CE_TSE",
      "yurt disi marka": "YURT_DISI_MARKA",
    };

    const service =
      serviceByCode[normalizedQuery.toLocaleUpperCase("en-US")] ??
      serviceByLabel[normalizedQuery.toLocaleLowerCase("tr-TR")];

    const visits = await this.salesVisitRepository.search(
      normalizedQuery,
      service,
    );

    return visits.map((visit) => this.serialize(visit));
  }

  async firmHistory(firmName: string): Promise<SalesVisitItem[]> {
    const visits = await this.salesVisitRepository.findByFirmName(firmName);

    return visits.map((visit) => this.serialize(visit));
  }
  async getTeamDay(date: string): Promise<TeamMemberDay[]> {
    const dbDate = toDateOnly(date);

    const [members, dayStatuses, visitCounts] = await Promise.all([
      this.salesVisitRepository.findSalesTeam(),
      this.salesVisitRepository.findDayStatusesByDate(dbDate),
      this.salesVisitRepository.countVisitsByRepForDate(dbDate),
    ]);

    const statusByRep = new Map(dayStatuses.map((d) => [d.userId, d]));
    const countByRep = new Map(visitCounts.map((c) => [c.repId, c.count]));

    return members.map((user) => {
      const dayStatus = statusByRep.get(user.id);
      const visitCount = countByRep.get(user.id) ?? 0;

      return {
        user,
        status: dayStatus?.status ?? (visitCount > 0 ? "DRAFT" : "NONE"),
        visitCount,
        submittedAt: dayStatus?.submittedAt?.toISOString() ?? null,
      };
    });
  }
  async getUnreadCount(): Promise<number> {
  return this.salesVisitRepository.countUnread();
}
  async markRead(visitId: number): Promise<void> {
    const visit = await this.salesVisitRepository.findById(visitId);

    if (!visit) {
      throw new AppError("Ziyaret bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "SALES_VISIT_NOT_FOUND",
      });
    }

    await this.salesVisitRepository.markRead(visitId);
  }
}
