"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, CheckCheck, ExternalLink, FileText, MailOpen, Paperclip, Pencil, PlugZap, Plus, Search, Trash2, Unplug, X } from "lucide-react";

import { PayrollSidePanel as SidePanel } from "./payroll-side-panel";
import { ConfirmDialog } from "../../confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  approveReports,
  closeReports,
  createLeaveFromReport,
  createReport,
  deleteReportFile,
  deleteReports,
  fetchEmployerContact,
  fetchReportFileBlob,
  fetchReports,
  connectVizite,
  disableViziteAuto,
  disconnectVizite,
  enableViziteAuto,
  fetchFromVizite,
  fetchViziteContact,
  fetchViziteStatus,
  runViziteAutoNow,
  saveViziteContact,
  fetchWageCards,
  personName,
  REPORT_CASE_LABELS,
  REPORT_STATUS_LABELS,
  saveEmployerContact,
  updateReport,
  uploadReportFile,
  type EmployerContact,
  type PayrollPerson,
  type ReportCaseType,
  type ReportReminders,
  type ReportSearch,
  type ReportWorkplace,
  type ViziteWorkplace,
  type TimesheetRefresh,
  type SickReport,
  type SickReportFile,
  type SickReportInput,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { DataGrid, type GridColumn } from "./data-grid";
