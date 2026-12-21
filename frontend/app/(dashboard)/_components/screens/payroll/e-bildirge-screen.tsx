"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Save, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import {
  exportSgk,
  fetchSgkScreen,
  formatAmount,
  MONTH_NAMES,
  previewSgk,
  SGK_BELGE_TIPLERI,
  SGK_SORTS,
  type SgkBelgeTipi,
  type SgkOption,
  type SgkGroup,
  type SgkInput,
  type SgkScreen,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { FormRow } from "./lookup-field";
import { PickList } from "./pick-list";
import { errorText, Notice, PayrollTabs, usePayrollPeriod } from "./payroll-shared";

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
async function downloadExcel(fileName: string, input: SgkInput, groups: SgkGroup[], kanunlar: SgkOption[]) {
  const kanunName = (code: string) => kanunlar.find((k) => k.code === code)?.name ?? code;
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const period = `${input.year}/${String(input.month).padStart(2, "0")}`;
  for (const group of groups) {
    const sheet = workbook.addWorksheet(`Belge ${group.belgeTuru}-${group.kanunNo}`);
    sheet.addRow([`Aylık Prim ve Hizmet Belgesi · ${period} · ${SGK_BELGE_TIPLERI[input.belgeTipi]} · Belge türü ${group.belgeTuru} · Kanun ${kanunName(group.kanunNo)}`]);
    sheet.addRow([]);
    const header = sheet.addRow([
      "Sıra", "SGK Sicil No (TC)", "Adı", "Soyadı", "İlk Soyadı", "Ücret (PEK)", "İkramiye", "Gün", "UÇG",
      "Eksik Gün", "Eksik Gün Nedeni", "İşe Giriş Gün", "İşten Çıkış Gün", "İşten Çıkış Nedeni", "Meslek Kodu",
      "Sigortalı Payı", "İşveren Payı", "Hazine İndirimi",
    ]);
    header.font = { bold: true };
    group.lines.forEach((line, index) => {
      sheet.addRow([
        index + 1, line.tcNo ?? "", line.firstName, line.lastName, "", Number(line.pek), Number(line.bonus), line.days, line.remoteDays || "",
        line.missingDays || "", line.missingReason ?? "", line.entryDay ?? "", line.exitDay ?? "", line.exitReason ?? "", line.profession ?? "",
        Number(line.employeeSgk), Number(line.employerSgk), Number(line.treasuryDiscount),
      ]);
    });
    const t = group.totals;
    const total = sheet.addRow(["", "Toplam", `${t.people} kişi`, "", "", Number(t.pek), Number(t.bonus), t.days, "", "", "", "", "", "", "", Number(t.employee), Number(t.employer), Number(t.treasuryDiscount)]);
    total.font = { bold: true };
    sheet.addRow([]);
    sheet.addRow(["", "Toplam prim", Number(t.total)]);
    sheet.addRow(["", "Hazine indirimi", Number(t.treasuryDiscount)]);
    sheet.addRow(["", "Ödenecek prim", Number(t.payable)]).font = { bold: true };
    sheet.getColumn(2).numFmt = "@";
    for (const col of [6, 7, 16, 17, 18]) sheet.getColumn(col).numFmt = "#,##0.00";
    sheet.getColumn(3).numFmt = "#,##0.00";
    sheet.columns.forEach((column, index) => {
      column.width = [6, 16, 16, 16, 12, 14, 12, 6, 6, 9, 10, 10, 10, 10, 12, 14, 14, 14][index] ?? 12;
    });
  }
  const buffer = await workbook.xlsx.writeBuffer();
  download(fileName, new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}

/** E-Bildirge Hazırlama (DİA): aylık prim ve hizmet belgesi */
export function EBildirgeScreen() {
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [screen, setScreen] = useState<SgkScreen | null>(null);
  const [params, setParams] = useState({
    branch: "",
    belgeTipi: "ASIL" as SgkBelgeTipi,
    sigortaGrubu: "ALL",
    belgeTuru: "01",
    kanunNo: "00000",
    useCard: true,
    sort: "sicil" as SgkInput["sort"],
  });
  const [groups, setGroups] = useState<SgkGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const input: SgkInput = useMemo(() => ({ year, month, ...params, branch: params.branch || null }), [year, month, params]);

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

  async function save() {
    const already = (screen?.documents ?? []).filter((doc) => doc.documentType === params.belgeTipi && (doc.branch ?? "") === params.branch);
    if (
      already.length &&
      !window.confirm(`${MONTH_NAMES[month - 1]} ${year} için ${already.length} ${SGK_BELGE_TIPLERI[params.belgeTipi].toLocaleLowerCase("tr")} belge zaten kaydedilmiş. Yine de yeni belge kaydedilsin mi?`)
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await exportSgk(input);
      await downloadExcel(result.fileName, input, result.groups, screen?.kanunlar ?? []);
      setMessage({
        tone: result.missingTc.length ? "info" : "success",
        text: `${result.fileName} indirildi (${result.groups.length} belge). Dosyada TC kimlik numaraları açık; işiniz bitince bilgisayardan silin.${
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
    <div className="flex flex-col gap-3">
      <PageHeader title="E-Bildirge Hazırlama" description="Aylık prim ve hizmet belgesi: seçilen ayın hesaplanmış bordrolarından sigortalı listesi.">
        <PayrollTabs />
      </PageHeader>

      <fieldset className="min-w-0 rounded-lg border border-border bg-muted/30 p-3 sm:p-4">
        <legend className="px-1 text-sm">Parametreler</legend>
        {/* min-w-0: uzun seçenek adı sütunu genişletip kutuları çerçeveden taşırmasın */}
        <div className="grid min-w-0 grid-cols-1 gap-2 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <FormRow label="Firma" labelClass={label}>
              <PickList ariaLabel="Firma" className={field} value="GENEL" options={[{ value: "GENEL", label: "GENEL" }]} onChange={() => {}} disabled />
            </FormRow>
            <FormRow label="Şube" labelClass={label}>
              <PickList
                ariaLabel="Şube"
                className={field}
                value={params.branch}
                options={[{ value: "", label: "Tüm şubeler" }, ...(screen?.branches ?? []).map((name) => ({ value: name, label: name }))]}
                onChange={(branch) => set({ branch })}
              />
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
                Belge türü personel kartındaki sigorta grubundan, kanun no ücret kartındaki hazine indiriminden alınır.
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

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-center [&>button]:text-xs sm:[&>button]:text-sm">
        <Button onClick={() => void save()} disabled={busy || lineCount === 0}>
          <Save aria-hidden />
          Dosyaya Kaydet
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            if (window.confirm("SGK e-Bildirge sitesi yeni sekmede açılacak. Giriş SGK kullanıcı adı ve şifrelerinizle sitede yapılır; Kokpit bu bilgileri tutmaz. Devam edilsin mi?")) {
              window.open(EBILDIRGE_URL, "_blank", "noopener,noreferrer");
            }
          }}
        >
          <ExternalLink aria-hidden />
          E-Bildirgeden Gönder
        </Button>
        <Button variant="secondary" className="col-span-2 sm:col-span-1" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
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
                  <tr><td colSpan={14} className="px-3 py-6 text-center text-muted-foreground">Bu belgeye girecek sigortalı yok.</td></tr>
                ) : (
                  group.lines.map((line) => (
                    <tr key={line.userId} className="border-b border-border/50">
                      <td className="px-3 py-1.5 tabular-nums">{line.sicilNo}</td>
                      <td className="px-3 py-1.5">{line.firstName} {line.lastName}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{line.days}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatAmount(line.pek)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{Number(line.bonus) ? formatAmount(line.bonus) : ""}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{line.missingDays || ""}</td>
                      <td className="px-3 py-1.5">{line.missingReason ?? ""}</td>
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
                    <td className="px-3 py-1.5" colSpan={2}>Toplam · {group.totals.people} kişi</td>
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
              </tr>
            </thead>
            <tbody>
              {screen!.documents.map((doc) => (
                <tr key={doc.id} className="border-b border-border/50">
                  <td className="py-1">{new Date(doc.createdAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="py-1">{SGK_BELGE_TIPLERI[doc.documentType]}</td>
                  <td className="py-1">{doc.belgeTuru}</td>
                  <td className="py-1">{doc.kanunNo}</td>
                  <td className="py-1">{doc.branch ?? "Tümü"}</td>
                  <td className="py-1 text-right tabular-nums">{doc.totals.people}</td>
                  <td className="py-1 text-right tabular-nums">{formatAmount(doc.totals.payable)}</td>
                  <td className="py-1 pl-3">{doc.createdBy ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
