-- Akkaş İSG, Check-Up, Talepler ve KİS işlemleri ortak işlem kaydına (AuditLog) yazılır.
ALTER TYPE "AuditModule" ADD VALUE IF NOT EXISTS 'ISG';
ALTER TYPE "AuditModule" ADD VALUE IF NOT EXISTS 'CHECKUP';
ALTER TYPE "AuditModule" ADD VALUE IF NOT EXISTS 'REQUEST';
ALTER TYPE "AuditModule" ADD VALUE IF NOT EXISTS 'CHAT';
