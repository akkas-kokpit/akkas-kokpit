import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

const detailInclude = {
  createdBy: { select: personSelect },
  updatedBy: { select: personSelect },
} satisfies Prisma.CheckupInclude;

export type CheckupDetailRow = Prisma.CheckupGetPayload<{
  include: typeof detailInclude;
}>;

/** Liste: rapor durumunu göstermek için son Word sürümü ve son onay da gelir */
const listInclude = {
  ...detailInclude,
  reportFiles: {
    select: { id: true, sourceDataHash: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
  },
  reportApprovals: {
    select: { sourceFileId: true, approvedAt: true },
    orderBy: [{ approvedAt: "desc" }, { id: "desc" }],
    take: 1,
  },
} satisfies Prisma.CheckupInclude;

export type CheckupListRow = Prisma.CheckupGetPayload<{
  include: typeof listInclude;
}>;

export class CheckupRepository {
  /** Liste için tüm alanlar alınır (doluluk oranı hesaplanabilsin diye) */
  findAll(): Promise<CheckupListRow[]> {
    return prisma.checkup.findMany({
      include: listInclude,
      orderBy: { updatedAt: "desc" },
    });
  }

  /** Aynı ünvanla (büyük/küçük harf fark etmeksizin) kayıtlı başka firma var mı? */
  findByCompanyName(companyName: string, excludeId?: number) {
    return prisma.checkup.findFirst({
      where: {
        companyName: { equals: companyName, mode: "insensitive" },
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: { id: true },
    });
  }

  findById(id: number): Promise<CheckupDetailRow | null> {
    return prisma.checkup.findUnique({
      where: { id },
      include: detailInclude,
    });
  }

  create(
    data: Prisma.CheckupUncheckedCreateInput,
  ): Promise<CheckupDetailRow> {
    return prisma.checkup.create({ data, include: detailInclude });
  }

  async delete(id: number): Promise<void> {
    await prisma.checkup.delete({ where: { id } });
  }

  update(
    id: number,
    data: Prisma.CheckupUncheckedUpdateInput,
  ): Promise<CheckupDetailRow> {
    return prisma.checkup.update({
      where: { id },
      data,
      include: detailInclude,
    });
  }
}
