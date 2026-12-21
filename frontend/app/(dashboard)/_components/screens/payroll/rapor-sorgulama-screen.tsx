"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, CheckCheck, ExternalLink, MailOpen, Pencil, Plus, Search, Trash2, X } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  approveReports,
  closeReports,
  createLeaveFromReport,
  createReport,
  deleteReports,
  fetchEmployerContact,
  fetchReports,
  fetchWageCards,
  personName,
  REPORT_CASE_LABELS,
  REPORT_STATUS_LABELS,
  saveEmployerContact,
  updateReport,
  type EmployerContact,
  type PayrollPerson,
  type ReportCaseType,
  type ReportSearch,
  type SickReport,
  type SickReportInput,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { DataGrid, type GridColumn } from "./data-grid";
import { trDate } from "./ek-odeme-screen";
import { Lookup } from "./lookup-field";
import { BackLink, errorText, FormField, Notice, PayrollTabs, selectClass } from "./payroll-shared";

const VIZITE_URL = "https://uyg.sgk.gov.tr/vizite/welcome.do";

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const COLUMNS: GridColumn<SickReport>[] = [
  { key: "status", label: "Durum", value: (r) => REPORT_STATUS_LABELS[r.status] },
  { key: "sicil", label: "Sicil No", value: (r) => r.person.sicilNo },
  { key: "name", label: "Adı Soyadı", value: (r) => `${r.person.firstName} ${r.person.lastName}` },
  { key: "branch", label: "Şube", value: (r) => r.person.branch ?? "MERKEZ" },
  { key: "case", label: "Vaka", value: (r) => REPORT_CASE_LABELS[r.caseType] },
  { key: "tracking", label: "Rapor Takip No", value: (r) => r.trackingNo ?? "" },
  { key: "reportNo", label: "Rapor No", value: (r) => r.reportNo ?? "" },
  { key: "start", label: "Başlangıç", value: (r) => r.startDate, render: (r) => trDate(r.startDate) },
  { key: "end", label: "Bitiş", value: (r) => r.endDate, render: (r) => trDate(r.endDate) },
  { key: "return", label: "İşbaşı", value: (r) => r.returnDate, render: (r) => trDate(r.returnDate) },
  { key: "days", label: "Gün", align: "right", numeric: "int", value: (r) => r.days, total: "sum" },
  { key: "facility", label: "Tesis", value: (r) => r.facility ?? "" },
  { key: "treatment", label: "Ayakta/Yatarak", value: (r) => (r.treatment === "YATARAK" ? "Yatarak" : "Ayakta") },
  {
    key: "work",
    label: "Çalışma Durumu",
    value: (r) => (r.didNotWork === null ? "" : r.didNotWork ? "Çalışmadı" : "Çalıştı"),
  },
  { key: "leave", label: "İzin", value: (r) => (r.leaveId ? "Oluşturuldu" : "") },
  { key: "approvedBy", label: "Onaylayan", value: (r) => r.approvedBy ?? "" },
  { key: "approvedAt", label: "Onay Tarihi", value: (r) => r.approvedAt, render: (r) => (r.approvedAt ? new Date(r.approvedAt).toLocaleDateString("tr-TR") : "") },
  { key: "note", label: "Açıklama", value: (r) => r.note ?? "", hidden: true },
  { key: "createdBy", label: "Giren", value: (r) => r.createdBy ?? "", hidden: true },
];

/** Personel Rapor Sorgulama (DİA PER6000) */
export function RaporSorgulamaScreen() {
  const router = useRouter();
  const [branch, setBranch] = useState("");
  const [status, setStatus] = useState<ReportSearch["status"]>("PENDING");
  const [mode, setMode] = useState<ReportSearch["mode"]>("DATE");
  const [date, setDate] = useState(today());
  const [trackingNo, setTrackingNo] = useState("");
  const [caseType, setCaseType] = useState<ReportSearch["caseType"]>("HASTALIK");
  const [rows, setRows] = useState<SickReport[] | null>(null);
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
      setRows(await fetchReports({ status, mode, date: mode === "DATE" ? date : undefined, trackingNo: mode === "TRACKING" ? trackingNo : undefined, caseType, branch: branch || undefined }));
      setSelected(new Set());
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
    // Rapor Sorgula düğmesine basınca çalışır; tarih/takip no yazarken değil
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, caseType, branch, mode]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void search();
  }, [search]);

  useEffect(() => {
    fetchWageCards().then((cards) => setPeople(cards.map((card) => card.person))).catch(() => undefined);
  }, []);

  const branches = useMemo(() => [...new Set(people.map((p) => p.branch ?? "MERKEZ"))].sort((a, b) => a.localeCompare(b, "tr")), [people]);
  const chosen = (rows ?? []).filter((row) => selected.has(row.id));
  const single = chosen.length === 1 ? chosen[0] : null;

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
    <div className="flex flex-col gap-3">
      <PageHeader
        back={<BackLink />} title="Personel Rapor Sorgulama" description="SGK istirahat raporları: onay (çalışmadı/çalıştı bildirimi), izin oluşturma ve okundu/kapat.">
        <PayrollTabs />
      </PageHeader>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <FormField label="Firma">
          <select className={cn(selectClass, "min-w-40")} disabled>
            <option>GENEL</option>
          </select>
        </FormField>
        <FormField label="Şube">
          <select className={cn(selectClass, "min-w-40")} value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">Tüm şubeler</option>
            {branches.map((name) => <option key={name} value={name}>{name}</option>)}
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

      <div className="flex flex-wrap items-center justify-end gap-2">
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
              await createLeaveFromReport(single.id);
              return `${personName(single.person)} için ${trDate(single.startDate)} – ${trDate(single.endDate)} İstirahat izni oluşturuldu. Puantajı yeniden hazırlayınca rapor günleri prim gününden düşer.`;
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
          disabled={chosen.length === 0 || busy || chosen.some((row) => row.status !== "PENDING")}
          onClick={() => setApproving(true)}
        >
          <CheckCheck aria-hidden />
          Onayla
        </Button>
      </div>
      <div className="flex justify-center">
        <Button variant="secondary" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </div>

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
}: {
  report: SickReport | null;
  people: PayrollPerson[];
  onClose: () => void;
  onSaved: (message: string) => void;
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
              items={people.filter((p) => p.isActive || p.id === form.userId).map((p) => ({ key: p.id, code: p.sicilNo, name: personName(p), hint: p.branch ?? "" }))}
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
        {readOnly && <Notice tone="info">Onaylanmış ya da kapatılmış rapor değiştirilemez.</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex gap-2">
          {!readOnly && <Button type="submit" disabled={busy}>Kaydet</Button>}
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
        </div>
      </form>
    </SidePanel>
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
