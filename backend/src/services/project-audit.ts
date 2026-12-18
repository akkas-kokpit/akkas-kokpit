import type {
  AuditAction,
  ProjectMemberRole,
  TaskPriority,
  TaskStatus,
} from "../generated/prisma/client.js";
import type { TaskEventInput } from "../repositories/project.repository.js";
import { auditLogService } from "./audit-log.service.js";

/**
 * Proje Yönetimi denetim kayıtları (AuditLog). Kişi kartı ve oturum
 * kayıtlarıyla aynı tabloya, aynı biçimde yazılır: "Bölüm: açıklama".
 * - PROJECT: proje, üye, ekip ve etiket işlemleri (entityId = proje id)
 * - PROJECT_TASK: görev, yorum ve dosya işlemleri (entityId = görev id)
 * Kayıt yazılamazsa işlem durmaz; hata sunucu günlüğüne düşer.
 */

export type ProjectAuditModule = "PROJECT" | "PROJECT_TASK";

export const AUDIT_STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: "Yapılacak",
  IN_PROGRESS: "Devam ediyor",
  IN_REVIEW: "İncelemede",
  DONE: "Tamamlandı",
  CANCELLED: "İptal",
};

export const AUDIT_PRIORITY_LABELS: Record<TaskPriority, string> = {
  LOW: "Düşük",
  NORMAL: "Normal",
  HIGH: "Yüksek",
  URGENT: "Acil",
};

export const AUDIT_ROLE_LABELS: Record<ProjectMemberRole, string> = {
  MANAGER: "Proje yöneticisi",
  MEMBER: "Üye",
};

export async function writeProjectAudit(input: {
  actorId: number;
  ip?: string | null;
  action: AuditAction;
  module: ProjectAuditModule;
  entityId: number;
  section: string;
  description: string;
}): Promise<void> {
  try {
    await auditLogService.create({
      userId: input.actorId,
      action: input.action,
      module: input.module,
      entityId: input.entityId,
      details: `${input.section}: ${input.description}`,
      ipAddress: input.ip ?? null,
    });
  } catch (error) {
    console.error("Proje audit log kaydedilemedi:", error);
  }
}

/** "2026-12-20" → "20.12.2026", boşsa "Boş" */
function auditDate(value: string | null | undefined): string {
  if (!value) return "Boş";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

/**
 * Görev düzenlemesinde neyin değiştiği (hareket geçmişine yazılan olaylardan).
 * Açıklamanın kendisi kayda yazılmaz, yalnızca değiştiği.
 */
export function describeTaskChanges(
  events: TaskEventInput[],
  names: { from: string | null; to: string | null },
): string {
  const parts = events.map((event) => {
    switch (event.type) {
      case "TITLE_CHANGED":
        return `Başlık (${event.fromValue ?? "Boş"} → ${event.toValue ?? "Boş"})`;
      case "DESCRIPTION_CHANGED":
        return "Açıklama";
      case "PRIORITY_CHANGED":
        return `Öncelik (${AUDIT_PRIORITY_LABELS[event.fromValue as TaskPriority] ?? event.fromValue} → ${
          AUDIT_PRIORITY_LABELS[event.toValue as TaskPriority] ?? event.toValue
        })`;
      case "ASSIGNED":
        return `Atanan kişi (${names.from ?? "Atanmadı"} → ${names.to ?? "Atanmadı"})`;
      case "START_DATE_CHANGED":
        return `Başlangıç tarihi (${auditDate(event.fromValue)} → ${auditDate(event.toValue)})`;
      case "DUE_DATE_CHANGED":
        return `Son tarih (${auditDate(event.fromValue)} → ${auditDate(event.toValue)})`;
      case "LABELS_CHANGED":
        return "Etiketler";
      default:
        return event.type;
    }
  });

  return `Değişenler: ${parts.join(", ")}.`;
}
