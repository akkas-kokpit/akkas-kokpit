-- Proje Yönetimi işlemleri denetim kaydına (AuditLog) yazılır.
-- Mevcut AuditModule enum'una yalnızca iki değer eklenir; tablo değişmez.
ALTER TYPE "AuditModule" ADD VALUE IF NOT EXISTS 'PROJECT';
ALTER TYPE "AuditModule" ADD VALUE IF NOT EXISTS 'PROJECT_TASK';