import { trDate } from "./ek-odeme-screen";
import { Lookup } from "./lookup-field";
import { errorText, FormField, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";

const VIZITE_URL = "https://uyg.sgk.gov.tr/vizite/welcome.do";

/** Son gün sütunu: SGK'ya bildirim için son gün ve durumu */
function DeadlineCell({ report }: { report: SickReport }) {
  if (!report.approvalRequired) return <span className="text-muted-foreground">Gerekmez</span>;
  const date = trDate(report.deadline);
  if (report.status !== "PENDING") return <span>{date}</span>;
  const state = report.deadlineState;
  return (
    <span className="whitespace-nowrap">
      {date}{" "}
      {state === "OVERDUE" && <b className="text-rose-600 dark:text-rose-400">· geçti</b>}
      {state === "SOON" && <b className="text-amber-700 dark:text-amber-300">· {report.daysLeft} gün</b>}
      {state === "WAITING" && <span className="text-muted-foreground">· rapor sürüyor</span>}
    </span>
  );
}

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** İzin Oluştur sonrası: puantajı yeniden hazırlanması gereken aylar (bu ekran puantaja dokunmaz) */
function refreshText(results: TimesheetRefresh[]) {
  const parts = results
    .filter((r) => r.result !== "none")
    .map((r) => {
      const month = `${MONTHS[r.month - 1]} ${r.year}`;
      if (r.result === "stale") return `${month} puantajını Personel Puantaj Listesi'nden yeniden hazırlayın`;
      if (r.result === "closed") return `${month} dönemi kapalı; rapor günleri için dönemi açıp puantajı yeniden hazırlayın`;
      if (r.result === "approved") return `${month} puantajı onaylı; onayı kaldırıp yeniden hazırlayın`;
      return `${month} puantajı elle değiştirilmiş; rapor günlerini puantaj kartında düzeltin`;
    });
  return parts.length
    ? `Rapor günlerinin prim gününden düşmesi için: ${parts.join(". ")}.`
    : "Bu aylar için henüz puantaj yok; puantaj hazırlanınca rapor günleri prim gününden düşer.";
}

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const COLUMNS: GridColumn<SickReport>[] = [
  { key: "status", label: "Durum", value: (r) => REPORT_STATUS_LABELS[r.status] },
  { key: "sicil", label: "Sicil No", value: (r) => r.person.sicilNo },
  { key: "name", label: "Adı Soyadı", value: (r) => `${r.person.firstName} ${r.person.lastName}` },
  // Şube: kişinin SGK işyeri (E-Bildirge'deki "Kişiler" ile aynı), ekip değil
  { key: "branch", label: "Şube", value: (r) => r.workplace?.label ?? "İşyeri yok" },
  { key: "case", label: "Vaka", value: (r) => REPORT_CASE_LABELS[r.caseType] },
  { key: "tracking", label: "Rapor Takip No", value: (r) => r.trackingNo ?? "" },
  { key: "source", label: "Kaynak", value: (r) => (r.medulaRaporId ? "SGK" : "Elle") },
  { key: "sgkResult", label: "SGK Sonucu", value: (r) => r.sgkResult ?? "", hidden: true },
  { key: "reportNo", label: "Rapor No", value: (r) => r.reportNo ?? "" },
  { key: "start", label: "Başlangıç", value: (r) => r.startDate, render: (r) => trDate(r.startDate) },
  { key: "end", label: "Bitiş", value: (r) => r.endDate, render: (r) => trDate(r.endDate) },
  { key: "return", label: "İşbaşı", value: (r) => r.returnDate, render: (r) => trDate(r.returnDate) },
  { key: "days", label: "Gün", align: "right", numeric: "int", value: (r) => r.days, total: "sum" },
  { key: "deadline", label: "Bildirim Son Gün", value: (r) => r.deadline ?? "", render: (r) => <DeadlineCell report={r} /> },
  { key: "facility", label: "Tesis", value: (r) => r.facility ?? "" },
  { key: "treatment", label: "Ayakta/Yatarak", value: (r) => (r.treatment === "YATARAK" ? "Yatarak" : "Ayakta") },
  {
    key: "work",
    label: "Çalışma Durumu",
    value: (r) => (r.didNotWork === null ? "" : r.didNotWork ? "Çalışmadı" : "Çalıştı"),
  },
  { key: "leave", label: "İzin", value: (r) => (r.leaveId ? "Oluşturuldu" : "") },
  { key: "files", label: "Belge", align: "right", numeric: "int", value: (r) => r.files.length, render: (r) => (r.files.length ? r.files.length : "") },
  { key: "approvedBy", label: "Onaylayan", value: (r) => r.approvedBy ?? "" },
  { key: "approvedAt", label: "Onay Tarihi", value: (r) => r.approvedAt, render: (r) => (r.approvedAt ? new Date(r.approvedAt).toLocaleDateString("tr-TR") : "") },
  { key: "note", label: "Açıklama", value: (r) => r.note ?? "", hidden: true },
  { key: "createdBy", label: "Giren", value: (r) => r.createdBy ?? "", hidden: true },
];

/** Personel Rapor Sorgulama (DİA PER6000) */
export function RaporSorgulamaScreen() {
  const router = useRouter();
  const [companyId, setCompanyId] = useState("");
  const [workplaceId, setWorkplaceId] = useState("");
  const [workplaces, setWorkplaces] = useState<ReportWorkplace[]>([]);
  /** SGK Vizite oturumları (şifre saklanmaz; SGK oturumu 30 dakika) */
  const [vizite, setVizite] = useState<ViziteWorkplace[]>([]);
  const [viziteOpen, setViziteOpen] = useState(false);
  const [status, setStatus] = useState<ReportSearch["status"]>("PENDING");
  const [mode, setMode] = useState<ReportSearch["mode"]>("DATE");
  const [date, setDate] = useState(today());
  const [trackingNo, setTrackingNo] = useState("");
  const [caseType, setCaseType] = useState<ReportSearch["caseType"]>("HASTALIK");
  const [rows, setRows] = useState<SickReport[] | null>(null);
  /** Rapor Okundu/Kapat: 2 aşamalı (özet → kontrol ettim → gönder) */
  const [closing, setClosing] = useState(false);
  /** Sil: tarayıcı penceresi yerine Kokpit onay kutusu */
  const [askDelete, setAskDelete] = useState(false);
  const [reminders, setReminders] = useState<ReportReminders>({ soon: [], overdue: [] });
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<SickReport | "new" | null>(null);
  const [approving, setApproving] = useState(false);
  const [contact, setContact] = useState<"view" | "edit" | null>(null);
  const [people, setPeople] = useState<PayrollPerson[]>([]);

  const loadVizite = useCallback(() => {
    fetchViziteStatus().then((r) => setVizite(r.workplaces)).catch(() => undefined);
  }, []);
  useEffect(() => {
    loadVizite();
    // Kalan dakika ve süresi dolan bağlantı için
    const timer = setInterval(loadVizite, 60_000);
    return () => clearInterval(timer);
  }, [loadVizite]);
  const connected = vizite.filter((w) => w.connected);
  const automatic = vizite.filter((w) => w.auto.enabled || w.auto.lastError);
  // search her dakikalık durum yenilemesinde yeniden çalışmasın (seçim kaybolmasın)
  const connectedRef = useRef(connected);
  useEffect(() => {
    connectedRef.current = connected;
  });

  const search = useCallback(async (withSgk = false) => {
    try {
      // Rapor Sorgula (SGK'ya bağlıyken, tarihe göre): önce SGK'daki raporlar alınır
      const targets = withSgk && mode === "DATE" ? connectedRef.current.filter((w) => !workplaceId || String(w.id) === workplaceId) : [];
      const notes: string[] = [];
      for (const w of targets) {
        const r = await fetchFromVizite({ workplaceId: w.id, mode: "DATE", date });
        notes.push(
          `${w.label}: SGK'da ${r.found} rapor, ${r.created} yeni, ${r.updated} güncellendi` +
            (r.missing.length ? `; Kokpit'te TC'si bulunamayan: ${r.missing.join(", ")}` : "") +
            (r.skipped.length ? `; alınamayan: ${r.skipped.join(", ")}` : "") +
            (r.limitReached ? "; SGK en çok 100 rapor döndürür, okunanları kapatıp yeniden sorgulayın" : ""),
        );
      }
      if (notes.length) setMessage(`${notes.join(". ")}.`);
      const result = await fetchReports({ status, mode, date: mode === "DATE" ? date : undefined, trackingNo: mode === "TRACKING" ? trackingNo : undefined, caseType, companyId: companyId || undefined, workplaceId: workplaceId || undefined });
      setRows(result.reports);
      setWorkplaces(result.workplaces);
      setReminders(result.reminders);
      setSelected(new Set());
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
    // Rapor Sorgula düğmesine basınca çalışır; tarih/takip no yazarken değil
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, caseType, companyId, workplaceId, mode]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void search();
  }, [search]);

  useEffect(() => {
    fetchWageCards().then((cards) => setPeople(cards.map((card) => card.person))).catch(() => undefined);
  }, []);

  // Firma ve Şube seçenekleri SGK işyerlerinden (E-Bildirge ile aynı)
  const companies = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of workplaces) map.set(String(w.companyId ?? 0), w.company ?? "Firmasız (GENEL)");
    return [...map].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [workplaces]);
  const branchOptions = workplaces.filter((w) => !companyId || String(w.companyId ?? 0) === companyId);
  const chosen = (rows ?? []).filter((row) => selected.has(row.id));
  const single = chosen.length === 1 ? chosen[0] : null;
  const running = chosen.filter((row) => !row.canApprove);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await action());
      await search();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="Personel Rapor Sorgulama" description="SGK istirahat raporları: onay (çalışmadı/çalıştı bildirimi), izin oluşturma ve okundu/kapat."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <FormField label="Firma">
          <select
            className={cn(selectClass, "min-w-40")}
            value={companyId}
            onChange={(e) => {
              setCompanyId(e.target.value);
              setWorkplaceId("");
            }}
          >
            <option value="">Tüm firmalar</option>
            {companies.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </FormField>
        <FormField label="Şube">
          <select className={cn(selectClass, "min-w-40")} value={workplaceId} onChange={(e) => setWorkplaceId(e.target.value)}>
            <option value="">Tüm şubeler</option>
            {branchOptions.map((w) => <option key={w.id} value={String(w.id)}>{companyId ? w.name : w.label}</option>)}
            <option value="0">İşyeri bulunamayanlar</option>
          </select>
        </FormField>
        <Button variant="outline" onClick={() => setViziteOpen(true)}>
          <PlugZap aria-hidden />
          SGK Viz.Uyg.Bağlan
        </Button>
        {automatic.map((w) => (
          <span
            key={`auto-${w.id}`}
            className={cn(
              "rounded-full px-3 py-1 text-xs",
              w.auto.lastError ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200" : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
            )}
            title={w.auto.lastError ?? w.auto.lastResult ?? undefined}
          >
            {w.label}: {w.auto.lastError ? "otomatik çekim hatası" : `otomatik çekiliyor${w.auto.lastAt ? `, son ${timeOf(w.auto.lastAt)}` : ""}`}
          </span>
        ))}
        {connected.length > 0 && (
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
            SGK bağlı: {connected.map((w) => `${w.label} (${w.minutesLeft} dk)`).join(", ")}
          </span>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setContact("view")}>İşveren İletişim Bilgilerini Görüntüle</Button>
          <Button variant="outline" onClick={() => setContact("edit")}>İşveren İletişim Bilgilerini Güncelle</Button>
        </div>
        <div className="basis-full" />
        <FormField label="Rapor türleri">
          <select className={cn(selectClass, "min-w-44")} value={status} onChange={(e) => setStatus(e.target.value as ReportSearch["status"])}>
            {(Object.keys(REPORT_STATUS_LABELS) as (keyof typeof REPORT_STATUS_LABELS)[]).map((key) => (
              <option key={key} value={key}>{REPORT_STATUS_LABELS[key]}</option>
            ))}
            <option value="ALL">Tümü</option>
          </select>
        </FormField>
      </div>

      <form
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void search(true);
        }}
      >
        <FormField label="Rapor Arama">
          <select className={cn(selectClass, "min-w-44")} value={mode} onChange={(e) => setMode(e.target.value as ReportSearch["mode"])}>
            <option value="DATE">Tarihe Göre</option>
            <option value="TRACKING">Rapor Takip No&apos;ya Göre</option>
            <option value="ALL">Tümü</option>
          </select>
        </FormField>
        {mode === "DATE" && (
          <FormField label="Tarih">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
          </FormField>
        )}
        {mode === "TRACKING" && (
          <FormField label="Rapor Takip No">
            <Input value={trackingNo} onChange={(e) => setTrackingNo(e.target.value)} className="w-44" />
          </FormField>
        )}
        <FormField label="Vaka">
          <select className={cn(selectClass, "min-w-40")} value={caseType} onChange={(e) => setCaseType(e.target.value as ReportSearch["caseType"])}>
            {(Object.keys(REPORT_CASE_LABELS) as ReportCaseType[]).map((key) => <option key={key} value={key}>{REPORT_CASE_LABELS[key]}</option>)}
            <option value="ALL">Tümü</option>
          </select>
        </FormField>
        <Button type="submit">
          <Search aria-hidden />
          Rapor Sorgula
        </Button>
        <p className="basis-full text-xs text-muted-foreground">
          {connected.length > 0
            ? "SGK'ya bağlısınız: Rapor Sorgula (tarihe göre) önce SGK'daki açık raporları getirir; Onayla ve Okundu/Kapat SGK'dan gelen raporlarda SGK'ya da gider."
            : "Tarihe göre: o gün istirahatli olanlar ve o gün girilen raporlar. SGK'daki raporları getirmek için önce \"SGK Viz.Uyg.Bağlan\" ile bağlanın; bağlanmadan \"Rapor Ekle\" ile elle girilebilir."}
        </p>
      </form>

      {reminders.overdue.length > 0 && (
        <Notice tone="error">
          SGK bildirim süresi geçmiş {reminders.overdue.length} rapor: {reminders.overdue.join(", ")}. Geç bildirimde de idari para cezası uygulanır; SGK Vizite&apos;de hemen onaylayın.
        </Notice>
      )}
      {reminders.soon.length > 0 && (
        <Notice tone="info">
          Bildirim son günü 7 gün içinde olan {reminders.soon.length} rapor: {reminders.soon.join(", ")}.
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}

      <DataGrid
        columns={COLUMNS}
        rows={rows ?? []}
        rowKey={(row) => row.id}
        selected={selected}
        onSelectedChange={setSelected}
        multiSelect
        onOpen={(row) => setEditing(row)}
        storageKey="kokpit.payroll.rapor-sorgulama.columns"
        loading={rows === null}
        totalLabelKey="status"
        emptyText="Bu ölçütlere uyan rapor yok."
      />

      <PayrollActionBar>
        <Button variant="outline" onClick={() => setEditing("new")}>
          <Plus aria-hidden />
          Rapor Ekle
        </Button>
        <Button variant="outline" disabled={!single || single.status !== "PENDING"} onClick={() => single && setEditing(single)}>
          <Pencil aria-hidden />
          Değiştir
        </Button>
        <Button
          variant="outline"
          disabled={chosen.length === 0 || busy || chosen.some((row) => row.status !== "PENDING")}
          onClick={() => setAskDelete(true)}
        >
          <Trash2 aria-hidden />
          Sil
        </Button>
        <span className="mx-1 h-6 w-px bg-border" />
        <Button
          variant="secondary"
          disabled={!single || !!single.leaveId || busy}
          title="Raporu onaylı Rapor-İstirahat izni olarak açar"
          onClick={() =>
            single &&
            void run(async () => {
              const result = await createLeaveFromReport(single.id);
              return `${personName(single.person)} için ${trDate(single.startDate)} – ${trDate(single.endDate)} Rapor-İstirahat izni oluşturuldu. ${refreshText(result.timesheets)}`;
            })
          }
        >
          <CalendarPlus aria-hidden />
          İzin Oluştur
        </Button>
        <Button
          variant="secondary"
          disabled={chosen.length === 0 || busy || chosen.every((row) => row.status === "CLOSED")}
          onClick={() => setClosing(true)}
        >
          <MailOpen aria-hidden />
          Rapor Okundu/Kapat
        </Button>
        <Button
          variant="destructive"
          disabled={chosen.length === 0 || busy || chosen.some((row) => row.status !== "PENDING") || running.length > 0}
          title={running.length > 0 ? "Bildirim rapor bittikten sonra verilir: seçilenlerden biri hâlâ sürüyor." : undefined}
          onClick={() => setApproving(true)}
        >
          <CheckCheck aria-hidden />
          Onayla
        </Button>
        <span className="mx-1 h-6 w-px bg-border" />
        <Button variant="secondary" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>

      {editing && (
        <ReportPanel
          report={editing === "new" ? null : editing}
          people={people}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            setMessage(text);
            void search();
          }}
          onFilesChanged={() => void search()}
        />
      )}
      <ConfirmDialog
        open={askDelete}
        title={`${chosen.length} rapor silinsin mi?`}
        confirmLabel="Sil"
        onCancel={() => setAskDelete(false)}
        onConfirm={() => {
          setAskDelete(false);
          void run(async () => `${(await deleteReports(chosen.map((row) => row.id))).deleted} rapor silindi.`);
        }}
      >
        Seçilen raporlar Kokpit&apos;ten silinir. SGK&apos;ya bir şey gönderilmez.
      </ConfirmDialog>
      {closing && (
        <ClosePanel
          rows={chosen.filter((row) => row.status !== "CLOSED")}
          onClose={() => setClosing(false)}
          onConfirm={() => {
            setClosing(false);
            void run(async () => {
              const result = await closeReports(chosen.map((row) => row.id));
              return `${result.updated} rapor okundu olarak kapatıldı.${result.rejected.length ? ` SGK'da kapatılamayanlar: ${result.rejected.join("; ")}.` : ""}`;
            });
          }}
        />
      )}
      {approving && (
        <ApprovePanel
          rows={chosen}
          onClose={() => setApproving(false)}
          onApprove={(didNotWork) => {
            setApproving(false);
            void run(async () => {
              const result = await approveReports(chosen.map((row) => row.id), didNotWork);
              const parts = [`${result.updated} rapor "${didNotWork ? "çalışmadı" : "çalıştı"}" bildirimiyle onaylandı`];
              if (result.sentToSgk) parts.push(`${result.sentToSgk} tanesi SGK'ya gönderildi`);
              if (result.manualOnly) parts.push(`elle girilen ${result.manualOnly} raporun onayını SGK Vizite'de de verin`);
              if (result.rejected.length) parts.push(`SGK'nın kabul etmedikleri (Kokpit'te de onaylanmadı): ${result.rejected.join("; ")}`);
              return `${parts.join(". ")}.`;
            });
          }}
        />
      )}
      {contact && <ContactPanel editable={contact === "edit"} connected={connected} onClose={() => setContact(null)} />}
      {viziteOpen && (
        <ViziteConnectPanel
          workplaces={vizite}
          onChange={(next) => {
            setVizite(next);
            setMessage(null);
          }}
          onClose={() => setViziteOpen(false)}
        />
      )}
    </div>
  );
}

