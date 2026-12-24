"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  CalendarClock,
  CircleAlert,
  FileSpreadsheet,
  HandCoins,
  Loader2,
  Plus,
  Scale,
  Search,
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
  downloadLegalExcel,
  fetchLegalCases,
  fetchLegalCompanies,
  fetchLegalLawyers,
  isOpenCase,
  lawyerCovers,
  legalDueStatus,
  moneyLabel,
  type LegalCase,
  type LegalCaseStatus,
  type LegalCaseType,
  type LegalCompany,
  type LegalLawyer,
} from "@/lib/legal";
import { cn } from "@/lib/utils";

import { buttonClass, inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

import { LegalCaseDialog } from "./legal-case-dialog";
import { LegalCasesTable } from "./legal-cases-table";
import { LegalDebtsTab } from "./legal-debts-tab";
import { LegalLawyersTab } from "./legal-lawyers-tab";
import { Field, LabelOptions, NoticeBar, companyTree, readableError, useNotice } from "./legal-ui";

type Tab = "cases" | "debts" | "lawyers";

/** slug: adresteki ?sekme= değeri; ayrıntıdan geri dönünce aynı sekme açılır */
const TABS: { value: Tab; slug: string; label: string; icon: typeof Scale }[] = [
  { value: "cases", slug: "dosyalar", label: "Dosyalar", icon: Scale },
  { value: "debts", slug: "alacak", label: "Alacak Takibi", icon: HandCoins },
  { value: "lawyers", slug: "avukatlar", label: "Avukatlar", icon: UsersRound },
];

type StatusFilter = "OPEN" | "ALL" | LegalCaseStatus;
/** Kartlardan gelen süzgeç */
type AlertFilter = "HEARING" | "DEADLINE" | null;

type Data = { cases: LegalCase[]; lawyers: LegalLawyer[]; companies: LegalCompany[] };

const NO_LAWYER = "none";

/** "Bu üst firmanın kendisi": alt firmalarının dosyaları gelmez */
const SELF = "self";

/**
 * Hukuk Takip: firma → alt firma → avukat seçilir, altında dosyalar listelenir.
 * Kartlar seçili firma ve avukata göre sayılır. "Tüm davalar" izni olmayan kişiye
 * backend yalnızca kendi dosyalarını gönderir; ona Avukatlar sekmesi gösterilmez.
 * Yalnızca Alacak Takibi izni olan kişi (tahsilat ekibi) Dosyalar sekmesini de görmez.
 */
export function LegalScreen() {
  const user = useSessionUser();
  const router = useRouter();
  const canManage = hasPermission(user, "legal:manage");
  const canViewAll = hasPermission(user, "legal:view-all");
  const canViewDebts = hasPermission(user, "legal-debts:view");
  const canManageDebts = hasPermission(user, "legal-debts:manage");

  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [parentId, setParentId] = useState("");
  const [childId, setChildId] = useState("");
  const [lawyerId, setLawyerId] = useState("");
  const [status, setStatus] = useState<StatusFilter>("OPEN");
  const [type, setType] = useState<LegalCaseType | "">("");
  const [alert, setAlert] = useState<AlertFilter>(null);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { notice, notify, clear } = useNotice();

  const load = useCallback(async () => {
    try {
      // Avukat listesi istenince unvanı "Avukat" olan yeni kişiler de eklenir
      const [cases, lawyers, companies] = await Promise.all([
        fetchLegalCases(),
        fetchLegalLawyers(),
        fetchLegalCompanies(),
      ]);
      setData({ cases, lawyers, companies });
      setLoadError(null);
    } catch (error) {
      setLoadError(readableError(error));
    }
  }, []);

  useEffect(() => {
    // Sayfa açılınca veriler bir kez yüklenir; sonra her kayıttan sonra yenilenir
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Tahsilat çalışanı ayrıca bir davanın avukatıysa Dosyalar da görünür
  const showCases = canViewAll || !canViewDebts || (data?.cases.length ?? 0) > 0;
  const tabs = TABS.filter(({ value }) => (value === "cases" ? showCases : value === "debts" || canViewAll));
  const slug = useSearchParams().get("sekme");
  const tab = (tabs.find((item) => item.slug === slug) ?? tabs[0]!).value;

  const tree = useMemo(() => companyTree(data?.companies ?? []), [data]);
  const parent = tree.find((node) => String(node.company.id) === parentId) ?? null;

  /** Seçime giren firmalar; null = hepsi */
  const companyIds = useMemo(() => {
    if (!parent) return null;
    if (childId === SELF) return new Set([parent.company.id]);
    if (childId) return new Set([Number(childId)]);
    return new Set([parent.company.id, ...parent.children.map((c) => c.id)]);
  }, [parent, childId]);

  /** Seçili firmaya bakan ya da orada dosyası olan avukatlar */
  const lawyerOptions = useMemo(() => {
    if (!data) return [];
    const inScope = data.companies.filter((c) => !companyIds || companyIds.has(c.id));
    const withCase = new Set(
      data.cases.filter((c) => !companyIds || companyIds.has(c.company.id)).map((c) => c.lawyer?.id),
    );
    return data.lawyers.filter(
      (l) => withCase.has(l.id) || (l.selectable && inScope.some((c) => lawyerCovers(l, c))),
    );
  }, [data, companyIds]);

  const lawyerValue =
    lawyerId === NO_LAWYER || lawyerOptions.some((l) => String(l.id) === lawyerId) ? lawyerId : "";

  /** Firma ve avukat seçimine giren dosyalar: kartlar bunları sayar */
  const scoped = useMemo(
    () =>
      (data?.cases ?? []).filter(
        (item) =>
          (!companyIds || companyIds.has(item.company.id)) &&
          (!lawyerValue || (lawyerValue === NO_LAWYER ? !item.lawyer : String(item.lawyer?.id) === lawyerValue)),
      ),
    [data, companyIds, lawyerValue],
  );

  const today = todayString();
  const hearingSoon = (item: LegalCase) =>
    isOpenCase(item) && legalDueStatus(item.nextHearing?.date ?? null, today) === "SOON";
  const deadlineDue = (item: LegalCase) =>
    isOpenCase(item) && ["SOON", "OVERDUE"].includes(legalDueStatus(item.nextDeadline?.dueDate ?? null, today));

  const open = scoped.filter(isOpenCase);
  const query = search.trim().toLocaleLowerCase("tr");
  /** Durum dışındaki süzgeçlere (tür, arama) uyan dosyalar */
  const matching = scoped.filter((item) => {
    if (type && item.type !== type) return false;
    if (!query) return true;
    return [item.subject, item.fileNo, item.decisionNo, item.court, item.counterparty, item.company.name, item.lawyer?.name]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("tr")
      .includes(query);
  });
  const rows = matching.filter((item) => {
    if (alert === "HEARING" && !hearingSoon(item)) return false;
    if (alert === "DEADLINE" && !deadlineDue(item)) return false;
    return status === "OPEN" ? isOpenCase(item) : status === "ALL" || item.status === status;
  });
  /** "Açık dosyalar" seçiliyken görünmeyenler: yeni eklenen kapanmış dosya kaybolmuş sanılmasın */
  const hiddenClosed = status === "OPEN" && !alert ? matching.length - rows.length : 0;

  /** Kart: açık dosyalara döner ve süzgeci açar, ikinci tıklamada kapatır */
  function pickAlert(next: AlertFilter) {
    setAlert(alert === next ? null : next);
    setStatus("OPEN");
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
        description={
          canViewAll
            ? "Firmaların davaları ve ödenmeyen alacakları"
            : canViewDebts
              ? "Borcunu ödemeyen müşteriler: ihtar, arabuluculuk, icra"
              : "Avukatı olduğunuz davalar ve alacak dosyaları"
        }
        actions={
          tab === "cases" && (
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
          canManage={canManage}
          notify={notify}
          reload={load}
        />
      ) : (
        <>
          <div className="grid gap-x-10 gap-y-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-3 sm:p-5">
            <Field label="Firma">
              <select
                className={inputClass}
                value={parentId}
                onChange={(e) => {
                  setParentId(e.target.value);
                  setChildId("");
                }}
              >
                <option value="">Tümü</option>
                {tree.map(({ company }) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Alt firma">
              <select
                className={inputClass}
                value={childId}
                disabled={!parent?.children.length}
                onChange={(e) => setChildId(e.target.value)}
              >
                <option value="">{!parent ? "Önce firma seçin" : parent.children.length ? "Tümü" : "Alt firması yok"}</option>
                {parent && parent.children.length > 0 && (
                  <option value={SELF}>Yalnızca {parent.company.name}</option>
                )}
                {parent?.children.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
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
                {canViewAll && <option value={NO_LAWYER}>Avukatı belirlenmemiş</option>}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
            <StatCard
              icon={Briefcase}
              tone="sky"
              label="Açık dosya"
              value={open.length}
              hint={`Toplam ${scoped.length} dosya`}
              active={status === "OPEN" && !alert}
              onClick={() => pickAlert(null)}
            />
            <StatCard
              icon={CalendarClock}
              tone="amber"
              label={`${LEGAL_WARNING_DAYS} gün içinde duruşma`}
              value={open.filter(hearingSoon).length}
              hint="Açık dosyalar"
              active={alert === "HEARING"}
              onClick={() => pickAlert("HEARING")}
            />
            <StatCard
              icon={CircleAlert}
              tone="rose"
              label="Yaklaşan / geçen son tarih"
              value={open.filter(deadlineDue).length}
              hint={`${LEGAL_WARNING_DAYS} gün içinde ya da gecikmiş`}
              active={alert === "DEADLINE"}
              onClick={() => pickAlert("DEADLINE")}
            />
            <StatCard
              icon={Wallet}
              tone="violet"
              label="Açık dosyaların değeri"
              value={moneyLabel(open.reduce((sum, item) => sum + (item.amount ?? 0), 0))}
              hint="Değeri girilmiş dosyalar"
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
              <option value="OPEN">Açık dosyalar</option>
              <option value="ALL">Bütün durumlar</option>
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
                placeholder="Konu, dosya no, mahkeme, karşı taraf ara"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <span className="text-sm text-muted-foreground">{rows.length} dosya</span>
            {hiddenClosed > 0 && (
              <button
                type="button"
                className="text-sm font-medium text-primary underline-offset-2 hover:underline"
                onClick={() => setStatus("ALL")}
              >
                {hiddenClosed} kesinleşmiş / kapanmış dosya gizli, göster
              </button>
            )}
          </div>

          <LegalCasesTable
            cases={rows}
            emptyText={
              data.cases.length > 0
                ? "Bu seçime uyan dosya yok."
                : canManage
                  ? 'Henüz dosya yok. "Dosya ekle" ile başlayın.'
                  : canViewAll
                    ? "Henüz dosya yok."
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
          defaults={{
            companyId: companyIds?.size === 1 ? [...companyIds][0]! : null,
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
