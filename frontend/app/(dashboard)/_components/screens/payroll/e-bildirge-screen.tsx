"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, ExternalLink, FileCode, Save, Trash2, Users, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  deleteSgkDocument,
  exportSgk,
  fetchSgkScreen,
  formatAmount,
  MONTH_NAMES,
  previewSgk,
  SGK_BELGE_TIPLERI,
  SGK_DOCUMENT_STATUSES,
  SGK_SORTS,
  type SgkBelgeTipi,
  type SgkPreview,
  type SgkGroup,
  type SgkInput,
  type SgkScreen,
  type SgkWorkplaceHeader,
  workplaceLabel,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { buildEbildirgeXml, ebildirgeXmlBlockers } from "./ebildirge-xml";
import { FormRow } from "./lookup-field";
import { PickList } from "./pick-list";
import { errorText, Notice, PayrollActionBar, PayrollHeader, usePayrollPeriod } from "./payroll-shared";
import { SgkDocumentStatusPanel } from "./sgk-document-status-panel";
import { SgkPeoplePanel } from "./sgk-people-panel";
import { SgkWorkplacesPanel } from "./sgk-workplaces-panel";
import { useConfirm } from "../../use-confirm";

const EBILDIRGE_URL = "https://ebildirge.sgk.gov.tr/EBildirgeV2";

/** Kokpit'in hesapladığı kanunlar; diğerlerinde teşvik tutarı bordroda yok */
const CALCULATED_KANUN = new Set(["00000", "05510"]);

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Aylık prim ve hizmet belgesi listesi: her belge (belge türü + kanun) ayrı sayfa */
/**
 * GİB e-Beyanname MUHSGK "SGK Bildirimleri Personel Listesi" Excel şablonu (35 sütun, Sayfa1).
 * Sütun sırası ve başlıklar örnek şablondakiyle birebir; kodlar başındaki sıfırlar kaybolmasın diye metin.
 * Vergi sütunları bordrodan gelir; Ek/İptal belgede vergi yazılmaz (0).
 */
const MUHSGK_HEADERS = [
  "Belgenin Mahiyeti (A-E-I)", "Belge Türü", "Kanun No", "Yeni Ünite Kodu", "Eski Ünite Kodu", "İşyeri Sıra Numarası", "İl Kodu",
  "Alt İşveren Numarası", "S.Sicil No", "T.C. Kimlik No", "Sigortalı Adı", "Sigortalı Soyadı", "İlk Soyadı", "Prim Günü", "Ücret",
  "Ek Ödeme", "G.Günü", "Ç.Günü", "İ.Çıkış Nedeni", "Eksik Gün Sayısı", "Eksik Gün Nedeni", "Meslek Kodu",
  "Raporlu Olduğu Günlerde Çalışmadı (E)", "Tahakkuk Nedeni", "Hizmet Dönem Ay", "Hizmet Dönem Yıl", "Gelir Vergisinden Muafmı?",
  "Gelir Vergisi Matrahı", "G.V. Engellilik Oranı", "Hesaplanan Gelir Vergisi", "Asgari Ücret İstisna GV Tutarı", "G.V. Kesintisi",
  "Asgari Ücret İstisna DV Tutarı", "Damga Vergisi Kesintisi",
];
/** Para sütunları (1'den sayılır): Ücret, Ek Ödeme ve vergi tutarları */
const MUHSGK_MONEY_COLS = [15, 16, 28, 30, 31, 32, 33, 34];
const MAHIYET: Record<SgkInput["belgeTipi"], string> = { ASIL: "A", EK: "E", IPTAL: "I" };

