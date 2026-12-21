-- Görev Yönetimi işlemleri denetim kaydına (AuditLog) yazılır.
-- Mevcut AuditModule enum'una yalnızca bir değer eklenir; tablo değişmez.
ALTER TYPE "AuditModule" ADD VALUE IF NOT EXISTS 'WORK_TASK';
