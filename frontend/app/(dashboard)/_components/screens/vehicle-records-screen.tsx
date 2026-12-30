"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, CalendarClock, Car, ChevronDown, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fetchVehicles, fullName, type Vehicle } from "@/lib/vehicles";
import { useSessionUser } from "@/components/auth/route-guard";
import { loadUpcomingRecords, loadVehicleRecords, persistRecord, removeRecord, updateRegistrationOwner } from "@/lib/vehicle-records";
import { fetchAssignments, formatShort, splitIso, statusOf, todayInIstanbul, type Assignment } from "@/lib/assignments";
import { PlateBadge } from "./assignments/plate-badge";
import { ALERT_DAYS, isRenewed, VehicleAlertsBell } from "./vehicles/vehicle-alerts-bell";

export type Kind = "Poliçeler" | "Vergiler" | "Bakım-Onarım" | "Muayene" | "HGS-OGS" | "Yakıt/UTTS" | "Lastikler";
const kinds: Kind[] = ["Poliçeler", "Vergiler", "Muayene", "Bakım-Onarım", "HGS-OGS", "Yakıt/UTTS", "Lastikler"]; type Field = { name: string; label: string; type?: string; options?: string[]; required?: boolean };
const fields: Record<Kind, Field[]> = {
  "Poliçeler": [{ name: "type", label: "Poliçe türü", options: ["Trafik", "Kasko", "İMM", "Diğer"] }, { name: "company", label: "Sigorta şirketi", required: true }, { name: "number", label: "Poliçe numarası", required: true }, { name: "start", label: "Başlangıç tarihi", type: "date", required: true }, { name: "due", label: "Bitiş tarihi", type: "date", required: true }, { name: "amount", label: "Prim tutarı (₺)", type: "number" }, { name: "accounting", label: "Muhasebeye iletildi", type: "checkbox" }, { name: "file", label: "Poliçe PDF’i", type: "file" }],
  "Vergiler": [
    { name: "taxType", label: "Vergi türü", required: true },
    { name: "type", label: "Dönem", required: true },
    { name: "due", label: "Vade tarihi", type: "date", required: true },
    { name: "amount", label: "Tutar (₺)", type: "number", required: true },
    { name: "paid", label: "Ödendi", type: "checkbox" },
    { name: "date", label: "Ödeme tarihi", type: "date" },
  ],
  "Muayene": [{ name: "date", label: "Muayene tarihi", type: "date", required: true }, { name: "due", label: "Geçerlilik tarihi", type: "date", required: true }, { name: "company", label: "Kurum", required: true }, { name: "type", label: "Sonuç", options: ["Kusursuz", "Hafif kusurlu", "Ağır kusurlu", "Emniyetsiz"] }],
  "Bakım-Onarım": [{ name: "date", label: "Bakım tarihi", type: "date", required: true }, { name: "km", label: "Kilometre", type: "number", required: true }, { name: "type", label: "Bakım türü", options: ["Periyodik bakım", "Arıza / onarım", "Akü", "Lastik", "Diğer"] }, { name: "notes", label: "Yapılan işlemler", type: "textarea", required: true }, { name: "file", label: "Fatura / servis fişi", type: "file" }],

  "HGS-OGS": [{ name: "type", label: "Tür", options: ["HGS", "OGS"] }, { name: "company", label: "Banka / kurum", required: true }],
  "Yakıt/UTTS": [{ name: "type", label: "Yakıt cinsi", options: ["Dizel", "Benzin", "Benzin + LPG", "LPG", "Hibrit", "Elektrik"] }, { name: "tts", label: "TTS (taşıt tanıma)", options: ["Yok", "Halka", "Kart", "Halka + Kart"] }, { name: "company", label: "Montaj noktası", options: ["UTTS", "Turpak", "Diğer"] }, { name: "utts", label: "UTTS var", type: "checkbox" }, { name: "invoice", label: "UTTS faturası var", type: "checkbox" }], "Lastikler": [{ name: "size", label: "Lastik ebadı", required: true }, { name: "storage", label: "Depo yeri", required: true }, { name: "person", label: "Sorumlu personel", required: true }, { name: "date", label: "Sıra No / İşlem tarihi", type: "date", required: true }, { name: "type", label: "İşlem", options: ["Kışlık takıldı", "Yazlık takıldı", "Yeni alındı"] }, { name: "notes", label: "İşlem notu", type: "textarea" }],
};
export type Entry = { id: string; vehicleId: number; kind: Kind; values: Record<string, string>; attachment?: string };

/**
 * Akkaş Group'un ruhsat sahibi olabilecek firmaları.
 * Yeni firma eklemek için bu listeye bir satır eklemen yeterli.
 */