function ReportPanel({
  report,
  people,
  onClose,
  onSaved,
  onFilesChanged,
}: {
  report: SickReport | null;
  people: PayrollPerson[];
  onClose: () => void;
  onSaved: (message: string) => void;
  onFilesChanged: () => void;
}) {
  const readOnly = !!report && report.status !== "PENDING";
  const [form, setForm] = useState<SickReportInput>(() =>
    report
      ? {
          userId: report.person.id,
          caseType: report.caseType,
          trackingNo: report.trackingNo,
          reportNo: report.reportNo,
          facility: report.facility,
          treatment: report.treatment,
          startDate: report.startDate,
          endDate: report.endDate,
          returnDate: report.returnDate,
          note: report.note,
        }
      : { userId: 0, caseType: "HASTALIK", trackingNo: null, reportNo: null, facility: null, treatment: "AYAKTA", startDate: today(), endDate: today(), returnDate: null, note: null },
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<SickReportInput>) => setForm((f) => ({ ...f, ...patch }));
  const person = people.find((p) => p.id === form.userId) ?? (report?.person.id === form.userId ? report.person : null);
  const text = (key: "trackingNo" | "reportNo" | "facility" | "note") => ({
    value: form[key] ?? "",
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value || null } as Partial<SickReportInput>),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.userId) return setError("Personel seçin.");
    setBusy(true);
    setError(null);
    try {
      if (report) await updateReport(report.id, form);
      else await createReport(form);
      onSaved(report ? "Rapor güncellendi." : "Rapor eklendi.");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <SidePanel label="İstirahat raporu" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">{report ? "İstirahat raporu" : "Rapor ekle"}</h2>
          <p className="text-sm text-muted-foreground">Bilgileri SGK Vizite&apos;deki rapordan yazın.</p>
        </div>
        <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <span className="mb-1.5 block text-sm font-medium">Personel</span>
            <Lookup
              label="Personel"
              code={person?.sicilNo ?? ""}
              name={person ? personName(person) : ""}
              items={people.filter((p) => p.isActive || p.id === form.userId).map((p) => ({ key: p.id, code: p.sicilNo, name: personName(p) }))}
              onPick={(key) => set({ userId: Number(key) })}
              disabled={readOnly}
            />
          </div>
          <FormField label="Vaka">
            <select className={selectClass} value={form.caseType} onChange={(e) => set({ caseType: e.target.value as ReportCaseType })}>
              {(Object.keys(REPORT_CASE_LABELS) as ReportCaseType[]).map((key) => <option key={key} value={key}>{REPORT_CASE_LABELS[key]}</option>)}
            </select>
          </FormField>
          <FormField label="Ayakta / Yatarak">
            <select className={selectClass} value={form.treatment} onChange={(e) => set({ treatment: e.target.value as SickReportInput["treatment"] })}>
              <option value="AYAKTA">Ayakta</option>
              <option value="YATARAK">Yatarak</option>
            </select>
          </FormField>
          <FormField label="Rapor takip no">
            <Input maxLength={40} {...text("trackingNo")} />
          </FormField>
          <FormField label="Rapor no">
            <Input maxLength={40} {...text("reportNo")} />
          </FormField>
          <FormField label="İstirahat başlangıç">
            <Input type="date" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} required />
          </FormField>
          <FormField label="İstirahat bitiş">
            <Input type="date" value={form.endDate} onChange={(e) => set({ endDate: e.target.value })} required />
          </FormField>
          <FormField label="İşbaşı tarihi">
            <Input type="date" value={form.returnDate ?? ""} onChange={(e) => set({ returnDate: e.target.value || null })} />
          </FormField>
          <FormField label="Tesis (hastane)">
            <Input maxLength={160} {...text("facility")} />
          </FormField>
          <div className="sm:col-span-2">
            <FormField label="Açıklama">
              <Input maxLength={500} {...text("note")} />
            </FormField>
          </div>
        </fieldset>
        {report ? (
          <ReportFiles reportId={report.id} initial={report.files} onChanged={onFilesChanged} />
        ) : (
          <p className="text-xs text-muted-foreground">Rapor belgesini (PDF ya da fotoğraf) rapor kaydedildikten sonra ekleyebilirsiniz.</p>
        )}
        {readOnly && <Notice tone="info">Onaylanmış ya da kapatılmış rapor değiştirilemez; belge eklenebilir.</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex gap-2">
          {!readOnly && <Button type="submit" disabled={busy}>Kaydet</Button>}
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
        </div>
      </form>
    </SidePanel>
  );
}

