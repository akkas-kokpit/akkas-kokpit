-- İzin türleri: SGK eksik gün kodları (06, 12, 13, 15, 19, 21) eklendi.
-- Mevcut kayıtlar değişmez: ANNUAL = 00 Senelik İzin, SICK = 01 İstirahat,
-- UNPAID = 02 Ücretsiz İzin olarak gösterilir. EXCUSE, DUTY ve OTHER eski
-- türler olarak kalır, yeni izinde seçilemez.
ALTER TYPE "LeaveType" ADD VALUE IF NOT EXISTS 'PART_TIME' BEFORE 'EXCUSE';
ALTER TYPE "LeaveType" ADD VALUE IF NOT EXISTS 'MULTIPLE' BEFORE 'EXCUSE';
ALTER TYPE "LeaveType" ADD VALUE IF NOT EXISTS 'OTHER_REASONS' BEFORE 'EXCUSE';
ALTER TYPE "LeaveType" ADD VALUE IF NOT EXISTS 'ABSENCE' BEFORE 'EXCUSE';
ALTER TYPE "LeaveType" ADD VALUE IF NOT EXISTS 'UNPAID_MATERNITY' BEFORE 'EXCUSE';
ALTER TYPE "LeaveType" ADD VALUE IF NOT EXISTS 'OTHER_UNPAID' BEFORE 'EXCUSE';
