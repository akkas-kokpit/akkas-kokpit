import { readFile } from "node:fs/promises";

import { AppError } from "../errors/app-error.js";
import type {
  CheckupReportRepository,
  ReportApprovalRow,
  ReportFileRow,
} from "../repositories/checkup-report.repository.js";
import type { CheckupService } from "./checkup.service.js";
import type {
  CheckupReportApprovalItem,
  CheckupReportFileItem,
  CheckupReportState,
} from "../types/checkup-report.js";
import {
  detectCoverLogoType,
  saveCoverLogo,
  type CoverLogoMime,
} from "../utils/checkup-report/cover-logo.js";
import { checkupDataHash, isCheckupDataChanged } from "../utils/checkup-report/data-hash.js";
import {
  BRAND_PLACEHOLDER,
  buildCheckupReportDocx,
  extractBrandSection,
  isBrandSectionEmpty,
  readDocxText,
} from "../utils/checkup-report/docx.js";
import {
  DOCX_MIME,
  PdfConverterMissingError,
  convertDocxToPdf,
  removeReportFile,
  reportFilePath,
  safeFileBaseName,
  saveReportFile,
} from "../utils/checkup-report/storage.js";
import { reportStatusOf } from "../utils/checkup-report/status.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { cleanFileName } from "../utils/report-storage.js";

export type ReportDownload = {
  path: string;
  fileName: string;
  mimeType: string;
};

/** Büyük/küçük harf, Türkçe karakter, boşluk ve noktalama farklarını yok sayar */
function normalizeForSearch(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]/g, "");
}

export class CheckupReportService {
  constructor(
    private readonly reportRepository: CheckupReportRepository,
    private readonly checkupService: CheckupService,
  ) {}

  async getState(checkupId: number): Promise<CheckupReportState> {
    const checkup = await this.checkupService.get(checkupId); // firma yoksa 404

    const [files, approval, logo] = await Promise.all([
      this.reportRepository.listFiles(checkupId),
      this.reportRepository.latestApproval(checkupId),
      this.reportRepository.findCoverLogo(checkupId),
    ]);
    const latestHash = files[0]?.sourceDataHash ?? null;

    return {
      status: reportStatusOf(files[0]?.id ?? null, approval?.sourceFileId ?? null),
      files: files.map(serializeFile),
      approval: approval ? serializeApproval(approval) : null,
      isOutdated: isCheckupDataChanged(latestHash, checkup),
      coverLogo:
        logo?.coverLogoStoredName && logo.coverLogoUpdatedAt
          ? { updatedAt: logo.coverLogoUpdatedAt.toISOString() }
          : null,
    };
  }

  // -------------------------------------------------------------
  // Kapak logosu
  // -------------------------------------------------------------

  /** Firmanın logosunu yükler; eskisi varsa yerine geçer. */
  async uploadCoverLogo(checkupId: number, file: Express.Multer.File): Promise<CheckupReportState> {
    await this.checkupService.get(checkupId); // firma yoksa 404

    const mimeType = detectCoverLogoType(file.buffer);
    if (!mimeType) {
      throw new AppError("Dosya geçerli bir PNG ya da JPG resmi değil.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "INVALID_IMAGE",
      });
    }

    const previous = await this.reportRepository.findCoverLogo(checkupId);
    const storedName = await saveCoverLogo(file.buffer, mimeType);
    try {
      await this.reportRepository.setCoverLogo(checkupId, { storedName, mimeType });
    } catch (error) {
      await removeReportFile(storedName);
      throw error;
    }
    if (previous?.coverLogoStoredName) await removeReportFile(previous.coverLogoStoredName);

