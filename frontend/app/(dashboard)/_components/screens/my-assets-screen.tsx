"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, FileText, History, Info, Loader2, Package } from "lucide-react";

import { fetchMyAssets, type PersonAssetPeriod } from "@/lib/personnel";
import {
    Badge,
    SwapBadge,
    dateLabel,
    daysSince,
    openMyAssetReport,
    readableError,
} from "@/app/(dashboard)/_components/assets/asset-ui";

/** Demirbaş Yönetimi → Zimmetlerim: kişinin kendi zimmetleri, yalnızca görüntüleme */
export function MyAssetsScreen() {
    const [periods, setPeriods] = useState<PersonAssetPeriod[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busyEventId, setBusyEventId] = useState<number | null>(null);
    const [reportError, setReportError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            setPeriods(await fetchMyAssets());
        } catch (error) {
            setLoadError(readableError(error));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const { current, past, missingCount } = useMemo(() => {
        const current = periods
            .filter((p) => p.isCurrent)
            .sort((a, b) => (b.assignment.date ?? "").localeCompare(a.assignment.date ?? ""));
        const past = periods
            .filter((p) => !p.isCurrent)
            .sort((a, b) => (b.return?.date ?? "").localeCompare(a.return?.date ?? ""));
        return { current, past, missingCount: current.filter((p) => !p.assignment.reportFileName).length };
    }, [periods]);

    async function openReport(assetId: number, eventId: number, fileName: string | null) {
        setReportError(null);
        setBusyEventId(eventId);
        try {
            await openMyAssetReport(assetId, eventId, fileName);
        } catch (error) {
            setReportError(`Tutanak açılamadı: ${readableError(error)}`);
        } finally {
            setBusyEventId(null);
        }
    }

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
                <h1 className="text-[22px] font-semibold tracking-tight sm:text-[26px]">İş Envanterim</h1>
                <p className="text-sm text-muted-foreground">Size teslim edilmiş demirbaşlar ve teslim tutanakları</p>
            </div>

            {loading ? (
                <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden /> Zimmetleriniz yükleniyor...
                </p>
            ) : loadError ? (
                <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card py-12 text-center text-sm text-destructive">
                    <p>{loadError}</p>
                    <button
                        type="button"
                        onClick={() => void load()}
                        className="inline-flex h-9 items-center rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-secondary"
                    >
                        Tekrar dene
                    </button>
                </div>
            ) : (
                <>
                    {reportError && (
                        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
                            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                            <p className="flex-1">{reportError}</p>
                        </div>
                    )}

                    {missingCount > 0 && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
                            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                            <p>
                                {missingCount} cihazın teslim tutanağı henüz sisteme yüklenmedi. İmzaladığınız tutanak
                                yüklendiğinde burada görünecek.
                            </p>
                        </div>
                    )}

                    {/* Üzerimdekiler */}
                    <section className="flex flex-col gap-3">
                        <h2 className="text-sm font-semibold">
                            Üzerimdeki demirbaşlar
                            <span className="ml-2 rounded-full bg-secondary px-1.5 text-xs tabular-nums">{current.length}</span>
                        </h2>

                        {current.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card py-12 text-center text-sm text-muted-foreground">
                                <Package className="size-6" aria-hidden />
                                Üzerinize zimmetli demirbaş bulunmuyor.
                            </div>
                        ) : (
                            <div className="overflow-x-auto rounded-xl border border-border bg-card">
                                <table className="w-full min-w-[720px] border-collapse text-[13px]">
                                    <thead>
                                        <tr className="text-left text-xs text-subtle">
                                            <th scope="col" className="py-2 pl-4 pr-3 font-medium">Demirbaş</th>
                                            <th scope="col" className="px-3 py-2 font-medium">Kategori</th>
                                            <th scope="col" className="px-3 py-2 font-medium">Teslim Tarihi</th>
                                            <th scope="col" className="px-3 py-2 font-medium">Not</th>
                                            <th scope="col" className="px-3 py-2 pr-4 font-medium">Tutanak</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {current.map((p) => (
                                            <CurrentRow
                                                key={p.assignment.eventId}
                                                period={p}
                                                busy={busyEventId === p.assignment.eventId}
                                                onOpenReport={() =>
                                                    void openReport(p.asset.id, p.assignment.eventId, p.assignment.reportFileName)
                                                }
                                            />
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>

                    {/* Geçmiş */}
                    {past.length > 0 && (
                        <section className="flex flex-col gap-3">
                            <h2 className="flex items-center gap-2 text-sm font-semibold">
                                <History className="size-4 text-muted-foreground" aria-hidden /> Daha önce kullandıklarım
                            </h2>
                            <div className="overflow-x-auto rounded-xl border border-border bg-card">
                                <table className="w-full min-w-[560px] border-collapse text-[13px]">
                                    <thead>
                                        <tr className="text-left text-xs text-subtle">
                                            <th scope="col" className="py-2 pl-4 pr-3 font-medium">Demirbaş</th>
                                            <th scope="col" className="px-3 py-2 font-medium">Kategori</th>
                                            <th scope="col" className="px-3 py-2 font-medium">Teslim</th>
                                            <th scope="col" className="px-3 py-2 pr-4 font-medium">İade</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {past.map((p) => (
                                            <tr key={p.assignment.eventId} className="border-t border-secondary text-muted-foreground">
                                                <td className="py-2 pl-4 pr-3">
                                                    <span className="font-medium text-foreground">
                                                        {p.asset.brand} {p.asset.model}
                                                    </span>
                                                    {p.asset.serialNumber && (
                                                        <span className="ml-1.5 text-[11px] tabular-nums">SN {p.asset.serialNumber}</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-xs">{p.asset.category.name}</td>
                                                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{dateLabel(p.assignment.date)}</td>
                                                <td className="whitespace-nowrap px-3 py-2 pr-4 tabular-nums">{dateLabel(p.return?.date)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    )}

                    <p className="flex items-start gap-2 text-xs text-muted-foreground">
                        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                        Listede sizde olmayan bir cihaz görüyorsanız ya da elinizdeki bir cihaz listede yoksa lütfen
                        yöneticinize ya da BT birimine bildirin.
                    </p>
                </>
            )}
        </div>
    );
}

function CurrentRow({
    period,
    busy,
    onOpenReport,
}: {
    period: PersonAssetPeriod;
    busy: boolean;
    onOpenReport: () => void;
}) {
    const { asset, assignment } = period;
    const days = assignment.date ? daysSince(assignment.date) : null;

    return (
        <tr className="border-t border-secondary align-middle">
            <td className="py-2 pl-4 pr-3">
                <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium">
                        {asset.brand} {asset.model}
                    </span>
                    {asset.serialNumber && (
                        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                            SN {asset.serialNumber}
                        </span>
                    )}
                    {assignment.replacedAsset && <SwapBadge label={assignment.replacedAsset.label} />}
                </div>
            </td>
            <td className="px-3 py-2 text-xs text-muted-foreground">{asset.category.name}</td>
            <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                {dateLabel(assignment.date)}
                {days !== null && (
                    <span className="ml-1.5 text-[11px] text-muted-foreground">
                        {days === 0 ? "bugün" : `${days} gündür sizde`}
                    </span>
                )}
            </td>
            <td className="max-w-[260px] px-3 py-2 text-xs text-muted-foreground">
                <p className="truncate" title={assignment.note ?? undefined}>
                    {assignment.note ?? "—"}
                </p>
            </td>
            <td className="whitespace-nowrap px-3 py-2 pr-4">
                {busy ? (
                    <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Açılıyor" />
                ) : assignment.reportFileName ? (
                    <button
                        type="button"
                        onClick={onOpenReport}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                    >
                        <FileText className="size-3.5" aria-hidden /> Görüntüle
                    </button>
                ) : (
                    <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                        Bekleniyor
                    </Badge>
                )}
            </td>
        </tr>
    );
}