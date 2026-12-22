"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, CheckCheck, ExternalLink, FileText, MailOpen, Paperclip, Pencil, Plus, Search, Trash2, X } from "lucide-react";

import { PayrollSidePanel as SidePanel } from "./payroll-side-panel";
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
  const [status, setStatus] = useState<ReportSearch["status"]>("PENDING");
  const [mode, setMode] = useState<ReportSearch["mode"]>("DATE");
  const [date, setDate] = useState(today());
  const [trackingNo, setTrackingNo] = useState("");
  const [caseType, setCaseType] = useState<ReportSearch["caseType"]>("HASTALIK");
  const [rows, setRows] = useState<SickReport[] | null>(null);
  const [reminders, setReminders] = useState<ReportReminders>({ soon: [], overdue: [] });
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<SickReport | "new" | null>(null);
  const [approving, setApproving] = useState(false);
  const [contact, setContact] = useState<"view" | "edit" | null>(null);
  const [people, setPeople] = useState<PayrollPerson[]>([]);

  const search = useCallback(async () => {
    try {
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
        <Button
          variant="outline"
          onClick={() => {
            if (window.confirm("SGK Vizite uygulaması yeni sekmede açılacak. Giriş SGK işyeri kullanıcı adı ve şifrenizle sitede yapılır; Kokpit bu bilgileri tutmaz. Devam edilsin mi?")) {
              window.open(VIZITE_URL, "_blank", "noopener,noreferrer");
            }
          }}
        >
          <ExternalLink aria-hidden />
          SGK Viz.Uyg.Bağlan
        </Button>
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
          void search();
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
          Tarihe göre: o gün istirahatli olanlar ve o gün girilen raporlar. Kokpit SGK&apos;ya bağlanmaz; raporları SGK Vizite&apos;den bakıp &quot;Rapor Ekle&quot; ile girin.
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
          onClick={() => {
            if (!window.confirm(`${chosen.length} rapor silinsin mi?`)) return;
            void run(async () => `${(await deleteReports(chosen.map((row) => row.id))).deleted} rapor silindi.`);
          }}
        >
          <Trash2 aria-hidden />
          Sil
        </Button>
        <span className="mx-1 h-6 w-px bg-border" />
        <Button
          variant="secondary"
          disabled={!single || !!single.leaveId || busy}
          title="Raporu onaylı İstirahat izni olarak açar"
          onClick={() =>
            single &&
            void run(async () => {
              const result = await createLeaveFromReport(single.id);
              return `${personName(single.person)} için ${trDate(single.startDate)} – ${trDate(single.endDate)} İstirahat izni oluşturuldu. ${refreshText(result.timesheets)}`;
            })
          }
        >
          <CalendarPlus aria-hidden />
          İzin Oluştur
        </Button>
        <Button
          variant="secondary"
          disabled={chosen.length === 0 || busy || chosen.every((row) => row.status === "CLOSED")}
          onClick={() => void run(async () => `${(await closeReports(chosen.map((row) => row.id))).updated} rapor okundu olarak kapatıldı.`)}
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
      {approving && (
        <ApprovePanel
          count={chosen.length}
          onClose={() => setApproving(false)}
          onApprove={(didNotWork) => {
            setApproving(false);
            void run(async () => {
              const result = await approveReports(chosen.map((row) => row.id), didNotWork);
              return `${result.updated} rapor "${didNotWork ? "çalışmadı" : "çalıştı"}" bildirimiyle onaylandı. Aynı onayı SGK Vizite'de de verin.`;
            });
          }}
        />
      )}
      {contact && <ContactPanel editable={contact === "edit"} onClose={() => setContact(null)} />}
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
    <SidePanel label="İstirahat raporu" onClose={onClose} size="lg">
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

  async function remove(file: SickReportFile) {
    if (!window.confirm(`"${file.fileName}" silinsin mi?`)) return;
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
              <Button type="button" size="sm" variant="ghost" aria-label="Belgeyi sil" onClick={() => void remove(file)}>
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

function ApprovePanel({ count, onClose, onApprove }: { count: number; onClose: () => void; onApprove: (didNotWork: boolean) => void }) {
  const [didNotWork, setDidNotWork] = useState(true);
  return (
    <SidePanel label="Raporu onayla" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">{count} raporu onayla</h2>
          <p className="text-sm text-muted-foreground">
            İşveren, sigortalının rapor süresinde çalışıp çalışmadığını bildirir. Yanlış bildirim idari para cezasına yol açabilir.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="work" className="accent-teal-600" checked={didNotWork} onChange={() => setDidNotWork(true)} />
          Sigortalı rapor süresinde çalışmamıştır
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="work" className="accent-teal-600" checked={!didNotWork} onChange={() => setDidNotWork(false)} />
          Sigortalı rapor süresinde çalışmıştır
        </label>
        <Notice tone="info">Bu onay Kokpit&apos;te kaydedilir. SGK&apos;ya bildirim için aynı onayı SGK Vizite&apos;de de verin.</Notice>
        <div className="flex gap-2">
          <Button onClick={() => onApprove(didNotWork)}>Onayla</Button>
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
        </div>
      </div>
    </SidePanel>
  );
}

function ContactPanel({ editable, onClose }: { editable: boolean; onClose: () => void }) {
  const [form, setForm] = useState<EmployerContact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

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
        <p className="text-xs text-muted-foreground">Kokpit&apos;te tutulur. SGK&apos;daki kayıt için aynı bilgileri SGK Vizite&apos;de güncelleyin.</p>
        {error && <Notice tone="error">{error}</Notice>}
        {saved && <Notice tone="success">Kaydedildi.</Notice>}
        <div className="flex gap-2">
          {editable && <Button type="submit">Kaydet</Button>}
          <Button type="button" variant="outline" onClick={onClose}>Kapat</Button>
        </div>
      </form>
    </SidePanel>
  );
}