const GROUP_FIRMS = [
  "Akkaş Group",
  "Erkan Akkaş Danışmanlık Eğitim San. ve Tic. Ltd. Şti.",
  "Aker Patent · Erkan Akkaş",
  "Akkaş OSGB",
  "Akkaş STS",
  "Akkaş KVK",
  "Akkaş Teknoloji",
];
const inputClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-popover px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";
/** Halka/kart alanlarını Excel'deki tek "TTS" değerine çevirir */
function ttsOf(v: Record<string, string>) { return v.ring && v.card ? "Halka + Kart" : v.ring ? "Halka" : v.card ? "Kart" : "Yok"; }
function dateLabel(value: string) { const [y, m, d] = value.split("-"); return y && m && d ? `${d}.${m}.${y}` : value; }
function remaining(value: string) {
  const [y, m, d] = value.split("-").map(Number); const now = new Date();
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
function status(entry: Entry, all?: Entry[]) {
  if (entry.values.paid) return { text: "Ödendi", style: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300" };
  if (all && isRenewed(entry, all)) return { text: "Yenilendi", style: "bg-secondary text-muted-foreground" };
  if (!entry.values.due) return { text: "Kayıtlı", style: "bg-secondary text-muted-foreground" };
  const days = remaining(entry.values.due);
  return days < 0 ? { text: `${-days} gün gecikmiş`, style: "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300" } : days <= ALERT_DAYS ? { text: `${days} gün kaldı`, style: "bg-warning-muted text-warning" } : { text: "Geçerli", style: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300" };
}
function Badge({ entry, all }: { entry: Entry; all?: Entry[] }) { const s = status(entry, all); return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium", s.style)}>{s.text}</span>; }

function entryTitle(e: Entry) {
  const v = e.values;
  if (e.kind === "Poliçeler") return `${v.type || "Poliçe"} poliçesi`;
  if (e.kind === "Vergiler") return [v.taxType || "Vergi", v.type].filter(Boolean).join(" · ");
  if (e.kind === "Muayene") return "Muayene geçerliliği";
  if (e.kind === "Bakım-Onarım") return `Sonraki bakım${v.nextKm ? ` · ${Number(v.nextKm).toLocaleString("tr-TR")} km` : ""}`;
  if (e.kind === "Lastikler") return "Lastik değişimi";
  return [e.kind, v.type].filter(Boolean).join(" · ");
}
function entryDetail(e: Entry) {
  const v = e.values;
  return [v.company, e.kind === "Poliçeler" ? v.number : "", v.amount ? Number(v.amount).toLocaleString("tr-TR", { style: "currency", currency: "TRY" }) : ""].filter(Boolean).join(" · ");
}
function VehicleCell({ vehicle, firm }: { vehicle: Vehicle | undefined; firm: string }) {
  return <div className="min-w-0"><p className="truncate text-xs">{vehicle?.brandModel}</p><p className={cn("truncate text-[11px]", firm ? "text-subtle" : "text-warning")} title={firm}>{firm || "Firma girilmemiş"}</p></div>;
}

export function VehicleRecordsScreen({ vehicleId, initialVehicleId, upcoming = false }: {
  /** Araçlar › araç sayfası: yalnız bu araç */
  vehicleId?: number;
  /** Periyodikler: açılışta seçili araç; sonra değiştirilebilir */
  initialVehicleId?: number;
  upcoming?: boolean;
}) {
  const user = useSessionUser();
  const canManage = user?.permissions?.includes("vehicle-records:manage") ?? false;
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<number | null>(vehicleId ?? initialVehicleId ?? null);
  const [tab, setTab] = useState<"Genel" | Kind>("Genel");
  // Bölümler ilk açılışta hep açık; kullanıcı kapattıklarını burada tutarız
  const [closedKinds, setClosedKinds] = useState<Kind[]>([]);
  const toggleKind = (kind: Kind) => setClosedKinds(current => current.includes(kind) ? current.filter(k => k !== kind) : [...current, kind]);
  const [panel, setPanel] = useState<Kind | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
  const [vehicleQuery, setVehicleQuery] = useState("");
  const vehiclePicker = useRef<HTMLDetailsElement>(null);
  const [filter, setFilter] = useState("all"); const [query, setQuery] = useState(""); const [notice, setNotice] = useState("");
  const [firms, setFirms] = useState<Record<number, string>>({});
  const [firmFilter, setFirmFilter] = useState("");
  const firmOf = (v: Vehicle | undefined) => (v ? firms[v.id] ?? "" : "");
  // Kullanan kişi: Atamalar sayfasıyla aynı kaynaktan (şu an süren ya da sıradaki atama)
  const [assignmentInfo, setAssignmentInfo] = useState<{ vehicleId: number; current: Assignment | null; next: Assignment | null } | null>(null);
  // "Kaydedildi / silindi" bildirimleri 4 saniye sonra kendiliğinden kapansın
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  async function changeFirm(v: Vehicle, firm: string) {
    if (!canManage || operation.current) return;
    operation.current = true; setBusy(true);
    try { await updateRegistrationOwner(v.id, firm); setFirms(current => ({ ...current, [v.id]: firm })); setNotice("Ruhsat sahibi kaydedildi."); }
    catch (err) { setNotice(err instanceof Error ? err.message : "Firma kaydedilemedi."); }
    finally { operation.current = false; setBusy(false); }
  }
  // Yaklaşanlar'da seçili araç değişince her şeyi yeniden yüklemeye gerek yok;
  // yalnızca detay sayfasında seçili araç değişince yüklenir.
  const detailTarget = upcoming ? null : selected;
  useEffect(() => {
    let active = true;
    fetchVehicles()
      .then(async list => {
        if (upcoming) {
          // Filo takvimi: bütün araçların kayıtları tek istekte
          const { entries: all, firms: allFirms } = await loadUpcomingRecords();
          if (!active) return;
          setEntries(all);
          setFirms(allFirms);
        } else {
          // Detay: yalnız seçili araç
          const targets = list.filter(v => v.id === (vehicleId ?? detailTarget ?? list[0]?.id));
          const loaded = await Promise.all(targets.map(v => loadVehicleRecords(v.id)));
          if (!active) return;
          setEntries(loaded.flatMap(item => item.entries));
          setFirms(Object.fromEntries(loaded.map(item => [item.vehicleId, item.registrationOwner])));
        }
        if (!active) return;
        setVehicles(list);
        setError("");
        setSelected(current => {
          if (vehicleId !== undefined) return vehicleId;
          if (current !== null && list.some(item => item.id === current)) return current;
          return list[0]?.id ?? null;
        });
      })
      .catch(err => {
        if (active) setError(err instanceof Error ? err.message : "Araçlar yüklenemedi.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [vehicleId, detailTarget, upcoming]);
  const vehicle = vehicles.find(v => v.id === selected);
  const detailVehicleId = upcoming ? null : vehicle?.id ?? null;
  useEffect(() => {
    if (detailVehicleId === null) return;
    let active = true;
    const now = new Date();
    const until = new Date(now.getTime() + 60 * 86400000);
    fetchAssignments(now.toISOString(), until.toISOString())
      .then(list => {
        if (!active) return;
        const mine = list.filter(a => a.vehicle.id === detailVehicleId).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
        setAssignmentInfo({
          vehicleId: detailVehicleId,
          current: mine.find(a => statusOf(a, now) === "ACTIVE") ?? null,
          next: mine.find(a => statusOf(a, now) === "UPCOMING") ?? null,
        });
      })
      // Atamaları görme izni yoksa araç kaydındaki "şu anki atama" bilgisiyle devam edilir
      .catch(() => { if (active) setAssignmentInfo(null); });
    return () => { active = false; };
  }, [detailVehicleId]);
  const records = entries.filter(e => e.vehicleId === selected);
  // Takvim: tarihi olan, ödenmemiş ve yerine yenisi girilmemiş kayıtlar
  const due = entries.filter(e => e.values.due && !e.values.paid && !isRenewed(e, entries)).sort((a, b) => a.values.due.localeCompare(b.values.due));
  const matches = (v: Vehicle | undefined) => (!firmFilter || (firmFilter === "none" ? !firmOf(v) : firmOf(v) === firmFilter)) && (!query || `${v?.plate} ${v?.brandModel} ${firmOf(v)}`.toLocaleLowerCase("tr").replaceAll(" ", "").includes(query.toLocaleLowerCase("tr").replaceAll(" ", "")));
  const vehicleOf = (id: number) => vehicles.find(v => v.id === id);
  const visibleDue = due.filter(e => matches(vehicleOf(e.vehicleId)));
  const inRange = (e: Entry, max: number) => { const d = remaining(e.values.due); return d >= 0 && d <= max; };
  const counts: { id: string; label: string; count: number; tone?: "late" | "warn" }[] = [
    { id: "all", label: "Tüm takvim", count: visibleDue.length },
    { id: "late", label: "Gecikenler", count: visibleDue.filter(e => remaining(e.values.due) < 0).length, tone: "late" },
    { id: "15", label: "15 gün içinde", count: visibleDue.filter(e => inRange(e, 15)).length, tone: "warn" },
    { id: "30", label: "30 gün içinde", count: visibleDue.filter(e => inRange(e, 30)).length },
    { id: "60", label: "60 gün içinde", count: visibleDue.filter(e => inRange(e, 60)).length },
  ];
  const filtered = visibleDue.filter(e => filter === "all" || (filter === "late" && remaining(e.values.due) < 0) || (["15", "30", "60"].includes(filter) && inRange(e, Number(filter))));
  // Zil: detay sayfasında yalnızca seçili araç
  const bellEntries = records;
  function open(kind: Kind, entry: Entry | null = null) {
    if (!canManage || busy) return;
    setEditing(entry); setPanel(kind);
  }
  async function reload(id: number) {
    const result = await loadVehicleRecords(id);
    setEntries(current => [...current.filter(e => e.vehicleId !== id), ...result.entries]);
  }
  async function save(values: Record<string, string>) {
    if (!panel || selected === null || !canManage || operation.current) return;
    operation.current = true; setBusy(true);
    try {
      await persistRecord(selected, panel, values, editing);
      await reload(selected);
      setPanel(null); setEditing(null); setNotice("Kayıt veritabanına kaydedildi.");
    } finally { operation.current = false; setBusy(false); }
  }
  async function deleteEntry(entry: Entry) {
    if (!canManage || operation.current || !window.confirm("Bu kayıt silinsin mi?")) return;
    operation.current = true; setBusy(true);
    try { await removeRecord(entry); await reload(entry.vehicleId); setNotice("Kayıt silindi."); }
    catch (err) { setNotice(err instanceof Error ? err.message : "Kayıt silinemedi."); }
    finally { operation.current = false; setBusy(false); }
  }
  if (loading) return <p role="status" className="page-fit text-sm text-muted-foreground">Araç bilgileri yükleniyor…</p>;
  if (error) return <div role="alert" className="rounded-xl border border-warning-border bg-warning-muted p-5">{error}</div>;
  return <div className="person-card-scale page-fit flex w-full min-w-0 max-w-none flex-col gap-2">
    {notice && <p role="status" className="rounded-lg bg-secondary p-3 text-sm">{notice}</p>}
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <Link href="/araclar" aria-label="Araçlara dön" className="inline-flex size-9 items-center justify-center rounded-md border border-border bg-card"><ArrowLeft className="size-4" /></Link>
        <h1 className="text-lg font-semibold tracking-tight md:text-[18px]">{upcoming ? "Yaklaşanlar" : vehicle?.plate ?? "Araç bulunamadı"}</h1>
        <span className={cn("text-xs text-muted-foreground", !upcoming && "hidden sm:inline")}>{upcoming ? "Filo takvimi" : [vehicle?.brandModel, firmOf(vehicle)].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="flex items-center gap-2">{!upcoming && <VehicleAlertsBell entries={bellEntries} vehicles={vehicles} scope={vehicle?.plate ?? ""} />}{vehicleId !== undefined && <Link href="/arac-yaklasanlar" aria-label="Yaklaşanlar" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs"><CalendarClock className="size-3.5" /><span className="hidden sm:inline">Yaklaşanlar</span></Link>}{!upcoming && vehicle && canManage && <Button className="h-9 px-2.5 text-xs" onClick={() => open(tab === "Genel" ? "Poliçeler" : tab)}><Plus className="size-3.5" />Kayıt ekle</Button>}</div>
    </header>
    {upcoming ? <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{counts.map(c => <button key={c.id} type="button" aria-pressed={filter === c.id} onClick={() => setFilter(c.id)} className={cn("rounded-lg border bg-card px-3 py-1.5 text-left transition-colors lg:flex lg:items-center lg:justify-between lg:gap-2", filter === c.id ? "border-ring ring-1 ring-ring" : "border-border hover:bg-secondary/40")}><span className="block truncate text-xs text-muted-foreground">{c.label}</span><strong className={cn("block text-lg font-semibold tabular-nums", c.count > 0 && c.tone === "late" && "text-destructive", c.count > 0 && c.tone === "warn" && "text-warning")}>{c.count}</strong></button>)}</div>
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-[240px] max-w-md flex-1 items-center gap-2 rounded-lg border border-input bg-card px-3"><Search className="size-4 text-subtle" /><input aria-label="Plaka, araç veya firma ara" placeholder="Plaka, araç veya firma ara" value={query} onChange={e => setQuery(e.target.value)} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
        <label className="sr-only" htmlFor="upcoming-firm">Firmaya göre filtrele</label>
        <select id="upcoming-firm" value={firmFilter} onChange={e => setFirmFilter(e.target.value)} className={cn("h-9 max-w-full rounded-lg border px-3 text-sm sm:max-w-xs", firmFilter ? "border-ring bg-card font-medium" : "border-input bg-card text-muted-foreground")}>
          <option value="">Tüm firmalar</option>
          {GROUP_FIRMS.map(firm => <option key={firm} value={firm}>{firm}</option>)}
          <option value="none">Firması girilmemiş</option>
        </select>
      </div>
      <section className="overflow-hidden rounded-xl border border-border bg-card lg:flex lg:min-h-0 lg:flex-col">
        <div className="flex shrink-0 flex-wrap items-baseline justify-between gap-2 border-b border-border px-3 py-2">
          <h2 className="text-sm font-semibold">{counts.find(c => c.id === filter)?.label}</h2>
          <p className="text-xs text-subtle">Ödenmiş vergiler ve yerine yenisi girilmiş poliçe/muayeneler listelenmez</p>
        </div>
        {/* Bilgisayarda yalnız liste kayar, sütun başlıkları üstte kalır */}
        <div className="lg:min-h-0 lg:overflow-y-auto">
          <div className="hidden grid-cols-[120px_minmax(0,1fr)_minmax(0,1.6fr)_96px_130px_36px] gap-x-3 border-b border-border bg-secondary/20 px-3 py-1.5 text-[11px] font-medium text-subtle sm:grid lg:sticky lg:top-0 lg:z-10 lg:bg-secondary"><span>Plaka</span><span>Araç · firma</span><span>Kayıt</span><span>Tarih</span><span>Durum</span><span /></div>
          {filtered.map(e => {
            const v = vehicleOf(e.vehicleId); return <div key={e.id} className="grid items-center gap-x-3 gap-y-1 border-b border-secondary px-3 py-1.5 last:border-0 sm:grid-cols-[120px_minmax(0,1fr)_minmax(0,1.6fr)_96px_130px_36px]">
              {v ? <Link href={`/arac-kayitlari-onizleme?arac=${v.id}`} title={`${v.plate} aracının bütün kayıtları`} className="w-fit rounded-[4px] ring-offset-2 ring-offset-card transition-shadow hover:ring-2 hover:ring-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"><PlateBadge plate={v.plate} /></Link> : <span />}
              <VehicleCell vehicle={v} firm={firmOf(v)} />
              <div className="min-w-0"><p className="truncate text-[13px] font-medium" title={entryTitle(e)}>{entryTitle(e)}</p>{entryDetail(e) && <p className="truncate text-xs text-muted-foreground">{entryDetail(e)}</p>}</div>
              <span className="text-xs tabular-nums">{dateLabel(e.values.due)}</span>
              <span><Badge entry={e} /></span>
              <button type="button" aria-label={`${v?.plate ?? ""} ${e.kind} kaydını aç`} disabled={!canManage || busy} onClick={() => { setSelected(e.vehicleId); open(e.kind, e); }} className="inline-flex size-8 items-center justify-center justify-self-end rounded-md border border-border hover:bg-secondary disabled:opacity-40"><ArrowUpRight className="size-4" /></button>
            </div>;
          })}
        </div>
        {filtered.length === 0 && <p className="p-5 text-center text-sm text-muted-foreground">Bu filtreye uygun kayıt yok.</p>}</section>
    </> : vehicle ? <>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
      <details ref={vehiclePicker} className="relative z-20 w-full sm:max-w-md lg:w-72 lg:shrink-0" onKeyDown={event => { if (event.key === "Escape" && vehiclePicker.current) { vehiclePicker.current.open = false; vehiclePicker.current.querySelector("summary")?.focus(); } }}>
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-lg border border-input bg-card px-3 py-2 text-xs focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <span className="shrink-0 text-subtle">Araç seç</span><span className="min-w-0 flex-1 truncate font-semibold">{vehicle.plate} · {vehicle.brandModel}</span>{!vehicle.isActive && <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground sm:hidden">Pasif</span>}<span aria-hidden>▾</span>
        </summary>
        <div className="absolute inset-x-0 top-full mt-1 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
          <label className="m-2 flex items-center gap-2 rounded-md border border-input px-2"><Search aria-hidden className="size-3.5 text-subtle" /><input aria-label="Plaka veya model ile araç ara" placeholder="Plaka veya model ara…" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" value={vehicleQuery} onChange={event => setVehicleQuery(event.target.value)} /></label>
          <div className="max-h-64 overflow-y-auto p-1" aria-label="Araç seçenekleri">{vehicles.filter(item => `${item.plate} ${item.brandModel}`.toLocaleLowerCase("tr-TR").replace(/\s/g, "").includes(vehicleQuery.toLocaleLowerCase("tr-TR").replace(/\s/g, ""))).map(item => <button key={item.id} type="button" aria-pressed={selected === item.id} onClick={() => { setSelected(item.id); setTab("Genel"); setPanel(null); setEditing(null); setNotice(""); setVehicleQuery(""); if (vehiclePicker.current) { vehiclePicker.current.open = false; vehiclePicker.current.querySelector("summary")?.focus(); } }} className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-xs hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring", selected === item.id && "bg-secondary")}><span><span className="font-semibold">{item.plate}</span><span className="ml-2 text-muted-foreground">{item.brandModel}</span></span>{selected === item.id && <span className="shrink-0 text-subtle">Seçili</span>}</button>)}
            {!vehicles.some(item => `${item.plate} ${item.brandModel}`.toLocaleLowerCase("tr-TR").replace(/\s/g, "").includes(vehicleQuery.toLocaleLowerCase("tr-TR").replace(/\s/g, ""))) && <p className="px-3 py-4 text-xs text-subtle">Aramaya uygun araç yok.</p>}</div>
        </div>
      </details>
      <section className="grid grid-cols-2 gap-x-4 gap-y-2 lg:min-w-0 lg:flex-1 lg:grid-cols-[1fr_2fr_1fr_1fr] rounded-lg border border-border bg-card px-3 py-2"><div className="hidden items-start gap-3 sm:flex"><span className="rounded-md bg-secondary p-1.5"><Car className="size-5" /></span><div><p className="text-xs text-subtle">Araç</p><p className="mt-1 font-semibold">{vehicle.brandModel}</p><span className="text-xs text-emerald-700 dark:text-emerald-300">{vehicle.isActive ? "Aktif" : "Pasif"}</span></div></div><FirmSelect disabled={!canManage || busy} vehicle={vehicle} value={firmOf(vehicle)} onChange={firm => changeFirm(vehicle, firm)} /><AssignmentCell vehicle={vehicle} info={assignmentInfo?.vehicleId === vehicle.id ? assignmentInfo : null} /><Identity label="Kayıt özeti" value={`${records.length} kayıt · ${records.filter(e => e.values.due && !e.values.paid && !isRenewed(e, records) && remaining(e.values.due) < 0).length} geciken`} /></section>
      </div>
      <div className="flex flex-wrap items-center gap-2"><div role="group" aria-label="Kayıt türüne göre filtrele" className="flex min-w-0 max-w-full flex-1 gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1">{(["Genel", ...kinds] as const).map(k => <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); if (k !== "Genel") setClosedKinds(current => current.filter(item => item !== k)); }} className={cn("min-h-9 shrink-0 rounded-md px-2.5 text-xs transition-colors", tab === k ? "bg-secondary font-semibold" : "text-muted-foreground hover:bg-secondary/50")}>{k === "Genel" ? "Tüm kayıtlar" : k}<span className="ml-1.5 text-subtle">{k === "Genel" ? records.length : records.filter(e => e.kind === k).length}</span></button>)}</div>{tab === "Genel" && <button type="button" onClick={() => setClosedKinds(closedKinds.length > 0 ? [] : [...kinds])} className="h-9 shrink-0 rounded-md border border-border bg-card px-2.5 text-xs text-muted-foreground hover:text-foreground">{closedKinds.length > 0 ? "Tümünü aç" : "Tümünü kapat"}</button>}</div>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:relative lg:min-h-0 lg:auto-rows-max lg:overflow-y-auto xl:grid-cols-3">
        {[...kinds].filter(kind => tab === "Genel" || kind === tab)
          .map(kind => {
            const rows = records.filter(e => e.kind === kind);
            const isClosed = closedKinds.includes(kind);
            const lateInKind = rows.filter(e => e.values.due && !e.values.paid && !isRenewed(e, records) && remaining(e.values.due) < 0).length;
            const columns = fields[kind].filter(field => field.type !== "file");
            const displayValue = (entry: Entry, field: Field) => {
              const value = field.name === "tts" ? ttsOf(entry.values) : entry.values[field.name];
              return field.type === "checkbox" ? value ? "Evet" : "Hayır" : !value ? "—" : field.type === "date" ? dateLabel(value) : field.name === "amount" ? Number(value).toLocaleString("tr-TR", { style: "currency", currency: "TRY" }) : field.name === "km" ? `${Number(value).toLocaleString("tr-TR")} km` : value;
            };
            const actions = (entry: Entry) => <div className="flex items-center justify-end gap-1 whitespace-nowrap">
              {canManage ? <><button disabled={busy} type="button" className="min-h-9 rounded-md px-2 text-xs font-medium hover:bg-secondary" onClick={() => open(kind, entry)}>Düzenle</button>
                {entry.kind !== "Yakıt/UTTS" && !entry.id.endsWith(":profile") && <button disabled={busy} type="button" className="min-h-9 rounded-md px-2 text-xs text-destructive hover:bg-secondary" onClick={() => deleteEntry(entry)}>Sil</button>}</> : <span className="text-xs text-subtle">Salt okunur</span>}
            </div>;
            return <section key={kind} className={cn("min-w-0 overflow-hidden rounded-lg border border-border bg-card", "sm:col-span-2 xl:col-span-3")}>
              <header className={cn("flex min-h-10 items-center justify-between gap-2 bg-secondary/40 pr-3", !isClosed && (rows.length > 0 ? "border-b border-border" : "sm:border-b sm:border-border"))}>
                <h2 className="min-w-0 flex-1"><button type="button" aria-expanded={!isClosed} onClick={() => toggleKind(kind)} className="flex min-h-10 w-full items-center gap-2 px-3 text-left text-[13px] font-semibold hover:bg-secondary/60 focus-visible:outline-2 focus-visible:outline-ring"><ChevronDown aria-hidden className={cn("size-4 shrink-0 text-subtle transition-transform", isClosed && "-rotate-90")} />{kind}<span className="font-normal text-subtle">{rows.length} kayıt</span>{isClosed && lateInKind > 0 && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">{lateInKind} gecikmiş</span>}</button></h2>
                {canManage && <Button disabled={busy} variant="ghost" className="h-9 gap-1 px-2 text-xs" onClick={() => open(kind)} aria-label={`${kind} kaydı ekle`}><Plus className="size-3.5" />Ekle</Button>}
              </header>
              {isClosed ? null : rows.length === 0 ? <p className="hidden px-3 py-2 text-xs text-subtle sm:block">Henüz kayıt yok</p> : <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <caption className="sr-only">{vehicle.plate} {kind} kayıtları</caption>
                    <thead className="border-b border-border bg-secondary/20 text-subtle"><tr>
                      {columns.map(field => <th key={field.name} scope="col" className="px-3 py-2 font-medium whitespace-nowrap">{field.label}</th>)}
                      <th scope="col" className="px-3 py-2 font-medium">Durum</th><th scope="col" className="px-3 py-2 text-right font-medium">İşlemler</th>
                    </tr></thead>
                    <tbody className="divide-y divide-border">{rows.map(entry => <tr key={entry.id} className="align-middle hover:bg-secondary/20">
                      {columns.map(field => <td key={field.name} className={cn("px-3 py-1.5", field.type === "textarea" ? "min-w-48 max-w-sm whitespace-pre-wrap break-words" : "whitespace-nowrap", field.name === "amount" && "tabular-nums font-medium")}>{displayValue(entry, field)}</td>)}
                      <td className="px-3 py-1.5 whitespace-nowrap"><Badge entry={entry} all={records} /></td><td className="px-2 py-1">{actions(entry)}</td>
                    </tr>)}</tbody>
                  </table>
                </div>
                <div className="divide-y divide-border md:hidden">{rows.map(entry => <article key={entry.id} className="px-3 py-2">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-semibold">{entry.values.type || kind}</h3><Badge entry={entry} all={records} /></div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1">{columns.map(field => <div key={field.name} className={cn("min-w-0", field.type === "textarea" && "col-span-2")}><dt className="text-[11px] text-subtle">{field.label}</dt><dd className="break-words text-xs font-medium">{displayValue(entry, field)}</dd></div>)}</dl>
                  {actions(entry)}
                </article>)}</div>
              </>}
            </section>;
          })}
      </div>
    </> : <p className="text-sm text-muted-foreground">{vehicles.length === 0 ? "Henüz kayıtlı araç yok." : "Araç bulunamadı."} <Link href="/araclar" className="underline">Araç listesine dön</Link></p>}
    {panel && <RecordPanel kind={panel} plate={vehicle?.plate ?? ""} entry={editing} onClose={() => setPanel(null)} onSave={save} busy={busy} />}
  </div>;
}
/** "Kullanan kişi" kutusu: tıklayınca Atamalar sayfası ilgili günle açılır */
function AssignmentCell({ vehicle, info }: { vehicle: Vehicle; info: { current: Assignment | null; next: Assignment | null } | null }) {
  const current = info?.current ?? null;
  const next = info?.next ?? null;
  const fallbackUser = !info && vehicle.currentAssignment ? vehicle.currentAssignment.user : null;
  const day = next && !current ? splitIso(next.startedAt).date : todayInIstanbul();
  return <Link href={`/atamalar?tarih=${day}`} className="group min-w-0 rounded-md -m-1 p-1 hover:bg-secondary/60 focus-visible:outline-2 focus-visible:outline-ring">
    <p className="text-xs text-subtle">Kullanan kişi</p>
    {current ? <>
      <p className="mt-1 truncate text-xs font-medium">{fullName(current.user)}</p>
      <p className="truncate text-[11px] text-subtle">{current.endedAt ? `${formatShort(current.endedAt)} tarihine kadar` : current.kind === "TEMPORARY" ? "Geçici atama" : "Süresiz"}</p>
    </> : fallbackUser ? <p className="mt-1 truncate text-xs font-medium">{fullName(fallbackUser)}</p>
      : next ? <>
        <p className="mt-1 truncate text-xs font-medium"><span className="font-normal text-subtle">Sıradaki: </span>{fullName(next.user)}</p>
        <p className="truncate text-[11px] text-subtle">{formatShort(next.startedAt)} başlıyor</p>
      </> : <p className="mt-1 text-xs font-medium text-muted-foreground">Atama yok</p>}
    <p className="mt-0.5 text-[11px] font-medium text-muted-foreground underline-offset-2 group-hover:text-foreground group-hover:underline">Atamalarda gör →</p>
  </Link>;
}
function Identity({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><p className="text-xs text-subtle">{label}</p><p className="mt-1 break-words text-xs font-medium">{value}</p></div>; }
function FirmSelect({ vehicle, value, onChange, disabled }: { disabled: boolean; vehicle: Vehicle; value: string; onChange: (firm: string) => void }) {
  const id = `firm-${vehicle.id}`;
  return <div className="col-span-2 min-w-0 sm:col-span-1">
    <label htmlFor={id} className="text-xs text-subtle">Firma</label>
    <select disabled={disabled} id={id} value={value} onChange={e => onChange(e.target.value)} className={cn("mt-1 h-8 w-full max-w-md rounded-md border px-2 text-xs font-medium", value ? "border-input bg-background" : "border-warning-border bg-warning-muted text-warning")}>
      <option value="">{value ? "Firmayı kaldır" : "Firma seç…"}</option>
      {GROUP_FIRMS.map(firm => <option key={firm} value={firm}>{firm}</option>)}
    </select>
  </div>;
}
function RecordPanel({ kind, plate, entry, onClose, onSave, busy }: { kind: Kind; plate: string; entry: Entry | null; onClose: () => void; busy: boolean; onSave: (values: Record<string, string>) => Promise<void> }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); const old = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { dialog?.close(); document.body.style.overflow = old; }; }, []);
  const [saveError, setSaveError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget); const values: Record<string, string> = {};
    for (const f of fields[kind]) { if (f.type !== "file") values[f.name] = String(data.get(f.name) ?? ""); }
    if (kind === "Yakıt/UTTS") { values.ring = values.tts.includes("Halka") ? "on" : ""; values.card = values.tts.includes("Kart") ? "on" : ""; }
    if (values.km) values.km = values.km.replace(/\D/g, "");
    if (values.start && values.due && values.due < values.start) { event.currentTarget.querySelector<HTMLInputElement>('[name="due"]')?.setCustomValidity("Bitiş tarihi başlangıçtan önce olamaz."); event.currentTarget.reportValidity(); return; }
    const file = data.get("file"); if (file instanceof File && file.size > 10 * 1024 * 1024) { event.currentTarget.querySelector<HTMLInputElement>('[name="file"]')?.setCustomValidity("En fazla 10 MB seçebilirsiniz."); event.currentTarget.reportValidity(); return; }
    if (busy) return;
    setSaveError("");
    try { await onSave(values); } catch (err) { setSaveError(err instanceof Error ? err.message : "Kayıt kaydedilemedi."); }
  }
  return <dialog ref={ref} onCancel={e => { if (busy) e.preventDefault(); else onClose(); }} onClick={e => { if (!busy && e.target === ref.current) onClose(); }} className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 text-foreground backdrop:bg-foreground/30"><div className="ml-auto flex h-dvh w-full flex-col border-l border-border bg-card shadow-xl sm:max-w-lg"><header className="flex items-start justify-between border-b border-border p-5"><div><h2 className="text-lg font-semibold">{kind} {entry ? "kaydını düzenle" : "kaydı ekle"}</h2><p className="mt-1 text-sm text-muted-foreground">{plate}</p></div><Button variant="ghost" className="size-10" disabled={busy} onClick={onClose} aria-label="Formu kapat"><X className="size-5" /></Button></header><form onSubmit={submit} className="flex min-h-0 flex-1 flex-col"><div className="flex-1 space-y-4 overflow-y-auto p-5"><p className="text-xs text-subtle">* İşaretli alanlar zorunludur.</p>{saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}{fields[kind].filter(f => f.type !== "file").map(f => <label key={f.name} className={cn("block text-sm", f.type === "checkbox" && "flex min-h-10 items-center gap-3 rounded-lg border border-border p-3")}>{f.type === "checkbox" ? <><input name={f.name} type="checkbox" defaultChecked={entry ? !!entry.values[f.name] : kind === "Yakıt/UTTS" && (f.name === "utts" || f.name === "invoice")} className="size-4 accent-primary" />{f.label}</> : <><span className="mb-1.5 block font-medium">{f.label}{f.required ? " *" : ""}</span>{f.options ?
    <select className={inputClass} name={f.name} defaultValue={f.name === "tts" ? ttsOf(entry?.values ?? {}) : entry?.values[f.name] || f.options[0]}>{(entry?.values[f.name] && !f.options.includes(entry.values[f.name]) ? [entry.values[f.name], ...f.options] : f.options).map(o => <option key={o}>{o}</option>)}</select> : f.type === "textarea" ? <textarea className={cn(inputClass, "h-24 resize-y py-2")} name={f.name} required={kind === "Lastikler" && f.name === "date" ? false : f.required} defaultValue={entry?.values[f.name]} /> : <input className={cn(inputClass, f.type === "file" && "h-auto py-3 text-xs")} name={f.name} type={f.name === "km" ? "text" : f.type ?? "text"} inputMode={f.name === "km" ? "numeric" : undefined} placeholder={f.name === "km" ? "Örn. 283.700" : undefined} required={kind === "Lastikler" && f.name === "date" ? false : f.required} defaultValue={f.type === "file" ? undefined : entry?.values[f.name] ?? (f.name === "taxType" ? "MTV" : undefined)} min={f.type === "number" ? 0 : undefined} step={f.name === "amount" ? "0.01" : f.type === "number" ? "1" : undefined} accept={f.type === "file" ? ".pdf,.png,.jpg,.jpeg" : undefined} onChange={e => e.currentTarget.setCustomValidity("")} />}</>}{f.type === "file" && <span className="mt-1 block text-xs text-subtle">PDF, JPG, PNG · En fazla 10 MB. Bu taslakta yalnızca dosya adı tutulur.</span>}</label>)}</div><footer className="flex shrink-0 justify-end gap-2 border-t border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"><Button type="button" variant="outline" className="h-10" disabled={busy} onClick={onClose}>Vazgeç</Button><Button disabled={busy} type="submit" className="h-10">{busy ? "Kaydediliyor…" : "Kaydet"}</Button></footer></form></div></dialog>;
}