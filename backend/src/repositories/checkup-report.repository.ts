import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

const fileInclude = {
  createdBy: { select: personSelect },
} satisfies Prisma.CheckupReportFileInclude;

const approvalInclude = {
  approvedBy: { select: personSelect },
} satisfies Prisma.CheckupReportApprovalInclude;

export type ReportFileRow = Prisma.CheckupReportFileGetPayload<{
  include: typeof fileInclude;
}>;

export type ReportApprovalRow = Prisma.CheckupReportApprovalGetPayload<{
  include: typeof approvalInclude;
}>;

export class CheckupReportRepository {
  /** Word sürümleri, en yeni önce */
  listFiles(checkupId: number): Promise<ReportFileRow[]> {
    return prisma.checkupReportFile.findMany({
      where: { checkupId },
      include: fileInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  findFile(checkupId: number, fileId: number): Promise<ReportFileRow | null> {
    return prisma.checkupReportFile.findFirst({
      where: { id: fileId, checkupId },
      include: fileInclude,
    });
  }

  latestFile(checkupId: number): Promise<ReportFileRow | null> {
    return prisma.checkupReportFile.findFirst({
      where: { checkupId },
      include: fileInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  createFile(
    data: Prisma.CheckupReportFileUncheckedCreateInput,
  ): Promise<ReportFileRow> {
    return prisma.checkupReportFile.create({ data, include: fileInclude });
  }

  latestApproval(checkupId: number): Promise<ReportApprovalRow | null> {
    return prisma.checkupReportApproval.findFirst({
      where: { checkupId },
      include: approvalInclude,
      orderBy: [{ approvedAt: "desc" }, { id: "desc" }],
    });
  }

  createApproval(
    data: Prisma.CheckupReportApprovalUncheckedCreateInput,
  ): Promise<ReportApprovalRow> {
    return prisma.checkupReportApproval.create({ data, include: approvalInclude });
  }

  /** Kapaktaki firma logosu */
  findCoverLogo(checkupId: number) {
    return prisma.checkup.findUnique({
      where: { id: checkupId },
      select: { coverLogoStoredName: true, coverLogoMimeType: true, coverLogoUpdatedAt: true },
    });
  }

  /** Logoyu kaydeder (null: kaldırır) */
  async setCoverLogo(
    checkupId: number,
    logo: { storedName: string; mimeType: string } | null,
  ): Promise<void> {
    await prisma.checkup.update({
      where: { id: checkupId },
      data: {
        coverLogoStoredName: logo?.storedName ?? null,
        coverLogoMimeType: logo?.mimeType ?? null,
        coverLogoUpdatedAt: logo ? new Date() : null,
      },
    });
  }

  /** Firma silinmeden önce diskteki dosyaları temizlemek için */
  async storedNames(checkupId: number): Promise<string[]> {
    const [files, approvals, logo] = await Promise.all([
      prisma.checkupReportFile.findMany({
        where: { checkupId },
        select: { storedName: true },
      }),
      prisma.checkupReportApproval.findMany({
        where: { checkupId },
        select: { pdfStoredName: true },
      }),
      this.findCoverLogo(checkupId),
    ]);

    return [
      ...files.map((file) => file.storedName),
      ...approvals.map((approval) => approval.pdfStoredName),
      ...(logo?.coverLogoStoredName ? [logo.coverLogoStoredName] : []),
    ];
  }
}
