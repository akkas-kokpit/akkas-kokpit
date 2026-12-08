import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";

/**
 * Firma analiz raporu: Word taslağı → kontrol / düzeltme → onay → PDF
 *
 * NONE: henüz marka eklenmiş rapor yüklenmedi
 * DRAFT: yüklenen son Word sürümü onay bekliyor
 * APPROVED: son Word sürümü onaylandı, PDF hazır
 */
export type CheckupReportStatus = "NONE" | "DRAFT" | "APPROVED";

type Person = { id: number; firstName: string; lastName: string };

export type CheckupReportFile = {
  id: number;
  /** GENERATED: sistem oluşturdu, UPLOADED: düzeltilip yüklendi */
  kind: "GENERATED" | "UPLOADED";
  fileName: string;
  size: number;
  createdAt: string;
  createdBy: Person;
};

export type CheckupReportApproval = {
  id: number;
  sourceFileId: number;
  pdfFileName: string;
  size: number;
  approvedAt: string;
  approvedBy: Person;
};

export type CheckupReport = {
  status: CheckupReportStatus;
  /** Word sürümleri, en yeni önce. İlki geçerli taslaktır. */
  files: CheckupReportFile[];
  /** En son onay. Yeni taslak varken de eski onaylı PDF indirilebilir. */
  approval: CheckupReportApproval | null;
  /** Son rapor yüklendikten sonra firma bilgileri değişti mi */
  isOutdated: boolean;
  /** Kapaktaki firma logosu (yüklenmediyse null) */
  coverLogo: { updatedAt: string } | null;
};

/** Ekranda gösterilen durum: bilgiler değiştiyse "güncelleme gerekli" */
export type CheckupReportBadge = CheckupReportStatus | "OUTDATED";

export function reportBadgeOf(report: {
  status: CheckupReportStatus;
  isOutdated: boolean;
}): CheckupReportBadge {
  return report.isOutdated && report.status !== "NONE" ? "OUTDATED" : report.status;
}

const base = (checkupId: number) => `/checkups/${checkupId}/report`;

export async function fetchCheckupReport(checkupId: number): Promise<CheckupReport> {
  const data = await apiFetch<{ report: CheckupReport }>(base(checkupId));
  return data.report;
}

/**
 * Marka durum raporu eklenmiş Word dosyasını yükler.
 * force: dosyada firma adı geçmese de yükle (kullanıcı onayladıysa)
 */
export async function uploadCheckupReport(
  checkupId: number,
  file: File,
  force = false,
): Promise<CheckupReport> {
  const form = new FormData();
  if (force) form.append("force", "true");
  form.append("file", file);

  const data = await apiFetch<{ report: CheckupReport }>(
    `${base(checkupId)}/files`,
    { method: "POST", body: form },
  );
  return data.report;
}

export async function approveCheckupReport(
  checkupId: number,
  fileId: number,
): Promise<CheckupReport> {
  const data = await apiFetch<{ report: CheckupReport }>(
    `${base(checkupId)}/approve`,
    { method: "POST", body: JSON.stringify({ fileId }) },
  );
  return data.report;
}

/**
 * Dosyayı giriş bilgisiyle indirir.
 * Düz link kullanılamaz: giriş, Authorization başlığıyla yapılıyor.
 */
async function downloadFile(path: string, fallbackName: string): Promise<Headers> {
  let response: Response;
  try {
    const token = getAccessToken();
    response = await fetch(`${API_URL}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError(
      "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.",
      0,
      "NETWORK_ERROR",
    );
  }

  if (response.status === 401) {
    clearSession();
    window.location.replace("/login");
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(
      data?.message ?? "Dosya indirilemedi.",
      response.status,
      data?.code,
    );
  }

  // filename*=UTF-8''... başlığından gerçek adı al
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const fileName = match ? decodeURIComponent(match[1]) : fallbackName;

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return response.headers;
}

export async function downloadCheckupReportWord(
  checkupId: number,
  file: Pick<CheckupReportFile, "id" | "fileName">,
): Promise<void> {
  await downloadFile(`${base(checkupId)}/files/${file.id}`, file.fileName);
}

/**
 * Kayıtlı firma bilgilerinden anında hazırlanan Word raporu.
 * Daha önce yüklenmiş bir sürüm varsa marka bölümü oradan taşınır.
 * Dönüş: carried (taşındı), missing (taşınamadı), none (önceki sürüm yok)
 */
export async function downloadCheckupReportDraft(
  checkupId: number,
): Promise<"carried" | "missing" | "none"> {
  const headers = await downloadFile(`${base(checkupId)}/draft`, "Firma Analiz Raporu.docx");
  const value = headers.get("X-Brand-Section");
  return value === "carried" || value === "missing" ? value : "none";
}

export async function downloadCheckupReportPdf(checkupId: number): Promise<void> {
  await downloadFile(`${base(checkupId)}/pdf`, "Firma Analiz Raporu.pdf");
}

// ---------------------------------------------------------------
// Kapak logosu
// ---------------------------------------------------------------

/** Kapaktaki firma logosunu yükler (PNG ya da JPG, en fazla 2 MB) */
export async function uploadCheckupCoverLogo(checkupId: number, file: File): Promise<CheckupReport> {
  const form = new FormData();
  form.append("file", file);
  const data = await apiFetch<{ report: CheckupReport }>(`${base(checkupId)}/logo`, {
    method: "POST",
    body: form,
  });
  return data.report;
}

export async function removeCheckupCoverLogo(checkupId: number): Promise<CheckupReport> {
  const data = await apiFetch<{ report: CheckupReport }>(`${base(checkupId)}/logo`, {
    method: "DELETE",
  });
  return data.report;
}

/**
 * Önizleme için logo. Giriş bilgisiyle alınır ve tarayıcıda geçici bir adres
 * (blob:) olarak döner; işi bitince URL.revokeObjectURL ile bırakılmalı.
 */
export async function fetchCheckupCoverLogoUrl(checkupId: number): Promise<string> {
  const token = getAccessToken();
  const response = await fetch(`${API_URL}${base(checkupId)}/logo`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new ApiError("Logo alınamadı.", response.status);
  }
  return URL.createObjectURL(await response.blob());
}