async function downloadExcel(fileName: string, input: SgkInput, workplace: SgkWorkplaceHeader, groups: SgkGroup[]) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Sayfa1");
  // İşyeri sicili (ilk 21 hane): M(1) İşkolu(4) Yeni ünite(2) Eski ünite(2) Sıra no(7) İl(3) İlçe(2)
  const sicil = workplace.sicilNo.replace(/\D/g, "");
  const text = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : String(value));
  const amount = (value: string | null | undefined) => (value ? Number(value) : 0);
  const pad = (value: string | number | null | undefined, size: number) => (text(value) === null ? null : String(value).padStart(size, "0"));
  sheet.addRow(MUHSGK_HEADERS).font = { bold: true };
  for (const group of groups) {
    for (const line of group.lines) {
      const tax = line.tax;
      sheet.addRow([
        MAHIYET[input.belgeTipi],
        group.belgeTuru,
        group.kanunNo,
        sicil.slice(5, 7),
        sicil.slice(7, 9),
        sicil.slice(9, 16),
        sicil.slice(16, 19),
        workplace.araciNo,
        null, // S.Sicil No: boş (TC ile bildirilir)
        line.tcNo ?? "",
        line.firstName,
        line.lastName,
        line.firstSurname || null,
        String(line.days),
        Number(line.pek),
        Number(line.bonus),
        text(line.entryDay),
        text(line.exitDay),
        text(line.exitReason),
        line.missingDays ? String(line.missingDays) : null,
        line.missingDays ? text(line.missingReason) : null,
        text(line.profession),
        null, // Raporlu olduğu günlerde çalışmadı: Kokpit'te tutulmuyor
        "A", // Tahakkuk nedeni: kanuni süresinde verilen
        pad(input.month, 2),
        String(input.year),
        "H", // Gelir vergisinden muaf değil
        amount(tax?.base),
        tax?.disabilityDegree ?? 0,
        amount(tax?.calculated),
        amount(tax?.minWageExemption),
        amount(tax?.payable),
        amount(tax?.minWageStampExemption),
        amount(tax?.stampPayable),
      ]);
    }
  }
  // Kod ve metin sütunları metin biçiminde (başındaki sıfırlar kalsın), tutarlar iki ondalıklı
  for (let col = 1; col <= MUHSGK_HEADERS.length; col++) {
    const column = sheet.getColumn(col);
    if (MUHSGK_MONEY_COLS.includes(col)) column.numFmt = "#,##0.00";
    else if (col !== 29) column.numFmt = "@";
    column.width = Math.max(10, Math.min(28, MUHSGK_HEADERS[col - 1].length + 2));
  }
  sheet.getRow(1).alignment = { wrapText: true, vertical: "middle" };
  sheet.getRow(1).height = 45;
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const buffer = await workbook.xlsx.writeBuffer();
  download(fileName, new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}

