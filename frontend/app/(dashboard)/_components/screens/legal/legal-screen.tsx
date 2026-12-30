"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CircleAlert,
  FileSpreadsheet,
  HandCoins,
  Loader2,
  Lock,
  Plus,
  Scale,
  Search,
  Upload,
  UsersRound,
  Wallet,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

import { useSessionUser } from "@/components/auth/route-guard";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { todayString } from "@/lib/isg-tracking";
import {
  CASE_STATUS_LABELS,
  CASE_TYPE_LABELS,
  LEGAL_WARNING_DAYS,
  caseClients,
  clientNames,
  downloadLegalExcel,
  fetchLegalCases,
  fetchLegalCompanies,
  fetchLegalLawyers,
  isActiveCase,
  lawyerCovers,
  legalDueStatus,
  ownerChoiceKey,
  ownerKey,
  ownerName,
  moneyLabel,
  type LegalCase,
  type LegalCaseStatus,
  type LegalCaseType,
  type LegalCompany,
  type LegalLawyer,
  typedNames,
} from "@/lib/legal";
import { cn } from "@/lib/utils";

import { buttonClass, inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

import { LegalCaseDialog } from "./legal-case-dialog";
import { LegalCaseImport } from "./legal-case-import";
import { LegalCasesTable } from "./legal-cases-table";
import { LegalDebtsTab } from "./legal-debts-tab";
import { LegalLawyersTab } from "./legal-lawyers-tab";
import { LegalPrivateTab } from "./legal-private-tab";
import { Field, LabelOptions, NoticeBar, OwnerOptions, readableError, useNotice } from "./legal-ui";

type Tab = "cases" | "debts" | "private" | "lawyers";

/** slug: adresteki ?sekme= değeri; ayrıntıdan geri dönünce aynı sekme açılır */
const TABS: { value: Tab; slug: string; label: string; icon: typeof Scale }[] = [
  { value: "debts", slug: "alacak", label: "Alacak Takibi", icon: HandCoins },
  { value: "cases", slug: "dosyalar", label: "Hukuki Dosyalar", icon: Scale },
  { value: "private", slug: "ozel", label: "Özel Dosyalar", icon: Lock },
  { value: "lawyers", slug: "avukatlar", label: "Avukatlar", icon: UsersRound },
];

type StatusFilter = "ALL" | "ACTIVE" | "PASSIVE" | LegalCaseStatus;
/** Kartlardan gelen süzgeç */
type AlertFilter = "HEARING" | "DEADLINE" | null;

type Data = { cases: LegalCase[]; lawyers: LegalLawyer[]; companies: LegalCompany[] };

const NO_LAWYER = "none";

/**
 * Hukuk Takip: Alacak Takibi, Hukuki Dosyalar, Özel Dosyalar ve Avukatlar sekmeleri.
 * Hukuki Dosyalar'da firma (ya da müşteri) ve avukat seçilir, altında dosyalar listelenir;
 * pasife düşen dosyalar gri ve en alttadır.
 * Kartlar seçili firma ve avukata göre sayılır. Her sekme kendi izniyle açılır;
 * "herkesinki" izni olmayan kişiye backend yalnızca kendi dosyalarını gönderir.
 */
export function LegalScreen() {
  const user = useSessionUser();
  const router = useRouter();
  const canViewCases = hasPermission(user, "legal-cases:view");
  const canManage = hasPermission(user, "legal-cases:manage");
  const canManageAll = hasPermission(user, "legal-cases:manage-all");
  const canViewLawyers = hasPermission(user, "legal-lawyers:view");
  const canViewDebts = hasPermission(user, "legal-debts:view");
  const canManageDebts = hasPermission(user, "legal-debts:manage");
  const canViewPrivate = hasPermission(user, "legal-private:view");

  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Firma "3" ya da müşteri "m:Kurukahveci" (ownerKey) */
  const [owner, setOwner] = useState("");
  const [lawyerId, setLawyerId] = useState("");
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [type, setType] = useState<LegalCaseType | "">("");
  const [alert, setAlert] = useState<AlertFilter>(null);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { notice, notify, clear } = useNotice();

  const load = useCallback(async () => {
    // Alacak Takibi ve Özel Dosyalar kendi verisini yükler
    if (!canViewCases && !canViewLawyers) return;
    try {
      // Avukat listesi istenince unvanı "Avukat" olan yeni kişiler de eklenir
      const [cases, lawyers, companies] = await Promise.all([
        canViewCases ? fetchLegalCases() : [],
        fetchLegalLawyers(),
        fetchLegalCompanies(),
      ]);
      setData({ cases, lawyers, companies });
      setLoadError(null);
    } catch (error) {
      setLoadError(readableError(error));
    }
  }, [canViewCases, canViewLawyers]);

  useEffect(() => {
    // Sayfa açılınca veriler bir kez yüklenir; sonra her kayıttan sonra yenilenir
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const visible: Record<Tab, boolean> = {
    debts: canViewDebts,
    cases: canViewCases,
    private: canViewPrivate,
    lawyers: canViewLawyers,
  };
  /** Kendi dosyasını yönetenin avukat kaydı: eklediği dosyanın avukatı kendisidir */
  const ownLawyerId = data?.lawyers.find((l) => l.userId === user.id && l.selectable)?.id ?? null;
  const tabs = TABS.filter(({ value }) => visible[value]);
  const slug = useSearchParams().get("sekme");
  const tab = (tabs.find((item) => item.slug === slug) ?? tabs[0])?.value;

  /** Seçili firmaya bakan ya da orada dosyası olan avukatlar */
  const lawyerOptions = useMemo(() => {
    if (!data) return [];
    const withCase = new Set(
      data.cases.filter((c) => !owner || ownerKey(c) === owner).map((c) => c.lawyer?.id),
    );
    return data.lawyers.filter(
      (l) => withCase.has(l.id) || (l.selectable && (!owner || lawyerCovers(l, owner))),
    );
  }, [data, owner]);

  const lawyerValue =
    lawyerId === NO_LAWYER || lawyerOptions.some((l) => String(l.id) === lawyerId) ? lawyerId : "";

  /** Firma ve avukat seçimine giren dosyalar: kartlar bunları sayar */
  const scoped = useMemo(
    () =>
      (data?.cases ?? []).filter(
        (item) =>
          (!owner || ownerKey(item) === owner) &&
          (!lawyerValue || (lawyerValue === NO_LAWYER ? !item.lawyer : String(item.lawyer?.id) === lawyerValue)),
      ),
    [data, owner, lawyerValue],
  );

  const today = todayString();
  const hearingSoon = (item: LegalCase) =>
    isActiveCase(item) && legalDueStatus(item.nextHearing?.date ?? null, today) === "SOON";
  const deadlineDue = (item: LegalCase) =>
    isActiveCase(item) && ["SOON", "OVERDUE"].includes(legalDueStatus(item.nextDeadline?.dueDate ?? null, today));

  const active = scoped.filter(isActiveCase);
  const clients = useMemo(() => clientNames(data?.cases ?? []), [data]);
  const caseOwners = useMemo(() => caseClients(data?.cases ?? []), [data]);
  const typed = useMemo(() => typedNames(data?.cases ?? []), [data]);
  const query = search.trim().toLocaleLowerCase("tr");
  const matching = scoped.filter((item) => {
    if (type && item.type !== type) return false;
    if (alert === "HEARING" && !hearingSoon(item)) return false;
    if (alert === "DEADLINE" && !deadlineDue(item)) return false;
    if (status === "ACTIVE" && !isActiveCase(item)) return false;
    if (status === "PASSIVE" && !item.isPassive) return false;
    if (status !== "ALL" && status !== "ACTIVE" && status !== "PASSIVE" && item.status !== status) return false;
    if (!query) return true;
    return [item.subject, item.fileNo, item.decisionNo, item.court, item.counterparty, ownerName(item), item.lawyer?.name]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("tr")
      .includes(query);
  });
  /** Pasife düşenler en altta */
  const rows = [...matching.filter((item) => !item.isPassive), ...matching.filter((item) => item.isPassive)];
  const passiveCount = rows.filter((item) => item.isPassive).length;

  /** Kart süzgeci açar, ikinci tıklamada bütün dosyalara döner */
  function pickCard(nextStatus: StatusFilter, nextAlert: AlertFilter) {
    const isOn = status === nextStatus && alert === nextAlert;
    setStatus(isOn ? "ALL" : nextStatus);
    setAlert(isOn ? null : nextAlert);
    setType("");
  }

  async function exportExcel() {
    setExporting(true);
    try {
      await downloadLegalExcel(rows.map((item) => item.id));
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Hukuk Takip"
        description="Alacaklar, hukuki dosyalar ve özel dosyalar"
        actions={
          tab === "cases" &&
          !importing && (
            <>
              <button
                type="button"
                className={buttonClass}
                disabled={rows.length === 0 || exporting}
                onClick={() => void exportExcel()}
                title="Ekranda görünen listeyi Excel olarak indirir"
              >
                {exporting ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <FileSpreadsheet className="size-4" aria-hidden />
                )}
                <span className="hidden sm:inline">Excel&apos;e aktar</span>
              </button>
              {canManageAll && (
                <button type="button" className={buttonClass} disabled={!data} onClick={() => setImporting(true)}>
                  <Upload className="size-4" aria-hidden />
                  <span className="hidden sm:inline">Excel&apos;den yükle</span>
                </button>
              )}
              {canManage && (
                <button type="button" className={primaryButtonClass} disabled={!data} onClick={() => setAdding(true)}>
                  <Plus className="size-4" aria-hidden />
                  Dosya ekle
                </button>
              )}
            </>
          )
        }
      />

      <NoticeBar key={notice?.id} notice={notice} onClose={clear} />

      {tabs.length > 1 && (
        <div role="tablist" aria-label="Hukuk Takip bölümleri" className="flex gap-1 overflow-x-auto border-b border-border">
          {tabs.map(({ value, slug: tabSlug, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => router.replace(`/hukuk?sekme=${tabSlug}`, { scroll: false })}
              className={cn(
                "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                tab === value
                  ? "border-teal-600 text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === "debts" ? (
        <LegalDebtsTab canManage={canManageDebts} notify={notify} />
      ) : tab === "private" ? (
        <LegalPrivateTab
          canManage={hasPermission(user, "legal-private:manage")}
          canSeeAll={hasPermission(user, "legal-private:manage-all")}
          notify={notify}
        />
      ) : loadError && !data ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-10 text-center">
          <p className="text-sm text-destructive">{loadError}</p>
          <button type="button" className={buttonClass} onClick={() => void load()}>
            Yeniden dene
          </button>
        </div>
      ) : !data ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Yükleniyor…
        </div>
      ) : tab === "lawyers" ? (
        <LegalLawyersTab
          lawyers={data.lawyers}
          companies={data.companies}
          canManage={hasPermission(user, "legal-lawyers:manage")}
          notify={notify}
          reload={load}
        />
      ) : importing ? (
        <LegalCaseImport
          companies={data.companies}
          lawyers={data.lawyers}
          typed={typed}
          onClose={() => setImporting(false)}
          onImported={({ count, skipped }) => {
            setImporting(false);
            notify("success", `${count} dosya yüklendi.${skipped ? ` ${skipped} dosya zaten kayıtlıydı, atlandı.` : ""}`);
            void load();
          }}
        />
      ) : (
        <>
          <div className="grid gap-x-10 gap-y-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 sm:p-5">
            <Field label="Firma / müşteri">
              <select className={inputClass} value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">Tümü</option>
                <OwnerOptions companies={data.companies} clients={clients} />
              </select>
            </Field>
            <Field label="Avukat / hukuk bürosu">
              <select className={inputClass} value={lawyerValue} onChange={(e) => setLawyerId(e.target.value)}>
                <option value="">Tümü</option>
                {lawyerOptions.map((lawyer) => (
                  <option key={lawyer.id} value={lawyer.id}>
                    {lawyer.name}
                  </option>
                ))}
                {canManageAll && <option value={NO_LAWYER}>Avukatı belirlenmemiş</option>}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
            <StatCard
              icon={CalendarClock}
              tone="amber"
              label={`${LEGAL_WARNING_DAYS} gün içinde duruşma`}
              value={active.filter(hearingSoon).length}
              hint="Aktif dosyalar"
              active={alert === "HEARING"}
              onClick={() => pickCard("ACTIVE", "HEARING")}
            />
            <StatCard
              icon={CircleAlert}
              tone="rose"
              label="Yaklaşan / geçen son tarih"
              value={active.filter(deadlineDue).length}
              hint={`${LEGAL_WARNING_DAYS} gün içinde ya da gecikmiş`}
              active={alert === "DEADLINE"}
              onClick={() => pickCard("ACTIVE", "DEADLINE")}
            />
            <StatCard
              icon={Wallet}
              tone="violet"
              label="Aktif dosyaların tutarı"
              value={moneyLabel(active.reduce((sum, item) => sum + (item.amount ?? 0), 0))}
              hint="Dosya borcu ve dava değeri"
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <select
              aria-label="Durum"
              className={cn(inputClass, "w-44")}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as StatusFilter);
                setAlert(null);
              }}
            >
              <option value="ALL">Bütün dosyalar</option>
              <option value="ACTIVE">Aktif dosyalar</option>
              <option value="PASSIVE">Pasif dosyalar</option>
              <LabelOptions labels={CASE_STATUS_LABELS} />
            </select>
            <select
              aria-label="Tür"
              className={cn(inputClass, "w-40")}
              value={type}
              onChange={(e) => setType(e.target.value as LegalCaseType | "")}
            >
              <option value="">Bütün türler</option>
              <LabelOptions labels={CASE_TYPE_LABELS} />
            </select>
            <div className="relative min-w-56 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                className={cn(inputClass, "pl-8")}
                placeholder="Karşı taraf, dosya no, birim, konu ara"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <span className="text-sm text-muted-foreground">
              {rows.length} dosya{passiveCount > 0 && ` · ${passiveCount} pasif (gri, en altta)`}
            </span>
          </div>

          <LegalCasesTable
            cases={rows}
            emptyText={
              data.cases.length > 0
                ? "Bu seçime uyan dosya yok."
                : canManage
                  ? 'Henüz dosya yok. "Dosya ekle" ile başlayın.'
                  : "Avukatı olduğunuz dosya yok."
            }
          />
        </>
      )}

      {adding && data && (
        <LegalCaseDialog
          item={null}
          companies={data.companies}
          lawyers={data.lawyers}
          typed={typed}
          lockedLawyerId={canManageAll ? undefined : ownLawyerId}
          defaults={{
            owner:
              [...data.companies.map((c) => ({ name: c.name, companyId: c.id })), ...caseOwners].find(
                (item) => ownerChoiceKey(item) === owner,
              ) ?? null,
            lawyerId: lawyerValue && lawyerValue !== NO_LAWYER ? Number(lawyerValue) : null,
          }}
          onClose={() => setAdding(false)}
          onSaved={(saved) => {
            // Next bu sayfayı arkada açık tutar: kapatılmazsa geri dönünce pencere kilitli kalır
            setAdding(false);
            router.push(`/hukuk/${saved.id}`);
          }}
        />
      )}
    </div>
  );
}
