import type { VisitorService } from "./visitor.service.js";

/** Kontrol aralığı: otomatik çıkış en geç bu kadar gecikmeyle yapılır */
const CHECK_EVERY_MS = 5 * 60 * 1000;

/**
 * Ziyaretçi otomatik çıkışı: lokasyonun otomatik çıkış saati geçmiş açık
 * ziyaretleri kapatır (Ziyaretçi Ayarları > lokasyon). Saat boşsa o lokasyonda
 * çalışmaz. .env'de VISITOR_JOBS=off yazılırsa hiç çalışmaz.
 */
export function startVisitorJobs(service: VisitorService): void {
    if (process.env.VISITOR_JOBS === "off") {
        console.info("[ziyaretçi] Otomatik çıkış kapalı (VISITOR_JOBS=off).");
        return;
    }

    let running = false;

    async function check(): Promise<void> {
        if (running) return;
        running = true;

        try {
            const closed = await service.autoCheckout();
            if (closed > 0) console.info(`[ziyaretçi] ${closed} ziyaret otomatik çıkışla kapatıldı.`);
        } catch (error) {
            console.error("[ziyaretçi] Otomatik çıkış yapılamadı:", error);
        } finally {
            running = false;
        }
    }

    // Sunucu açılır açılmaz değil, bir dakika sonra başlar
    setTimeout(() => void check(), 60_000).unref();
    setInterval(() => void check(), CHECK_EVERY_MS).unref();
}