import { prisma } from "../config/env.js";
import type { Prisma, SalesService } from "../generated/prisma/client.js";

const repSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

/** Module tablosundaki Satış modülünün kodu */
const SALES_MODULE_CODE = "SATIS";

const visitInclude = {
  rep: { select: repSelect },
} satisfies Prisma.SalesVisitInclude;

export type SalesVisitWithRep = Prisma.SalesVisitGetPayload<{
  include: typeof visitInclude;
}>;

type CreateSalesVisitData = {
  date: Date;
  visitedAt: Date;
  repId: number;
  firmName: string;
  address?: string | null;
  employeeCount?: number | null;
  contactName: string;
  contactTitle?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  potentialJobs?: string | null;
  services: SalesService[];
};

type UpdateSalesVisitData = Partial<Omit<CreateSalesVisitData, "repId">>;

export class SalesVisitRepository {
  findByRepAndDate(repId: number, date: Date): Promise<SalesVisitWithRep[]> {
    return prisma.salesVisit.findMany({
      where: { repId, date },
      include: visitInclude,
      orderBy: { visitedAt: "asc" },
    });
  }

  findById(id: number): Promise<SalesVisitWithRep | null> {
    return prisma.salesVisit.findUnique({
      where: { id },
      include: visitInclude,
    });
  }

  create(data: CreateSalesVisitData): Promise<SalesVisitWithRep> {
    return prisma.salesVisit.create({
      data,
      include: visitInclude,
    });
  }

  update(id: number, data: UpdateSalesVisitData): Promise<SalesVisitWithRep> {
    return prisma.salesVisit.update({
      where: { id },
      data,
      include: visitInclude,
    });
  }
  findDayStatus(userId: number, date: Date) {
    return prisma.salesVisitDay.findUnique({
      where: {
        userId_date: { userId, date },
      },
    });
  }

  submitDay(userId: number, date: Date, submittedAt: Date) {
    return prisma.salesVisitDay.upsert({
      where: {
        userId_date: { userId, date },
      },
      create: {
        userId,
        date,
        status: "SUBMITTED",
        submittedAt,
      },
      update: {
        status: "SUBMITTED",
        submittedAt,
      },
    });
  }
  findBetweenDates(from: Date, to: Date): Promise<SalesVisitWithRep[]> {
    return prisma.salesVisit.findMany({
      where: {
        date: { gte: from, lte: to },
      },
      include: visitInclude,
      orderBy: [{ date: "desc" }, { visitedAt: "desc" }],
    });
  }

  search(query: string, service?: SalesService): Promise<SalesVisitWithRep[]> {
    const OR: Prisma.SalesVisitWhereInput[] = [
      { firmName: { contains: query, mode: "insensitive" } },
      { contactName: { contains: query, mode: "insensitive" } },
      { address: { contains: query, mode: "insensitive" } },
      { notes: { contains: query, mode: "insensitive" } },
      { potentialJobs: { contains: query, mode: "insensitive" } },
    ];

    if (service) {
      OR.push({ services: { has: service } });
    }

    return prisma.salesVisit.findMany({
      where: { OR },
      include: visitInclude,
      orderBy: [{ date: "desc" }, { visitedAt: "desc" }],
    });
  }

  findByFirmName(firmName: string): Promise<SalesVisitWithRep[]> {
    return prisma.salesVisit.findMany({
      where: {
        firmName: { equals: firmName.trim(), mode: "insensitive" },
      },
      include: visitInclude,
      orderBy: [{ date: "desc" }, { visitedAt: "desc" }],
    });
  }

  async markRead(id: number): Promise<void> {
    await prisma.salesVisit.update({
      where: { id },
      data: { isRead: true },
    });
  }
  /** Satış modülüne bağlı aktif kullanıcılar */
  findSalesTeam() {
    return prisma.user.findMany({
      where: {
        isActive: true,
        modules: {
          some: {
            module: { code: SALES_MODULE_CODE, isActive: true },
          },
        },
      },
      select: repSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  findDayStatusesByDate(date: Date) {
    return prisma.salesVisitDay.findMany({
      where: { date },
    });
  }

  async countVisitsByRepForDate(
    date: Date,
  ): Promise<Array<{ repId: number; count: number }>> {
    const rows = await prisma.salesVisit.groupBy({
      by: ["repId"],
      where: { date },
      _count: { _all: true },
    });

    return rows.map((row) => ({ repId: row.repId, count: row._count._all }));
  }
  async delete(id: number): Promise<void> {
    await prisma.salesVisit.delete({ where: { id } });
  }
}
