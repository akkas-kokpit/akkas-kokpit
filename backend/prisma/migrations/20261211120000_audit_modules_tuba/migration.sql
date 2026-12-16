-- İşlem kayıtları: Günlük rapor, İzinler, Ekipler, Cari Aktarımı, Cari Borçlar, Eğitimler, Bildirimler
ALTER TYPE "AuditModule" ADD VALUE 'DAILY_REPORT';
ALTER TYPE "AuditModule" ADD VALUE 'LEAVE';
ALTER TYPE "AuditModule" ADD VALUE 'TEAM';
ALTER TYPE "AuditModule" ADD VALUE 'CUSTOMER';
ALTER TYPE "AuditModule" ADD VALUE 'RECEIVABLE';
ALTER TYPE "AuditModule" ADD VALUE 'TRAINING';
ALTER TYPE "AuditModule" ADD VALUE 'NOTIFICATION';