/** Rapor belgeleri: sağlık bilgisi, her açılış kişinin hassas bilgi kaydına yazılır */
function ReportFiles({ reportId, initial, onChanged }: { reportId: number; initial: SickReportFile[]; onChanged: () => void }) {
  const [files, setFiles] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setError(null);
    try {
      const added: SickReportFile[] = [];
      for (const file of Array.from(list)) added.push(await uploadReportFile(reportId, file));
      setFiles((current) => [...current, ...added]);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function open(file: SickReportFile) {
    // Sekmeyi tıklamayla aç (açılır pencere engellenmesin), dosya gelince içine yükle
    const tab = window.open("", "_blank");
    try {
      const url = URL.createObjectURL(await fetchReportFileBlob(reportId, file.id));
      if (tab) tab.location.href = url;
      else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      tab?.close();
      setError(errorText(err));
    }
  }

  const [askFile, setAskFile] = useState<SickReportFile | null>(null);

  async function remove(file: SickReportFile) {
    try {
      await deleteReportFile(reportId, file.id);
      setFiles((current) => current.filter((item) => item.id !== file.id));
      onChanged();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border p-3">
      <ConfirmDialog
        open={askFile !== null}
        title="Belge silinsin mi?"
        confirmLabel="Sil"
        onCancel={() => setAskFile(null)}
        onConfirm={() => {
          const file = askFile;
          setAskFile(null);
          if (file) void remove(file);
        }}
      >
        &quot;{askFile?.fileName}&quot; rapordan silinecek.
      </ConfirmDialog>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Rapor belgesi</h3>
        <label className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-input px-2.5 py-1 text-sm hover:bg-muted", busy && "pointer-events-none opacity-60")}>
          <Paperclip className="size-4" aria-hidden />
          {busy ? "Yükleniyor…" : "Belge Ekle"}
          <input
            type="file"
            className="sr-only"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.doc,.docx"
            onChange={(e) => {
              void upload(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {files.length === 0 ? (
        <p className="text-xs text-muted-foreground">Belge eklenmemiş. PDF, Word ya da fotoğraf; en fazla 10 MB.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {files.map((file) => (
            <li key={file.id} className="flex items-center gap-2 text-sm">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <button type="button" className="min-w-0 flex-1 truncate text-left underline-offset-2 hover:underline" onClick={() => void open(file)}>
                {file.fileName}
              </button>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{Math.max(1, Math.round(file.size / 1024))} KB</span>
              <Button type="button" size="sm" variant="ghost" aria-label="Belgeyi sil" onClick={() => setAskFile(file)}>
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}

/**
 * SGK'ya beyan gönderen işlemlerin 2. adımı: ne gönderileceği listelenir, kullanıcı
 * "kontrol ettim" kutusunu işaretlemeden gönder düğmesi açılmaz.
 */
function SgkConfirm({
  title,
  lines,
  note,
  action,
  onBack,
  onConfirm,
}: {
  title: string;
  lines: string[];
  note?: string;
  action: string;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const [checked, setChecked] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">2. adım: kontrol</p>
        <h3 className="text-base font-semibold">{title}</h3>
      </div>
      <ul className="max-h-72 list-disc overflow-y-auto rounded-md border border-border py-2 pl-7 pr-3 text-sm">
        {lines.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
      {note && <Notice tone="info">{note}</Notice>}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-teal-600" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        Yukarıdaki bilgileri kontrol ettim. SGK&apos;ya gönderilen beyan Kokpit&apos;ten geri alınamaz.
      </label>
      <div className="flex gap-2">
        <Button variant="destructive" disabled={!checked} onClick={onConfirm}>{action}</Button>
        <Button variant="outline" onClick={onBack}>Geri</Button>
      </div>
    </div>
  );
}

const reportLine = (row: SickReport) =>
  `${personName(row.person)}: ${trDate(row.startDate)} – ${trDate(row.endDate)} (${row.days} gün, ${REPORT_CASE_LABELS[row.caseType]})${row.medulaRaporId ? "" : " · elle girilmiş, SGK'ya gitmez"}`;

/** Rapor Okundu/Kapat: 1. adım özet, 2. adım kontrol ve gönder */
function ClosePanel({ rows, onClose, onConfirm }: { rows: SickReport[]; onClose: () => void; onConfirm: () => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const fromSgk = rows.filter((row) => row.medulaRaporId).length;
  const pending = rows.filter((row) => row.status === "PENDING" && row.approvalRequired).length;
  return (
    <SidePanel label="Rapor okundu/kapat" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">{rows.length} raporu okundu olarak kapat</h2>
          <p className="text-sm text-muted-foreground">
            SGK&apos;dan gelen raporlar SGK Vizite&apos;de de kapatılır ve sonraki sorgularda gelmez. Onay gerektiren rapor kapatılırsa onay listesinden düşer.
          </p>
        </div>
        {step === 1 ? (
          <>
            {pending > 0 && <Notice tone="error">Seçilenlerden {pending} rapor henüz onaylanmadı ve SGK bildirimi gerekiyor. Kapatmadan önce onay verin.</Notice>}
            <Notice tone="info">{fromSgk} rapor SGK&apos;da kapatılacak{rows.length > fromSgk ? `, ${rows.length - fromSgk} elle girilmiş rapor yalnız Kokpit'te kapanır` : ""}.</Notice>
            <div className="flex gap-2">
              <Button disabled={rows.length === 0} onClick={() => setStep(2)}>Devam</Button>
              <Button variant="outline" onClick={onClose}>Vazgeç</Button>
            </div>
          </>
        ) : (
          <SgkConfirm title="Kapatılacak raporlar" lines={rows.map(reportLine)} action="SGK'da kapat" onBack={() => setStep(1)} onConfirm={onConfirm} />
        )}
      </div>
    </SidePanel>
  );
}

function ApprovePanel({ rows, onClose, onApprove }: { rows: SickReport[]; onClose: () => void; onApprove: (didNotWork: boolean) => void }) {
  const [didNotWork, setDidNotWork] = useState(true);
  const [step, setStep] = useState<1 | 2>(1);
  const count = rows.length;
  const fromSgk = rows.filter((row) => row.medulaRaporId).length;
  return (
    <SidePanel label="Raporu onayla" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">{count} raporu onayla</h2>
          <p className="text-sm text-muted-foreground">
            İşveren, sigortalının rapor süresinde çalışıp çalışmadığını bildirir. Yanlış bildirim idari para cezasına yol açabilir.
          </p>
        </div>
        {step === 2 ? (
          <SgkConfirm
            title={`"${didNotWork ? "Çalışmadı" : "Çalıştı"}" bildirimi verilecek raporlar`}
            lines={rows.map(reportLine)}
            note={didNotWork ? "Bu kişilerin rapor süresinde ÇALIŞMADIĞI bildirilecek." : "Bu kişilerin rapor süresinde ÇALIŞTIĞI bildirilecek; SGK bu günler için rapor parası ödemez."}
            action={fromSgk > 0 ? "SGK'ya gönder ve onayla" : "Onayla"}
            onBack={() => setStep(1)}
            onConfirm={() => onApprove(didNotWork)}
          />
        ) : (
        <>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="work" className="accent-teal-600" checked={didNotWork} onChange={() => setDidNotWork(true)} />
          Sigortalı rapor süresinde çalışmamıştır
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="work" className="accent-teal-600" checked={!didNotWork} onChange={() => setDidNotWork(false)} />
          Sigortalı rapor süresinde çalışmıştır
        </label>
        <Notice tone="info">
          {fromSgk > 0
            ? `SGK'dan gelen ${fromSgk} rapor için bildirim SGK Vizite'ye gönderilir; SGK kabul etmezse Kokpit'te de onaylanmaz.${count > fromSgk ? ` Elle girilen ${count - fromSgk} raporun onayını SGK Vizite'de ayrıca verin.` : ""}`
            : "Bu raporlar elle girildi: onay Kokpit'te kaydedilir, SGK'ya bildirim için aynı onayı SGK Vizite'de de verin."}
        </Notice>
        <div className="flex gap-2">
          <Button onClick={() => setStep(2)}>Devam</Button>
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
        </div>
        </>
        )}
      </div>
    </SidePanel>
  );
}

function ContactPanel({ editable, connected, onClose }: { editable: boolean; connected: ViziteWorkplace[]; onClose: () => void }) {
  const [form, setForm] = useState<EmployerContact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // SGK'daki kayıt (bağlıyken): e-posta ve cep telefonu
  const [sgkWorkplace, setSgkWorkplace] = useState(connected[0]?.id ?? null);
  const [sgk, setSgk] = useState<{ email: string; phone: string } | null>(null);
  const [sgkError, setSgkError] = useState<string | null>(null);
  const [sgkSaved, setSgkSaved] = useState(false);
  /** SGK'daki kayıt: değiştirmeden önceki hâli (2. adımda eski → yeni gösterilir) */
  const [sgkBefore, setSgkBefore] = useState<{ email: string; phone: string } | null>(null);
  const [sgkConfirming, setSgkConfirming] = useState(false);

  useEffect(() => {
    if (sgkWorkplace === null) return;
    fetchViziteContact(sgkWorkplace)
      .then((r) => {
        setSgk({ email: r.email ?? "", phone: r.phone ?? "" });
        setSgkBefore({ email: r.email ?? "", phone: r.phone ?? "" });
        setSgkError(null);
      })
      .catch((err) => setSgkError(errorText(err)));
  }, [sgkWorkplace]);

  async function saveSgk() {
    if (sgkWorkplace === null || !sgk) return;
    setSgkError(null);
    setSgkSaved(false);
    try {
      const r = await saveViziteContact({ workplaceId: sgkWorkplace, email: sgk.email, phone: sgk.phone });
      setSgk({ email: r.email ?? "", phone: r.phone ?? "" });
      setSgkBefore({ email: r.email ?? "", phone: r.phone ?? "" });
      setSgkConfirming(false);
      setSgkSaved(true);
    } catch (err) {
      setSgkError(errorText(err));
    }
  }

  useEffect(() => {
    fetchEmployerContact().then(setForm).catch((err) => setError(errorText(err)));
  }, []);

  const field = (key: keyof Omit<EmployerContact, "updatedAt">, label: string, type = "text") => (
    <FormField label={label}>
      <Input
        type={type}
        value={form?.[key] ?? ""}
        readOnly={!editable}
        onChange={(e) => setForm((f) => (f ? { ...f, [key]: e.target.value || null } : f))}
      />
    </FormField>
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    setError(null);
    try {
      setForm(await saveEmployerContact(form));
      setSaved(true);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <SidePanel label="İşveren iletişim bilgileri" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3 p-5">
        <h2 className="text-lg font-semibold">İşveren İletişim Bilgileri</h2>
        {form === null && !error ? (
          <p className="text-sm text-muted-foreground">Yükleniyor…</p>
        ) : (
          <>
            {field("contactName", "Yetkili adı soyadı")}
            {field("phone", "Telefon", "tel")}
            {field("mobile", "Cep telefonu", "tel")}
            {field("email", "E-posta", "email")}
            {field("address", "Adres")}
          </>
        )}
        <p className="text-xs text-muted-foreground">Kokpit&apos;te tutulur.</p>
        {error && <Notice tone="error">{error}</Notice>}
        {saved && <Notice tone="success">Kaydedildi.</Notice>}

        <div className="mt-2 flex flex-col gap-3 rounded-xl border border-border p-3">
          <h3 className="text-sm font-semibold">SGK Vizite&apos;deki kayıt</h3>
          {connected.length === 0 ? (
            <p className="text-xs text-muted-foreground">SGK&apos;daki e-posta ve cep telefonunu görmek ya da güncellemek için önce &quot;SGK Viz.Uyg.Bağlan&quot; ile bağlanın.</p>
          ) : (
            <>
              {connected.length > 1 && (
                <FormField label="SGK işyeri">
                  <select className={selectClass} value={sgkWorkplace ?? ""} onChange={(e) => setSgkWorkplace(Number(e.target.value))}>
                    {connected.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                  </select>
                </FormField>
              )}
              <FormField label="E-posta (SGK)">
                <Input type="email" value={sgk?.email ?? ""} readOnly={!editable} onChange={(e) => setSgk((v) => (v ? { ...v, email: e.target.value } : v))} />
              </FormField>
              <FormField label="Cep telefonu (SGK)">
                <Input type="tel" placeholder="05XXXXXXXXX" value={sgk?.phone ?? ""} readOnly={!editable} onChange={(e) => setSgk((v) => (v ? { ...v, phone: e.target.value } : v))} />
              </FormField>
              {sgkError && <Notice tone="error">{sgkError}</Notice>}
              {sgkSaved && <Notice tone="success">SGK&apos;da güncellendi.</Notice>}
              {editable && !sgkConfirming && (
                <div>
                  <Button type="button" variant="outline" disabled={!sgk} onClick={() => { setSgkSaved(false); setSgkConfirming(true); }}>SGK&apos;ya kaydet</Button>
                </div>
              )}
              {editable && sgkConfirming && sgk && (
                <SgkConfirm
                  title="SGK Vizite'deki iletişim bilgisi değişecek"
                  lines={[
                    `E-posta: ${sgkBefore?.email || "—"} → ${sgk.email || "—"}`,
                    `Cep telefonu: ${sgkBefore?.phone || "—"} → ${sgk.phone || "—"}`,
                  ]}
                  note="SGK rapor bildirimlerini bu e-posta ve telefona gönderir."
                  action="SGK'da güncelle"
                  onBack={() => setSgkConfirming(false)}
                  onConfirm={() => void saveSgk()}
                />
              )}
            </>
          )}
        </div>
        <div className="flex gap-2">
          {editable && <Button type="submit">Kaydet</Button>}
          <Button type="button" variant="outline" onClick={onClose}>Kapat</Button>
        </div>
      </form>
    </SidePanel>
  );
}

/**
 * SGK Viz.Uyg.Bağlan: Vizite kullanıcı kodu, işyeri kodu ve web servis şifresi.
 * Elle bağlanmada şifre saklanmaz (30 dakikalık SGK oturumu). "Otomatik çek" seçilirse şifre
 * şifreli saklanır ve sunucu raporları her sabah kendisi çeker.
 */
function ViziteConnectPanel({
  workplaces,
  onChange,
  onClose,
}: {
  workplaces: ViziteWorkplace[];
  onChange: (next: ViziteWorkplace[]) => void;
  onClose: () => void;
}) {
  const [workplaceId, setWorkplaceId] = useState(workplaces.find((w) => !w.connected)?.id ?? workplaces[0]?.id ?? null);
  const chosen = workplaces.find((w) => w.id === workplaceId) ?? null;
  const [kullaniciAdi, setKullaniciAdi] = useState("");
  const [isyeriKodu, setIsyeriKodu] = useState(chosen?.viziteIsyeriKodu ?? "");
  const [sifre, setSifre] = useState("");
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Kokpit onay kutuları (tarayıcının "localhost mesajı" penceresi yerine) */
  const [ask, setAsk] = useState<"enable" | "disable" | "site" | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (workplaceId === null) return;
    // Otomatik çekim ayrıca sorulur
    if (auto) return setAsk("enable");
    void save();
  }

  async function save() {
    if (workplaceId === null) return;
    setBusy(true);
    setError(null);
    try {
      const body = { workplaceId, kullaniciAdi, isyeriKodu, sifre };
      const result = auto ? await enableViziteAuto(body) : await connectVizite(body);
      setSifre("");
      setAuto(false);
      onChange(result.workplaces);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SidePanel label="SGK Vizite bağlantısı" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4 p-5" autoComplete="off">
        <div>
          <h2 className="text-lg font-semibold">SGK Vizite bağlantısı</h2>
          <p className="text-sm text-muted-foreground">
            SGK&apos;nın Vizite web servisine bağlanır. Elle bağlanmada şifre saklanmaz; bağlantı SGK&apos;nın verdiği 30 dakika boyunca açık kalır. &quot;Otomatik çek&quot; seçilirse şifre şifreli saklanır ve raporlar her sabah (08:00) kendiliğinden gelir.
          </p>
        </div>

        {workplaces.length === 0 ? (
          <Notice tone="error">Tanımlı SGK işyeri yok. Önce E-Bildirge Hazırlama &gt; İşyerleri&apos;nden işyeri ekleyin.</Notice>
        ) : (
          <>
            <FormField label="SGK işyeri">
              <select
                className={selectClass}
                value={workplaceId ?? ""}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setWorkplaceId(id);
                  setIsyeriKodu(workplaces.find((w) => w.id === id)?.viziteIsyeriKodu ?? "");
                }}
              >
                {workplaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                    {w.connected ? ` · bağlı (${w.minutesLeft} dk)` : ""}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Kullanıcı kodu (TC kimlik no)">
              <Input inputMode="numeric" maxLength={11} value={kullaniciAdi} onChange={(e) => setKullaniciAdi(e.target.value.replace(/\D/g, ""))} required />
            </FormField>
            <FormField label="İşyeri kodu">
              <Input inputMode="numeric" maxLength={4} value={isyeriKodu} onChange={(e) => setIsyeriKodu(e.target.value.replace(/\D/g, ""))} required />
            </FormField>
            <FormField label="Web servis şifresi">
              <Input type="password" autoComplete="new-password" value={sifre} onChange={(e) => setSifre(e.target.value)} required />
            </FormField>
            <p className="text-xs text-muted-foreground">
              Bilgiler e-Bildirge / Vizite&apos;ye giriş bilgileridir; web servis şifresi SGK&apos;dan ayrıca alınır.
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-teal-600" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
              <span>
                Şifreyi şifreli sakla, raporları her sabah otomatik çek
                <span className="block text-xs text-muted-foreground">Rapor Sorgula&apos;ya basmadan liste güncel kalır. Onay (çalışmadı beyanı) otomatik verilmez.</span>
              </span>
            </label>
            {chosen?.auto.enabled || chosen?.auto.lastError ? (
              <div className="rounded-md border border-border p-3 text-sm">
                <p className="font-medium">
                  Otomatik çekim: {chosen.auto.enabled ? `açık (kullanıcı kodu ${chosen.auto.kullaniciAdi ?? "—"})` : "kapalı"}
                </p>
                {chosen.auto.enabled && !chosen.auto.lastAt && (
                  <p className="text-xs text-muted-foreground">Henüz çekilmedi; ilk çekim {chosen.auto.since ? "açıldığı günün ertesi sabahı" : "sabah"} 08:00&apos;den sonra.</p>
                )}
                {chosen.auto.lastAt && <p className="text-xs text-muted-foreground">Son çekim: {trDate(chosen.auto.lastAt.slice(0, 10))} {timeOf(chosen.auto.lastAt)}</p>}
                {chosen.auto.lastResult && !chosen.auto.lastError && <p className="text-xs text-muted-foreground">{chosen.auto.lastResult}</p>}
                {chosen.auto.lastError && <p className="text-xs text-destructive">{chosen.auto.lastError}</p>}
                {chosen.auto.enabled && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        void runViziteAutoNow(chosen.id)
                          .then((r) => onChange(r.workplaces))
                          .catch((err) => setError(errorText(err)))
                          .finally(() => setBusy(false));
                      }}
                    >
                      Şimdi çek
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setAsk("disable")}
                    >
                      Otomatik çekimi kapat
                    </Button>
                  </div>
                )}
              </div>
            ) : null}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || workplaceId === null}>
                <PlugZap aria-hidden />
                {auto ? "Kaydet ve otomatik çek" : chosen?.connected ? "Yeniden bağlan" : "Bağlan"}
              </Button>
              {chosen?.connected && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (workplaceId !== null) void disconnectVizite(workplaceId).then((r) => onChange(r.workplaces));
                  }}
                >
                  <Unplug aria-hidden />
                  Bağlantıyı kes
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => setAsk("site")}
              >
                <ExternalLink aria-hidden />
                Vizite sitesini aç
              </Button>
              <Button type="button" variant="outline" onClick={onClose}>Kapat</Button>
            </div>
          </>
        )}
      </form>
      <ConfirmDialog
        open={ask === "enable"}
        tone="default"
        title={`${chosen?.label ?? "Bu işyeri"} için otomatik çekim açılsın mı?`}
        confirmLabel="Otomatik çekimi aç"
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          setAsk(null);
          void save();
        }}
      >
        <ul className="list-disc space-y-1 pl-4">
          <li>Web servis şifresi Kokpit&apos;te şifreli saklanacak.</li>
          <li>Raporlar hemen çekilmez; yarın sabahtan itibaren her gün 08:00&apos;den sonra çekilir.</li>
          <li>SGK&apos;ya hiçbir beyan (onay, okundu/kapat) otomatik gönderilmez.</li>
        </ul>
      </ConfirmDialog>
      <ConfirmDialog
        open={ask === "disable"}
        title="Otomatik çekim kapatılsın mı?"
        confirmLabel="Kapat ve şifreyi sil"
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          setAsk(null);
          if (chosen) void disableViziteAuto(chosen.id).then((r) => onChange(r.workplaces)).catch((err) => setError(errorText(err)));
        }}
      >
        Saklanan web servis şifresi silinir; raporlar artık kendiliğinden gelmez.
      </ConfirmDialog>
      <ConfirmDialog
        open={ask === "site"}
        tone="default"
        title="SGK Vizite sitesi açılsın mı?"
        confirmLabel="Siteyi aç"
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          setAsk(null);
          window.open(VIZITE_URL, "_blank", "noopener,noreferrer");
        }}
      >
        SGK Vizite sitesi yeni sekmede açılacak.
      </ConfirmDialog>
    </SidePanel>
  );
}

/** ISO zaman → İstanbul saati (SS:DD) */
function timeOf(iso: string): string {
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