    return this.getState(checkupId);
  }

  async removeCoverLogo(checkupId: number): Promise<CheckupReportState> {
    await this.checkupService.get(checkupId);
    const previous = await this.reportRepository.findCoverLogo(checkupId);
    await this.reportRepository.setCoverLogo(checkupId, null);
    if (previous?.coverLogoStoredName) await removeReportFile(previous.coverLogoStoredName);
    return this.getState(checkupId);
  }

  /** Önizleme için logo dosyası */
  async getCoverLogoFile(checkupId: number): Promise<ReportDownload> {
    const logo = await this.reportRepository.findCoverLogo(checkupId);
    if (!logo?.coverLogoStoredName || !logo.coverLogoMimeType) {
      throw new AppError("Bu firma için logo yüklenmemiş.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "COVER_LOGO_NOT_FOUND",
      });
    }
    return {
      path: reportFilePath(logo.coverLogoStoredName),
      fileName: logo.coverLogoMimeType === "image/png" ? "firma-logosu.png" : "firma-logosu.jpg",
      mimeType: logo.coverLogoMimeType,
    };
  }

  /** Kapak için logo içeriği; dosya okunamazsa rapor logosuz hazırlanır */
  private async readCoverLogo(
    checkupId: number,
  ): Promise<{ data: Buffer; mimeType: CoverLogoMime } | null> {
    const logo = await this.reportRepository.findCoverLogo(checkupId);
    if (!logo?.coverLogoStoredName) return null;
    try {
      const data = await readFile(reportFilePath(logo.coverLogoStoredName));
      const mimeType = detectCoverLogoType(data);
      return mimeType ? { data, mimeType } : null;
    } catch {
      return null;
    }
  }

  /**
   * Kayıtlı firma bilgilerinden Word raporu hazırlar (saklanmaz).
   * Markacı bunu indirir, sonuna marka durum raporunu ekleyip yükler.
   */
  async buildDraft(checkupId: number): Promise<{
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    /** carried: önceki sürümün marka bölümü taşındı; missing: taşınamadı; none: önceki sürüm yok */
    brandSection: "carried" | "missing" | "none";
  }> {
    const checkup = await this.checkupService.get(checkupId);

    // Daha önce yüklenmiş bir sürüm varsa marka bölümü oradan taşınır
    const latest = await this.reportRepository.latestFile(checkupId);
    let brand = null;
    if (latest) {
      try {
        brand = await extractBrandSection(await readFile(reportFilePath(latest.storedName)));
      } catch {
        brand = null;
      }
    }

    return {
      buffer: await buildCheckupReportDocx(
        checkup,
        new Date(),
        brand,
        await this.readCoverLogo(checkupId),
      ),
      fileName: `${safeFileBaseName(checkup.companyName)} - Firma Analiz Raporu.docx`,
      mimeType: DOCX_MIME,
      brandSection: !latest ? "none" : brand ? "carried" : "missing",
    };
  }

  /** Marka durum raporu eklenmiş Word dosyasını yeni sürüm olarak kaydeder. */
  async upload(
    checkupId: number,
    file: Express.Multer.File,
    force: boolean,
    userId: number,
  ): Promise<CheckupReportState> {
    const checkup = await this.checkupService.get(checkupId);
    const text = await readDocxText(file.buffer);

    if (text === null) {
      throw new AppError(
        "Dosya açılamadı. Geçerli bir Word (.docx) dosyası olduğundan emin olun.",
        { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code: "INVALID_DOCX" },
      );
    }

    // Marka durum bölümü doldurulmadan yüklenmesin (sarı satır duruyorsa)
    if (text.includes(BRAND_PLACEHOLDER.slice(1, 40))) {
      throw new AppError(
        "Yüklediğiniz Word'de marka durum bölümü doldurulmamış: sondaki sarı \"Marka durum raporu buraya eklenecektir\" satırı duruyor. Marka durum bölümünü doldurup bu satırı sildikten sonra tekrar yükleyin.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_BRAND_MISSING",
        },
      );
    }

    // Sarı satır silinmiş ama yerine marka bölümü eklenmemişse
    if (await isBrandSectionEmpty(file.buffer)) {
      throw new AppError(
        "Yüklediğiniz Word'de \"MARKA DURUM RAPORU\" başlığının altı boş. Marka durum bölümünü ekledikten sonra tekrar yükleyin.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_BRAND_MISSING",
        },
      );
    }

    // Başka firmanın raporu yanlışlıkla yüklenmesin
    if (
      !force &&
      !normalizeForSearch(text).includes(normalizeForSearch(checkup.companyName))
    ) {
      throw new AppError(
        `Yüklenen dosyada "${checkup.companyName}" firma adı geçmiyor. Başka bir firmanın raporu olabilir.`,
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_COMPANY_MISMATCH",
        },
      );
    }

    const { storedName, size } = await saveReportFile(file.buffer, "docx");

    try {
      await this.reportRepository.createFile({
        checkupId,
        kind: "UPLOADED",
        sourceDataHash: checkupDataHash(checkup),
        fileName:
          safeFileBaseName(cleanFileName(file.originalname).replace(/\.docx$/i, "")) +
          ".docx",
        storedName,
        size,
        createdById: userId,
      });
    } catch (error) {
      await removeReportFile(storedName);
      throw error;
    }

    return this.getState(checkupId);
  }

  /**
   * Son Word sürümünü onaylar ve PDF'e çevirir.
   * fileId, kullanıcının ekranda gördüğü sürümdür; bu arada yeni sürüm
   * yüklendiyse yanlış dosya onaylanmasın diye işlem durdurulur.
   */
  async approve(
    checkupId: number,
    fileId: number,
    userId: number,
  ): Promise<CheckupReportState> {
    const checkup = await this.checkupService.get(checkupId);
    const latest = await this.reportRepository.latestFile(checkupId);

    if (!latest) {
      throw new AppError("Onaylanacak rapor bulunamadı. Önce hazırlanan raporu yükleyin.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "REPORT_NOT_FOUND",
      });
    }

    if (latest.id !== fileId) {
      throw new AppError(
        "Bu arada raporun yeni bir sürümü yüklendi. Sayfayı yenileyip son sürümü kontrol ettikten sonra onaylayın.",
        { statusCode: HTTP_STATUS.CONFLICT, code: "REPORT_VERSION_CHANGED" },
      );
    }

    // Rapor yüklendikten sonra firma bilgileri değiştiyse eski bilgilerle PDF çıkmasın
    if (isCheckupDataChanged(latest.sourceDataHash, checkup)) {
      throw new AppError(
        "Rapor yüklendikten sonra firma bilgileri değişti. Raporu güncel bilgilerle yeniden hazırlayıp yükledikten sonra onaylayın.",
        { statusCode: HTTP_STATUS.CONFLICT, code: "REPORT_OUTDATED" },
      );
    }

    const current = await this.reportRepository.latestApproval(checkupId);
    if (current?.sourceFileId === latest.id) {
      throw new AppError("Bu sürüm zaten onaylandı.", {
        statusCode: HTTP_STATUS.CONFLICT,
        code: "REPORT_ALREADY_APPROVED",
      });
    }

    const text = await readDocxText(await readFile(reportFilePath(latest.storedName)));
    if (text?.includes(BRAND_PLACEHOLDER.slice(1, 40))) {
      throw new AppError(
        "Raporda \"Marka durum raporu buraya eklenecektir\" yazısı duruyor. Marka durum raporu eklenip bu satır silindikten sonra Word tekrar yüklenmeli.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_BRAND_MISSING",
        },
      );
    }

    let pdf: { storedName: string; size: number };
    try {
      pdf = await convertDocxToPdf(latest.storedName);
    } catch (error) {
      // Asıl sebep backend terminaline yazılır; kullanıcıya sade mesaj gösterilir
      console.error("[checkup-pdf] PDF'e çevirme başarısız:", error);
      throw new AppError(
        error instanceof PdfConverterMissingError
          ? "PDF servisi (Gotenberg) çalışmıyor. Yerelde \"docker compose up -d\" ile başlatın; sunucudaysa sistem yöneticisine bildirin."
          : "Rapor PDF'e çevrilemedi. Word dosyasını kontrol edip tekrar deneyin.",
        {
          statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
          code: "REPORT_PDF_FAILED",
        },
      );
    }

    try {
      await this.reportRepository.createApproval({
        checkupId,
        sourceFileId: latest.id,
        pdfFileName: `${safeFileBaseName(checkup.companyName)} - Firma Analiz Raporu.pdf`,
        pdfStoredName: pdf.storedName,
        size: pdf.size,
        approvedById: userId,
      });
    } catch (error) {
      await removeReportFile(pdf.storedName);
      throw error;
    }

    return this.getState(checkupId);
  }

  async getWordFile(checkupId: number, fileId: number): Promise<ReportDownload> {
    const file = await this.reportRepository.findFile(checkupId, fileId);
    if (!file) {
      throw new AppError("Rapor dosyası bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "REPORT_FILE_NOT_FOUND",
      });
    }

    return {
      path: reportFilePath(file.storedName),
      fileName: file.fileName,
      mimeType: DOCX_MIME,
    };
  }

  async getApprovedPdf(checkupId: number): Promise<ReportDownload> {
    const approval = await this.reportRepository.latestApproval(checkupId);
    if (!approval) {
      throw new AppError("Bu firmanın onaylanmış raporu yok.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "REPORT_NOT_APPROVED",
      });
    }

    return {
      path: reportFilePath(approval.pdfStoredName),
      fileName: approval.pdfFileName,
      mimeType: "application/pdf",
    };
  }
}

function serializeFile(row: ReportFileRow): CheckupReportFileItem {
  return {
    id: row.id,
    kind: row.kind,
    fileName: row.fileName,
    size: row.size,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
  };
}

function serializeApproval(row: ReportApprovalRow): CheckupReportApprovalItem {
  return {
    id: row.id,
    sourceFileId: row.sourceFileId,
    pdfFileName: row.pdfFileName,
    size: row.size,
    approvedAt: row.approvedAt.toISOString(),
    approvedBy: row.approvedBy,
  };
}
