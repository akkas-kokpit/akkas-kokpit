"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, Download, Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    downloadDisclosureExcel,
    fetchDisclosureReport,
    formatDisclosureDate,
    type DisclosureReport,
} from "@/lib/disclosure";

/**
 * Aydınlatma kayıtları: aktif herkes ve güncel aydınlatma metnini okuyup
 * okumadığı. Okuma bir "onay" değil, bilgilendirmenin kaydıdır.
 */
export function DisclosureReportScreen() {
    const [report, setReport] = useState<DisclosureReport | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [onlyPending, setOnlyPending] = useState(false);
    const [query, setQuery] = useState("");
    const [exporting, setExporting] = useState(false);

    const load = useCallback(async () => {
        setError(null);
        try {
            setReport(await fetchDisclosureReport());
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : "Kayıtlar yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    const total = report?.rows.length ?? 0;
    const readCount = report?.rows.filter((r) => r.acknowledgedAt).length ?? 0;
    const percent = total ? Math.round((readCount / total) * 100) : 0;

    const rows = useMemo(() => {
        if (!report) return [];
        const q = query.trim().toLocaleLowerCase("tr-TR");
        return report.rows.filter(
            (r) =>
                (!onlyPending || !r.acknowledgedAt) &&
                (!q ||
                    r.fullName.toLocaleLowerCase("tr-TR").includes(q) ||
                    r.email.toLocaleLowerCase("tr-TR").includes(q)),
        );
    }, [report, onlyPending, query]);

    async function exportExcel() {
        if (!report) return;
        setExporting(true);
        try {
            await downloadDisclosureExcel(report, rows);
        } finally {
            setExporting(false);
        }
    }

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h1 className="text-[22px] font-semibold tracking-tight sm:text-[26px]">
                        Aydınlatma Kayıtları
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        {report ? (
                            <>
                                {report.title} · Sürüm {report.version}
                                {report.draft && (
                                    <span className="ml-2 rounded bg-amber-100 px-1.5 text-[12px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                        Taslak
                                    </span>
                                )}
                            </>
                        ) : (
                            "Kim güncel aydınlatma metnini okudu"
                        )}
                    </p>
                </div>
                <Button
                    variant="outline"
                    className="h-9 gap-2"
                    disabled={!report || rows.length === 0 || exporting}
                    onClick={() => void exportExcel()}
                >
                    {exporting ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                    ) : (
                        <Download className="size-4" aria-hidden />
                    )}
                    Excel&apos;e indir
                </Button>
            </div>

            {error && (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-warning-border border-l-4 bg-warning-muted px-4 py-3 text-sm text-warning"
                >
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span className="flex-1">{error}</span>
                    <Button size="sm" variant="outline" className="h-7" onClick={() => void load()}>
                        Tekrar dene
                    </Button>
                </div>
            )}

            {report && (
                <div className="rounded-lg border border-border bg-card px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm">
                            <span className="text-lg font-semibold tabular-nums">{readCount}</span>
                            <span className="text-muted-foreground"> / {total} kişi okudu</span>
                        </p>
                        <p className="text-sm text-muted-foreground">
                            {total - readCount > 0 ? `${total - readCount} kişi henüz okumadı` : "Herkes okudu"}
                        </p>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
                        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
                    </div>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Ad ya da e-posta ara"
                        aria-label="Kişi ara"
                        className="h-9 w-full rounded-md border border-input bg-popover pl-8 pr-3 text-sm outline-none focus:border-ring"
                    />
                </div>
                <div role="radiogroup" aria-label="Filtre" className="flex rounded-md border border-border bg-popover p-0.5">
                    {[
                        { value: false, label: "Herkes" },
                        { value: true, label: "Sadece okumayanlar" },
                    ].map((item) => (
                        <button
                            key={String(item.value)}
                            type="button"
                            role="radio"
                            aria-checked={onlyPending === item.value}
                            onClick={() => setOnlyPending(item.value)}
                            className={cn(
                                "h-8 rounded px-3 text-[13px] transition-colors",
                                onlyPending === item.value
                                    ? "bg-accent font-medium text-accent-foreground"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-border bg-card">
                <div className="max-h-[calc(100dvh-330px)] min-h-[240px] overflow-auto">
                    <table className="w-full border-collapse text-[13px]">
                        <thead className="sticky top-0 z-10 bg-card">
                            <tr className="border-b border-border text-left text-xs text-subtle">
                                <th className="px-4 py-2.5 font-medium">Ad Soyad</th>
                                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Firma / Unvan</th>
                                <th className="px-4 py-2.5 font-medium">Durum</th>
                                <th className="hidden px-4 py-2.5 font-medium lg:table-cell">IP adresi</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!report && !error ? (
                                <tr>
                                    <td colSpan={4} className="px-4 py-16 text-center text-muted-foreground">
                                        <Loader2 className="mx-auto mb-2 size-5 animate-spin" aria-hidden />
                                        Kayıtlar yükleniyor...
                                    </td>
                                </tr>
                            ) : rows.length === 0 ? (
                                <tr>
                                    <td colSpan={4} className="px-4 py-16 text-center text-muted-foreground">
                                        {onlyPending && !query ? "Herkes okudu." : "Eşleşen kişi yok."}
                                    </td>
                                </tr>
                            ) : (
                                rows.map((r) => (
                                    <tr key={r.userId} className="border-b border-border last:border-0">
                                        <td className="px-4 py-2.5">
                                            <p className="font-medium">{r.fullName}</p>
                                            <p className="text-[12px] text-muted-foreground">{r.email}</p>
                                        </td>
                                        <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                                            {[r.company, r.jobTitle].filter(Boolean).join(" · ") || "—"}
                                        </td>
                                        <td className="px-4 py-2.5">
                                            {r.acknowledgedAt ? (
                                                <span className="inline-flex flex-col">
                                                    <span className="font-medium text-emerald-700 dark:text-emerald-400">Okudu</span>
                                                    <span className="text-[12px] tabular-nums text-muted-foreground">
                                                        {formatDisclosureDate(r.acknowledgedAt)}
                                                    </span>
                                                </span>
                                            ) : (
                                                <span className="inline-flex flex-col">
                                                    <span className="font-medium text-amber-700 dark:text-amber-400">Okumadı</span>
                                                    {r.previousVersion && (
                                                        <span className="text-[12px] text-muted-foreground">
                                                            Önceki sürümü okumuştu
                                                        </span>
                                                    )}
                                                </span>
                                            )}
                                        </td>
                                        <td className="hidden px-4 py-2.5 tabular-nums text-muted-foreground lg:table-cell">
                                            {r.ipAddress ?? "—"}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}