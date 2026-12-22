"use client";

import { useEffect, useState } from "react";
import { FileSpreadsheet } from "lucide-react";

import { saveBlob } from "@/app/(dashboard)/_components/visitors/visitor-day-data";
import { Button } from "@/components/ui/button";
import {
    fetchCallDailyReportFile,
    fetchCallDailyReports,
    markCallReportsSeen,
    type CallDailyReport,
} from "@/lib/calls";
import { cn } from "@/lib/utils";
import { visitTime } from "@/lib/visitors";

const dayFmt = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
});

function mailText(report: CallDailyReport): string {
    if (report.mailStatus === "SENT" && report.mailedAt) return `E-posta gitti · ${visitTime(report.mailedAt)}`;
    if (report.mailStatus === "FAILED") return "E-posta gönderilemedi";
    if (report.mailStatus === "OFF") return "E-posta gönderimi kapalı";
    return "E-posta gönderiliyor";
}

/** Her akşam e-postayla giden günlük Excel'ler; buradan aynı dosya indirilir */
export function CallDailyReports() {
    const [reports, setReports] = useState<CallDailyReport[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    useEffect(() => {
        let cancelled = false;
        fetchCallDailyReports()
            .then((list) => {
                if (cancelled) return;
                setReports(list);
                // Görüldü sayılmazsa bildirim yalnızca zilde kalır; hata gösterilmez
                void markCallReportsSeen().catch(() => undefined);
            })
            .catch((err) => {
                if (!cancelled) setError(err instanceof Error ? err.message : "Raporlar yüklenemedi.");
            });
        return () => {
            cancelled = true;
        };
    }, []);

    async function download(report: CallDailyReport) {
        setBusyId(report.id);
        setError(null);
        try {
            saveBlob(await fetchCallDailyReportFile(report.id), report.fileName);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Rapor indirilemedi.");
        } finally {
            setBusyId(null);
        }
    }

    return (
        <div className="flex flex-col">
            {error && <p className="px-4 py-3 text-sm text-destructive">{error}</p>}
            {reports === null ? (
                !error && <p className="px-4 py-6 text-sm text-muted-foreground">Yükleniyor...</p>
            ) : reports.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-muted-foreground">Henüz akşam raporu yok.</p>
            ) : (
                <ul className="divide-y divide-border">
                    {reports.map((report) => (
                        <li key={report.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm">
                            <div className="flex min-w-[220px] flex-1 flex-col">
                                <span className="font-medium">{dayFmt.format(new Date(`${report.date}T00:00:00Z`))}</span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                    {report.callCount === 0 ? "Arama yok" : `${report.callCount} arama`}
                                    {report.callbackCount > 0 && ` · ${report.callbackCount} geri aranacak`}
                                </span>
                            </div>
                            <span
                                className={cn(
                                    "text-xs",
                                    report.mailStatus === "FAILED" ? "text-destructive" : "text-muted-foreground",
                                )}
                            >
                                {mailText(report)}
                            </span>
                            <Button
                                variant="outline"
                                size="default"
                                disabled={busyId === report.id}
                                onClick={() => void download(report)}
                            >
                                <FileSpreadsheet aria-hidden />
                                Excel
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