/** E-Bildirge Hazırlama (DİA): aylık prim ve hizmet belgesi */
export function EBildirgeScreen() {
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [screen, setScreen] = useState<SgkScreen | null>(null);
  const [params, setParams] = useState({
    companyId: "",
    workplaceId: "",
    belgeTipi: "ASIL" as SgkBelgeTipi,
    sigortaGrubu: "ALL",
    belgeTuru: "01",
    kanunNo: "00000",
    useCard: true,
    sort: "sicil" as SgkInput["sort"],
  });
  const [groups, setGroups] = useState<SgkGroup[] | null>(null);
  const [unassigned, setUnassigned] = useState<string[]>([]);
  const [issues, setIssues] = useState<SgkPreview["issues"]>({ missingReason: [], profession: [], exitReason: [] });
  const [statusDoc, setStatusDoc] = useState<SgkScreen["documents"][number] | null>(null);
  const [workplacesOpen, setWorkplacesOpen] = useState(false);
  /** Personel SGK Bilgileri paneli; "missing" ile eksiği olanlar süzülü açılır */
  const [peopleOpen, setPeopleOpen] = useState<"all" | "missing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const input: SgkInput = useMemo(
    () => ({
      year,
      month,
      workplaceId: params.workplaceId ? Number(params.workplaceId) : null,
      belgeTipi: params.belgeTipi,
      sigortaGrubu: params.sigortaGrubu,
      belgeTuru: params.belgeTuru,
      kanunNo: params.kanunNo,
      useCard: params.useCard,
      sort: params.sort,
    }),
    [year, month, params],
  );

  const loadScreen = useCallback(async () => {
    try {
      setScreen(await fetchSgkScreen(year, month));
    } catch (err) {
      setError(errorText(err));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadScreen();
  }, [loadScreen]);

  useEffect(() => {
    let cancelled = false;
    previewSgk(input)
      .then((result) => {
        if (cancelled) return;
        setGroups(result.groups);
        setUnassigned(result.unassigned);
        setIssues(result.issues);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setGroups([]);
        setError(errorText(err));
      });
    return () => {
      cancelled = true;
    };
  }, [input]);

  const set = (patch: Partial<typeof params>) => {
    setMessage(null);
    setParams((p) => ({ ...p, ...patch }));
  };

  const periods = useMemo(() => {
    const list: { year: number; month: number }[] = [];
    for (const y of [year - 1, year]) for (let mo = 1; mo <= 12; mo++) list.push({ year: y, month: mo });
    return list.reverse();
  }, [year]);

  const lineCount = (groups ?? []).reduce((total, group) => total + group.lines.length, 0);
  const activeWorkplaces = (screen?.workplaces ?? []).filter((w) => w.isActive);
  /** Firma seçeneği: işyeri tanımlı firmalar ("" = GENEL, firmasız işyerleri) */
  const companyOptions = useMemo(() => {
    const ids = [...new Set(activeWorkplaces.map((w) => w.companyId))];
    return ids
      .map((id) => ({ value: id === null ? "0" : String(id), label: activeWorkplaces.find((w) => w.companyId === id)?.company ?? "GENEL" }))
      .sort((a, b) => a.label.localeCompare(b.label, "tr"));
  }, [activeWorkplaces]);
  const workplaceOptions = activeWorkplaces.filter(
    (w) => !params.companyId || (params.companyId === "0" ? w.companyId === null : w.companyId === Number(params.companyId)),
  );
  const selectedWorkplace = activeWorkplaces.find((w) => String(w.id) === params.workplaceId) ?? null;

  const xmlBlockers = useMemo(
    () => ebildirgeXmlBlockers(params.belgeTipi, selectedWorkplace, groups ?? []),
    [params.belgeTipi, selectedWorkplace, groups],
  );

  async function save(format: "xlsx" | "xml") {
    const already = (screen?.documents ?? []).filter((doc) => doc.documentType === params.belgeTipi && String(doc.workplaceId ?? "") === params.workplaceId);
    if (
      already.length &&
      !(await ask(
        params.belgeTipi === "ASIL"
          ? {
              title: `${MONTH_NAMES[month - 1]} ${year} için asıl belge zaten kaydedilmiş`,
              body: "Yeniden kaydedilirse öncekinin yerine geçer (aynı belgenin Excel ve XML hâli için sorun değil). Devam edilsin mi?",
              confirmLabel: "Yeniden kaydet",
            }
          : {
              title: `${MONTH_NAMES[month - 1]} ${year} için ${already.length} ${SGK_BELGE_TIPLERI[params.belgeTipi].toLocaleLowerCase("tr")} belge zaten kaydedilmiş`,
              body: "Yine de yeni belge kaydedilsin mi?",
              confirmLabel: "Kaydet",
            },
      ))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await exportSgk(input);
      const fileName = `${result.fileName}.${format}`;
      if (format === "xml") {
        const xml = buildEbildirgeXml(input.year, input.month, input.belgeTipi, result.workplace, result.groups);
        download(fileName, new Blob([xml], { type: "application/xml;charset=utf-8" }));
      } else {
        await downloadExcel(fileName, input, result.workplace, result.groups);
      }
      setMessage({
        tone: result.missingTc.length ? "info" : "success",
        text: `${fileName} indirildi (${result.groups.length} belge). Dosyada TC kimlik numaraları açık; işiniz bitince bilgisayardan silin.${
          result.missingTc.length ? ` TC kimlik no girilmemiş: ${result.missingTc.join(", ")} (Kişi Kartı'ndan girin).` : ""
        }`,
      });
      await loadScreen();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const label = "text-xs sm:text-sm md:w-28";
  /** Telefonda yazı küçülür, uzun seçenek adları kutuya sığdırılır */
  const field = "flex-1";

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="E-Bildirge Hazırlama" description="Aylık prim ve hizmet belgesi: seçilen ayın hesaplanmış bordrolarından sigortalı listesi."
      />

      <fieldset className="min-w-0 rounded-lg border border-border bg-muted/30 p-3 sm:p-4">
        <legend className="px-1 text-sm">Parametreler</legend>
        {/* min-w-0: uzun seçenek adı sütunu genişletip kutuları çerçeveden taşırmasın */}
        <div className="grid min-w-0 grid-cols-1 gap-2 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <FormRow label="Firma" labelClass={label}>
              <PickList
                ariaLabel="Firma"
                className={field}
                value={params.companyId}
                options={[{ value: "", label: "Tüm firmalar" }, ...companyOptions]}
                onChange={(companyId) => set({ companyId, workplaceId: "" })}
              />
            </FormRow>
            <FormRow label="Şube" labelClass={label}>
              <PickList
                ariaLabel="Şube"
                className={field}
                value={params.workplaceId}
                options={[
                  { value: "", label: "Tüm şubeler (yalnız önizleme)" },
                  ...workplaceOptions.map((w) => ({ value: String(w.id), label: params.companyId ? w.name : workplaceLabel(w) })),
                ]}
                onChange={(workplaceId) => set({ workplaceId })}
              />
              <button type="button" className="inline-flex items-center gap-1 text-xs text-teal-700 underline-offset-2 hover:underline sm:text-sm dark:text-teal-300" onClick={() => setWorkplacesOpen(true)}>
                <Building2 className="size-4" aria-hidden />
                İşyerleri
              </button>
              <button type="button" className="inline-flex items-center gap-1 text-xs text-teal-700 underline-offset-2 hover:underline sm:text-sm dark:text-teal-300" onClick={() => setPeopleOpen("all")}>
                <Users className="size-4" aria-hidden />
                Kişiler
              </button>
            </FormRow>
            <FormRow label="Dönem" labelClass={label}>
              <PickList
                ariaLabel="Dönem"
                className={field}
                value={`${year}-${month}`}
                options={periods.map((p) => ({ value: `${p.year}-${p.month}`, label: `${MONTH_NAMES[p.month - 1]}-${p.year}` }))}
                onChange={(value) => {
                  const [y, mo] = value.split("-").map(Number);
                  setPeriod(y, mo);
                }}
              />
            </FormRow>
            <FormRow label="Belge Türü" labelClass={label}>
              <PickList
                ariaLabel="Belge Türü"
                className={cn(field, "basis-full sm:basis-0")}
                value={params.belgeTuru}
                options={(screen?.belgeTurleri ?? [{ code: "01", name: "Tüm Sigorta Kollarına Tabi Çalışanlar" }]).map(({ code, name }) => ({ value: code, label: `${code} ${name}` }))}
                onChange={(belgeTuru) => set({ belgeTuru })}
                disabled={params.useCard}
              />
              <label className="flex items-center gap-1.5 text-xs italic sm:text-sm">
                <input type="checkbox" className="size-4 accent-teal-600" checked={params.useCard} onChange={(e) => set({ useCard: e.target.checked })} />
                Personel Kartına Bak
              </label>
            </FormRow>
            <FormRow label="Sıralama" labelClass={label}>
              <PickList
                ariaLabel="Sıralama"
                className={field}
                value={params.sort}
                options={Object.entries(SGK_SORTS).map(([value, label]) => ({ value, label }))}
                onChange={(sort) => set({ sort: sort as SgkInput["sort"] })}
              />
            </FormRow>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <FormRow label="Belge Tipi" labelClass={label}>
              <PickList
                ariaLabel="Belge Tipi"
                className={field}
                value={params.belgeTipi}
                options={(Object.keys(SGK_BELGE_TIPLERI) as SgkBelgeTipi[]).map((value) => ({ value, label: SGK_BELGE_TIPLERI[value] }))}
                onChange={(belgeTipi) => set({ belgeTipi: belgeTipi as SgkBelgeTipi })}
              />
            </FormRow>
            <FormRow label="Sigorta Grubu" labelClass={label}>
              <PickList
                ariaLabel="Sigorta Grubu"
                className={field}
                value={params.sigortaGrubu}
                options={Object.entries(screen?.sigortaGruplari ?? { ALL: "Tümü" }).map(([value, label]) => ({ value, label }))}
                onChange={(sigortaGrubu) => set({ sigortaGrubu })}
              />
            </FormRow>
            <FormRow label="Kanun No" labelClass={label}>
              <PickList
                ariaLabel="Kanun No"
                className={field}
                value={params.kanunNo}
                options={(screen?.kanunlar ?? [{ code: "00000", name: "Herhangi Bir Kanuna Tabii Değil" }]).map(({ code, name }) => ({ value: code, label: name }))}
                onChange={(kanunNo) => set({ kanunNo })}
                disabled={params.useCard}
              />
            </FormRow>
            {params.useCard && (
              <p className="text-xs text-muted-foreground md:pl-28">
                Belge türü ve kanun no kişinin SGK bilgilerinden (Kişiler) alınır. Orada seçilmemişse belge türü sigorta grubundan, kanun no
                ücret kartındaki hazine indiriminden gelir.
              </p>
            )}
            {params.useCard && (groups ?? []).some((group) => !CALCULATED_KANUN.has(group.kanunNo)) && (
              <p className="text-xs text-amber-700 md:pl-28 dark:text-amber-300">
                Kişilerde 5510 dışında kanun seçilmiş: Kokpit o teşviklerin indirimini hesaplamaz, tutarları e-Bildirge&apos;de kontrol edin.
              </p>
            )}
            {!params.useCard && !CALCULATED_KANUN.has(params.kanunNo) && (
              <p className="text-xs text-amber-700 md:pl-28 dark:text-amber-300">
                Kokpit bu kanunun teşvik indirimini hesaplamaz: tutarlar bordrodaki primlerle (yalnız 5510 hazine indirimiyle) çıkar. İndirimi e-Bildirge&apos;de kontrol edin.
              </p>
            )}
          </div>
        </div>
      </fieldset>


      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {screen && activeWorkplaces.length === 0 && (
        <Notice tone="info">
          SGK işyeri tanımlı değil. Belge işyeri sicil numarasına göre verilir: önce{" "}
          <button type="button" className="font-semibold underline" onClick={() => setWorkplacesOpen(true)}>İşyerleri</button>
          &apos;nden sicil no (21 + 2 + 3 hane), ünvan ve adresi girin.
        </Notice>
      )}
      {selectedWorkplace && (
        <p className="text-xs text-muted-foreground">
          İşyeri sicil no <span className="font-mono tabular-nums text-foreground">{selectedWorkplace.fullSicil}</span> · {selectedWorkplace.unvan} · {selectedWorkplace.adres}
        </p>
      )}
      {issues.missingReason.length > 0 && (
        <Notice tone="error">
          Eksik günü olup eksik gün nedeni seçilmemiş: {issues.missingReason.join(", ")}. Puantaj kartından nedeni seçip bordroyu yeniden
          hesaplayın; seçilene kadar belge kaydedilmez.
        </Notice>
      )}
      {issues.profession.length > 0 && (
        <Notice tone="info">
          Meslek kodu girilmemiş: {issues.profession.join(", ")}.{" "}
          <button type="button" className="font-semibold underline" onClick={() => setPeopleOpen("missing")}>Kişiler</button>&apos;den girin.
        </Notice>
      )}
      {issues.exitReason.length > 0 && (
        <Notice tone="info">İşten çıkış nedeni girilmemiş: {issues.exitReason.join(", ")}. Çıkış nedeni Personel Kartı&apos;nda tutulur.</Notice>
      )}
      {unassigned.length > 0 && (
        <Notice tone="info">
          SGK işyeri bulunamayan {unassigned.length} kişi hiçbir belgeye girmiyor: {unassigned.join(", ")}.{" "}
          <button type="button" className="font-semibold underline" onClick={() => setPeopleOpen("missing")}>Kişiler</button>&apos;den işyerini seçin
          (firmanın tek işyeri varsa kendiliğinden o kullanılır).
        </Notice>
      )}
      {screen && screen.slipCount === 0 && (
        <Notice tone="info">{MONTH_NAMES[month - 1]} {year} için hesaplanmış bordro yok. Önce Personel Puantaj Listesi&apos;nden bordroyu hesaplayın.</Notice>
      )}

      {groups?.map((group) => (
        <section key={`${group.belgeTuru}-${group.kanunNo}`} className="overflow-hidden rounded-2xl border border-border bg-card">
          <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border px-4 py-2.5 text-sm">
            <h2 className="font-semibold">
              {SGK_BELGE_TIPLERI[params.belgeTipi]} belge · Belge türü {group.belgeTuru} · Kanun {group.kanunNo}
            </h2>
            <span className="text-muted-foreground">
              {group.totals.people} kişi · {group.totals.days} gün · PEK {formatAmount((Number(group.totals.pek) + Number(group.totals.bonus)).toFixed(2))} · Ödenecek prim{" "}
              <b className="text-foreground">{formatAmount(group.totals.payable)}</b>
            </span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
                  <th className="px-3 py-1.5 font-medium">Sicil No</th>
                  <th className="px-3 py-1.5 font-medium">Adı Soyadı</th>
                  <th className="px-3 py-1.5 font-medium">İlk Soyadı</th>
                  <th className="px-3 py-1.5 text-right font-medium">Gün</th>
                  <th className="px-3 py-1.5 text-right font-medium">Ücret (PEK)</th>
                  <th className="px-3 py-1.5 text-right font-medium">İkramiye</th>
                  <th className="px-3 py-1.5 text-right font-medium">Eksik Gün</th>
                  <th className="px-3 py-1.5 font-medium">Neden</th>
                  <th className="px-3 py-1.5 text-right font-medium">UÇG</th>
                  <th className="px-3 py-1.5 text-right font-medium">Giriş</th>
                  <th className="px-3 py-1.5 text-right font-medium">Çıkış</th>
                  <th className="px-3 py-1.5 font-medium">Çıkış Nedeni</th>
                  <th className="px-3 py-1.5 font-medium">Meslek Kodu</th>
                  <th className="px-3 py-1.5 text-right font-medium">Sigortalı Payı</th>
                  <th className="px-3 py-1.5 text-right font-medium">İşveren Payı</th>
                </tr>
              </thead>
              <tbody>
                {group.lines.length === 0 ? (
                  <tr><td colSpan={15} className="px-3 py-6 text-center text-muted-foreground">Bu belgeye girecek sigortalı yok.</td></tr>
                ) : (
                  group.lines.map((line) => (
                    <tr key={line.userId} className="border-b border-border/50">
                      <td className="px-3 py-1.5 tabular-nums">{line.sicilNo}</td>
                      <td className="px-3 py-1.5">{line.firstName} {line.lastName}</td>
                      <td className="px-3 py-1.5">{line.firstSurname ?? ""}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{line.days}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(line.pek)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{Number(line.bonus) ? formatAmount(line.bonus) : ""}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{line.missingDays || ""}</td>
                      <td className="px-3 py-1.5">
                        {line.missingReason ?? (line.missingDays > 0 ? <span className="font-medium text-rose-600 dark:text-rose-400">seçilmemiş</span> : "")}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{line.remoteDays || ""}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{line.entryDay ?? ""}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{line.exitDay ?? ""}</td>
                      <td className="px-3 py-1.5">{line.exitReason ?? (line.exitDay ? <span className="text-amber-700 dark:text-amber-300">girilmemiş</span> : "")}</td>
                      <td className="px-3 py-1.5">{line.profession ?? <span className="text-amber-700 dark:text-amber-300">girilmemiş</span>}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(line.employeeSgk)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(line.employerSgk)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {group.lines.length > 0 && (
                <tfoot>
                  <tr className="bg-muted/40 font-semibold">
                    <td className="px-3 py-1.5" colSpan={3}>Toplam · {group.totals.people} kişi</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{group.totals.days}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(group.totals.pek)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(group.totals.bonus)}</td>
                    <td colSpan={7} className="px-3 py-1.5 text-right font-normal text-muted-foreground">
                      Toplam prim {formatAmount(group.totals.total)} − hazine indirimi {formatAmount(group.totals.treasuryDiscount)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(group.totals.employee)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(group.totals.employer)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      ))}

      {(screen?.documents.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 text-sm">
          <h2 className="mb-2 font-semibold">{MONTH_NAMES[month - 1]} {year} için kaydedilen belgeler</h2>
          <table className="w-full">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-1 font-medium">Tarih</th>
                <th className="py-1 font-medium">Belge Tipi</th>
                <th className="py-1 font-medium">Belge Türü</th>
                <th className="py-1 font-medium">Kanun</th>
                <th className="py-1 font-medium">Şube</th>
                <th className="py-1 text-right font-medium">Kişi</th>
                <th className="py-1 text-right font-medium">Ödenecek Prim</th>
                <th className="py-1 pl-3 font-medium">Kaydeden</th>
                <th className="py-1 pl-3 font-medium">Durum</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {screen!.documents.map((doc) => (
                <tr key={doc.id} className="border-b border-border/50">
                  <td className="py-1">{new Date(doc.createdAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="py-1">{SGK_BELGE_TIPLERI[doc.documentType]}</td>
                  <td className="py-1">{doc.belgeTuru}</td>
                  <td className="py-1">{doc.kanunNo}</td>
                  <td className="py-1">{doc.workplace ?? "Tümü"}</td>
                  <td className="py-1 text-right tabular-nums">{doc.totals.people}</td>
                  <td className="py-1 text-right tabular-nums">{formatAmount(doc.totals.payable)}</td>
                  <td className="py-1 pl-3">{doc.createdBy ?? ""}</td>
                  <td className="py-1 pl-3">
                    <button
                      type="button"
                      className={cn(
                        "rounded-md px-1.5 py-0.5 text-xs underline-offset-2 hover:underline",
                        doc.status === "SAVED" && "bg-amber-500/10 text-amber-800 dark:text-amber-200",
                        doc.status === "SUBMITTED" && "bg-sky-500/10 text-sky-800 dark:text-sky-200",
                        doc.status === "ACCRUED" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                      )}
                      title="Durumu değiştir"
                      onClick={() => setStatusDoc(doc)}
                    >
                      {SGK_DOCUMENT_STATUSES[doc.status]}
                      {doc.status === "SUBMITTED" && doc.submittedAt && ` · ${doc.submittedAt.split("-").reverse().join(".")}`}
                      {doc.status === "ACCRUED" && doc.accrualDate && ` · ${doc.accrualDate.split("-").reverse().join(".")}`}
                    </button>
                  </td>
                  <td className="py-1 text-right">
                    {doc.status === "SAVED" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Belgeyi sil"
                        title="Yanlışlıkla kaydedilen belgeyi sil (SGK'ya verilmemiş)"
                        onClick={async () => {
                          if (
                            !(await ask({
                              title: "Bu belge kaydı silinsin mi?",
                              body: "SGK'ya verilmediyse silin; verildiyse silmek yerine durumunu güncelleyin.",
                              confirmLabel: "Sil",
                              tone: "danger",
                            }))
                          ) {
                            return;
                          }
                          try {
                            await deleteSgkDocument(doc.id);
                            await loadScreen();
                            setParams((p) => ({ ...p }));
                          } catch (err) {
                            setError(errorText(err));
                          }
                        }}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <PayrollActionBar>
        <Button
          onClick={() => void save("xlsx")}
          disabled={busy || lineCount === 0 || !params.workplaceId || issues.missingReason.length > 0}
          title={
            !params.workplaceId
              ? "Belge işyerine göre verilir: kaydetmek için şube seçin."
              : issues.missingReason.length > 0
                ? "Eksik gün nedeni seçilmemiş kişiler var."
                : "GİB e-Beyanname MUHSGK için SGK Bildirimleri Personel Listesi (Excel)"
          }
        >
          <Save aria-hidden />
          MUHSGK Excel Kaydet
        </Button>
        <Button
          variant="outline"
          onClick={() => void save("xml")}
          disabled={busy || lineCount === 0 || !params.workplaceId || issues.missingReason.length > 0 || xmlBlockers.length > 0}
          title={
            xmlBlockers.length > 0
              ? `XML'e yazılamıyor (SGK şemasına uymuyor):\n${xmlBlockers.join("\n")}`
              : "e-Bildirge V2 XML (SGK AYLIKBILDIRGELER şeması 2.1)"
          }
        >
          <FileCode aria-hidden />
          XML Kaydet
        </Button>
        <Button
          variant="outline"
          onClick={async () => {
            const ok = await ask({
              title: "SGK e-Bildirge sitesi yeni sekmede açılacak",
              body: "Giriş SGK kullanıcı adı ve şifrelerinizle sitede yapılır; Kokpit bu bilgileri tutmaz. Devam edilsin mi?",
              confirmLabel: "Siteyi aç",
            });
            if (ok) window.open(EBILDIRGE_URL, "_blank", "noopener,noreferrer");
          }}
        >
          <ExternalLink aria-hidden />
          E-Bildirgeden Gönder
        </Button>
        <Button variant="secondary" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>

      {statusDoc && (
        <SgkDocumentStatusPanel
          document={statusDoc}
          onClose={() => setStatusDoc(null)}
          onSaved={() => {
            setStatusDoc(null);
            void loadScreen();
          }}
        />
      )}
      {peopleOpen && (
        <SgkPeoplePanel
          workplaces={screen?.workplaces ?? []}
          initialFilter={peopleOpen}
          onClose={() => setPeopleOpen(null)}
          onChanged={() => setParams((p) => ({ ...p }))}
        />
      )}
      {workplacesOpen && <SgkWorkplacesPanel onClose={() => setWorkplacesOpen(false)} onChanged={() => {
        void loadScreen();
        // Önizleme de yenilensin (işyeri bulunamayanlar listesi)
        setParams((p) => ({ ...p }));
      }} />}
      {confirmDialog}
    </div>
  );
}
