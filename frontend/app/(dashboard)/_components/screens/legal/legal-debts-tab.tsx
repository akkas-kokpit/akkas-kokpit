"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarCheck, FileSpreadsheet, HandCoins, Loader2, Plus, Search, Upload, Wallet } from "lucide-react";

import { StatCard } from "@/components/ui/stat-card";
import { moneyLabel } from "@/lib/legal";
import {
  CUSTOMER_STATUS_LABELS,
  DEBT_RESULT_LABELS,
  DEBT_STAGES,
  DEBT_STAGE_LABELS,
  downloadLegalDebtExcel,
  fetchLegalDebts,
  type LegalDebt,
  type LegalDebtStage,
} from "@/lib/legal-debt";
import { cn } from "@/lib/utils";

import { buttonClass, inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { LegalDebtDialog } from "./legal-debt-dialog";
import { LegalDebtImport } from "./legal-debt-import";
import { DebtStageBadge, deliveryLabel } from "./legal-debt-ui";
import { EmptyRow, dateLabel, readableError, tdClass, thClass, type NotifyFn } from "./legal-ui";

type StageFilter = LegalDebtStage | "ALL";

const STAGE_FILTERS: { value: StageFilter; label: string }[] = [
  ...DEBT_STAGES.map((value) => ({ value, label: value === "CLOSED" ? "Kapananlar" : DEBT_STAGE_LABELS[value] })),
  { value: "ALL", label: "Tümü" },
];

/** Alacak Takibi: borcunu ödemeyen müşteriler; ihtar, arabuluculuk, icra ve kapananlar listeleri */
export function LegalDebtsTab({ canManage, notify }: { canManage: boolean; notify: NotifyFn }) {
  const router = useRouter();
  const [debts, setDebts] = useState<LegalDebt[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stage, setStage] = useState<StageFilter>("NOTICE");
  const [companyId, setCompanyId] = useState("");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    try {
      const loaded = await fetchLegalDebts();
      setDebts(loaded);
      setLoadError(null);
    } catch (error) {
      setLoadError(readableError(error));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function exportExcel(rows: LegalDebt[]) {
    setExporting(true);
    try {
      await downloadLegalDebtExcel(rows.map((item) => item.id));
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setExporting(false);
    }
  }

  if (importing) {
    return (
      <LegalDebtImport
        onClose={() => setImporting(false)}
        onImported={(count) => {
          setImporting(false);
          setStage("ALL");
          notify("success", `${count} kayıt yüklendi.`);
          void load();
        }}
      />
    );
  }

  if (!debts) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-12 text-sm">
        {loadError ? (
          <>
            <p className="text-destructive">{loadError}</p>
            <button type="button" className={buttonClass} onClick={() => void load()}>
              Yeniden dene
            </button>
          </>
        ) : (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Yükleniyor…
          </p>
        )}
      </div>
    );
  }

  const companies = [...new Map(debts.map((item) => [item.company.id, item.company.name]))].sort((a, b) =>
    a[1].localeCompare(b[1], "tr"),
  );
  const query = search.trim().toLocaleLowerCase("tr");
  /** Firma ve aramaya uyanlar: kartlar ve liste sayıları bunlardan */
  const matching = debts.filter(
    (item) =>
      (!companyId || String(item.company.id) === companyId) &&
      (!query ||
        [item.debtorName, item.contact, item.lawyer?.name, item.collector?.name, item.lastNote?.text]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase("tr")
          .includes(query)),
  );
  const rows = stage === "ALL" ? matching : matching.filter((item) => item.stage === stage);
  const open = matching.filter((item) => item.stage !== "CLOSED");
  const monthLabel = new Date().toLocaleDateString("tr-TR", { month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
  const count = (value: StageFilter) =>
    value === "ALL" ? matching.length : matching.filter((item) => item.stage === value).length;

  return (
    <section className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
        <StatCard
          icon={CalendarCheck}
          tone="sky"
          label="Bu ay tahsil edilen"
          value={moneyLabel(matching.reduce((sum, item) => sum + item.collectedThisMonth, 0))}
          hint={`${monthLabel} tarihli ödemeler`}
        />
        <StatCard
          icon={Wallet}
          tone="rose"
          label="Açık dosyaların güncel bakiyesi"
          value={moneyLabel(open.reduce((sum, item) => sum + (item.balance ?? 0), 0))}
          hint="Bakiyesi girilmiş dosyalar"
        />
        <StatCard
          icon={HandCoins}
          tone="emerald"
          label="Tahsil edilen"
          value={moneyLabel(matching.reduce((sum, item) => sum + item.collected, 0))}
          hint="Bütün zamanların toplamı"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Aşama" className="flex flex-wrap gap-1.5">
          {STAGE_FILTERS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={stage === value}
              onClick={() => setStage(value)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                stage === value
                  ? "border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {label} <span className="tabular-nums">({count(value)})</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={buttonClass}
            disabled={rows.length === 0 || exporting}
            title="Ekranda görünen listeyi Excel olarak indirir"
            onClick={() => void exportExcel(rows)}
          >
            {exporting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <FileSpreadsheet className="size-4" aria-hidden />
            )}
            Excel&apos;e aktar
          </button>
          {canManage && (
            <>
              <button type="button" className={buttonClass} onClick={() => setImporting(true)}>
                <Upload className="size-4" aria-hidden />
                Excel&apos;den yükle
              </button>
              <button type="button" className={primaryButtonClass} onClick={() => setAdding(true)}>
                <Plus className="size-4" aria-hidden />
                Alacak ekle
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <select
          aria-label="Alacaklı firma"
          className={cn(inputClass, "w-64")}
          value={companyId}
          onChange={(e) => setCompanyId(e.target.value)}
        >
          <option value="">Bütün firmalarımız</option>
          {companies.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            className={cn(inputClass, "pl-8")}
            placeholder="Müşteri, kişi, telefon, not ara"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span className="text-sm text-muted-foreground">{rows.length} dosya</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[1370px] text-sm">
          <thead className="border-b border-border bg-secondary/40">
            <tr>
              <th className={thClass}>Müşteri</th>
              <th className={thClass}>Aşama</th>
              <th className={thClass}>İhtar tarihi</th>
              <th className={thClass}>Gönderildiği tarih</th>
              <th className={cn(thClass, "text-right")}>İhtar tutarı</th>
              <th className={thClass}>Tebliğ tarihi</th>
              <th className={cn(thClass, "text-right")}>Tahsil edilen</th>
              <th className={cn(thClass, "text-right")}>Güncel bakiye</th>
              <th className={thClass}>İletişim</th>
              <th className={thClass}>Son not</th>
              <th className={thClass}>Avukat / sorumlu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <EmptyRow colSpan={11}>
                {debts.length === 0
                  ? canManage
                    ? 'Henüz alacak dosyası yok. "Alacak ekle" ya da "Excel\'den yükle" ile başlayın.'
                    : "Alacak dosyası yok."
                  : "Bu listede dosya yok."}
              </EmptyRow>
            ) : (
              rows.map((item) => (
                <tr
                  key={item.id}
                  className="cursor-pointer hover:bg-secondary/50"
                  onClick={() => router.push(`/hukuk/alacak/${item.id}`)}
                >
                  <td className={cn(tdClass, "max-w-64")}>
                    <Link
                      href={`/hukuk/alacak/${item.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-primary hover:underline"
                    >
                      {item.debtorName}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {[item.company.name, item.customerStatus && CUSTOMER_STATUS_LABELS[item.customerStatus]]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </td>
                  <td className={tdClass}>
                    <DebtStageBadge stage={item.stage} />
                    <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                      {item.stageDate ? dateLabel(item.stageDate) : "Tarih girilmedi"}
                    </p>
                    {item.stage === "CLOSED" && (
                      <p className="text-xs">{item.result ? DEBT_RESULT_LABELS[item.result] : "Sonuç girilmedi"}</p>
                    )}
                  </td>
                  <td className={cn(tdClass, "whitespace-nowrap tabular-nums")}>{dateLabel(item.noticeDate)}</td>
                  <td className={cn(tdClass, "whitespace-nowrap tabular-nums")}>{dateLabel(item.noticeSentAt)}</td>
                  <td className={cn(tdClass, "whitespace-nowrap text-right tabular-nums")}>
                    {moneyLabel(item.noticeAmount)}
                  </td>
                  <td className={cn(tdClass, "whitespace-nowrap tabular-nums")}>{deliveryLabel(item)}</td>
                  <td className={cn(tdClass, "whitespace-nowrap text-right tabular-nums")}>
                    {item.collected ? moneyLabel(item.collected) : "—"}
                  </td>
                  <td className={cn(tdClass, "whitespace-nowrap text-right font-medium tabular-nums")}>
                    {moneyLabel(item.balance)}
                    {item.balanceDate && (
                      <p className="text-xs font-normal text-muted-foreground">{dateLabel(item.balanceDate)}</p>
                    )}
                  </td>
                  <td className={cn(tdClass, "max-w-48")}>
                    <p className="line-clamp-3 whitespace-pre-line break-words text-xs">{item.contact ?? "—"}</p>
                  </td>
                  <td className={cn(tdClass, "max-w-64")}>
                    {item.lastNote ? (
                      <>
                        <p className="line-clamp-2" title={item.lastNote.text}>
                          {item.lastNote.text}
                        </p>
                        <p className="text-xs text-muted-foreground">{dateLabel(item.lastNote.date)}</p>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className={tdClass}>
                    <p>{item.lawyer?.name ?? "—"}</p>
                    {item.collector && <p className="text-xs text-muted-foreground">{item.collector.name}</p>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {adding && (
        <LegalDebtDialog
          item={null}
          onClose={() => setAdding(false)}
          onSaved={(saved) => {
            // Next bu sayfayı arkada açık tutar: geri dönünce pencere açık kalmasın, liste dosyanın aşamasında olsun
            setAdding(false);
            setStage(saved.stage);
            router.push(`/hukuk/alacak/${saved.id}`);
          }}
        />
      )}
    </section>
  );
}
