"use client";

import { useRef, useState } from "react";
import { ArrowLeft, CircleCheck, FileSpreadsheet, RotateCcw, TriangleAlert, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  applyReceivableImport,
  formatDate,
  formatDateTime,
  formatDay,
  formatMobile,
  formatMoney,
  previewReceivableImport,
  type FreshnessRow,
  type ReceivablePreview,
  type ReceivablePreviewRow,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "../../confirm-dialog";
import { ErrorNote } from "../offers/offer-ui";
import { MovementUpload } from "./movement-upload";
import { formatPhone } from "@/lib/phone";

/**
 * DİA bakiye Excel'i yükleme: dosya seçilir, önizleme gösterilir (veritabanına
 * yazılmaz), "Yükle" ile kaydedilir. Yükleme firma kayıtlarını değiştirmez;
 * sadece o günün bakiye fotoğrafını ekler.
 */

type Tab = "top" | "unmatched" | "noMobile" | "skipped" | "missing" | "added" | "paid";

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

export function ReceivableUploadView({
  onBack,
  onDone,
  groupCompanies,
  initialUnit,
  collectors = [],
}: {
  /** Var olan Tahsilat Takibi değerleri: "Bu dosya hangi tahsilatın listesi?" */
  collectors?: string[];
  onBack: () => void;
  onDone: () => void;
  /** Kokpit'teki grup şirketleri: "Bu dosya hangi grup şirketine ait?" */
  groupCompanies: string[];
  /** Şirket sayfasından açıldıysa o grup şirketi seçili gelir */
  initialUnit?: string | null;
}) {
  /** Dosyanın grup şirketi; boşsa dosyada sütun var ya da bütün grup şirketleri */
  const [unit, setUnit] = useState(initialUnit ?? "");
  /** Tahsilat: "__auto__" dosyadan bul · "" bütün liste · değer yalnız o tahsilat */
  const [collector, setCollector] = useState("__auto__");
  const collectorArg = (v: string) => (v === "__auto__" ? undefined : v);
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<(ReceivablePreview & { fileName: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [tab, setTab] = useState<Tab>("top");
  /** Bakiye listesi ya da tahsilat hareketleri (ödeme takvimi için) */
  const [kind, setKind] = useState<"balance" | "payments">("balance");

  function reset() {
    setFile(null);
    setPreview(null);
    setError(null);
    setTab("top");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function check(selected: File, forUnit: string = unit, forCollector: string = collector) {
    setFile(selected);
    setPreview(null);
    setError(null);
    setBusy("preview");
    try {
      setPreview(await previewReceivableImport(selected, forUnit || null, collectorArg(forCollector)));
      setTab("top");
    } catch (err) {
      setError(errorText(err, "Dosya kontrol edilemedi."));
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    if (!file) return;
    setBusy("apply");
    setError(null);
    try {
      await applyReceivableImport(file, unit || null, collectorArg(collector));
      onDone();
    } catch (err) {
      setError(errorText(err, "Yükleme yapılamadı."));
      setBusy(null);
      setConfirming(false);
    }
  }

  const c = preview?.counts;

  return (
    <div className="person-card-scale flex flex-col gap-6 lg:gap-3">
      <header className="flex flex-col gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6 lg:py-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Cari Borçlar
        </button>
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight md:text-[18px]">
            {kind === "balance" ? "Bakiye Excel'i yükle" : "Tahsilat Excel'i yükle"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {kind === "balance"
              ? "DİA'dan aldığınız cari bakiye listesini yükleyin. Önce ne yükleneceği gösterilir, onaylayınca kaydedilir. Firma kayıtları değişmez; ekranda bu yüklemenin bakiyeleri görünür."
              : "DİA'dan aldığınız tahsilat / cari hareket listesini yükleyin. Firma panelindeki ödeme takvimi (hangi ay ödedi) bu dosyadan kesin olarak dolar."}
          </p>
        </div>
        <div className="inline-flex w-fit rounded-lg border border-border bg-muted/40 p-0.5 text-sm" role="tablist">
          {(
            [
              ["balance", "Bakiye listesi"],
              ["payments", "Tahsilat hareketleri"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              disabled={!!busy}
              onClick={() => {
                setKind(k);
                reset();
              }}
              className={cn(
                "rounded-md px-3 py-1.5 font-medium transition-colors",
                kind === k ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {kind === "payments" ? (
        <MovementUpload groupCompanies={groupCompanies} onDone={onDone} />
      ) : (
        <>
      {error && <ErrorNote>{error}</ErrorNote>}

      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <FileSpreadsheet className="size-5" aria-hidden />
            </span>
            <div className="flex flex-col">
              <span className="text-sm font-semibold">{file ? file.name : "Excel dosyası seçin (.xlsx)"}</span>
              <span className="text-xs text-muted-foreground">
                {busy === "preview"
                  ? "Kontrol ediliyor…"
                  : preview
                    ? `${preview.sheetName} sayfası · başlık ${preview.headerRow}. satırda · ${preview.counts.rows} satır`
                    : "En fazla 20 MB"}
              </span>
            </div>
          </div>
          <div className="flex gap-2">
            {file && (
              <Button variant="outline" className="h-10 px-4" onClick={reset} disabled={!!busy}>
                <RotateCcw aria-hidden />
                Vazgeç
              </Button>
            )}
            <Button
              variant={file ? "outline" : "default"}
              className="h-10 px-4 font-semibold"
              onClick={() => inputRef.current?.click()}
              disabled={!!busy}
            >
              <Upload aria-hidden />
              {file ? "Başka dosya" : "Dosya seç"}
            </Button>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(event) => {
              const selected = event.target.files?.[0];
              if (selected) void check(selected);
            }}
          />
        </div>
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Bu dosya hangi grup şirketine ait?</span>
          <select
            value={unit}
            disabled={!!busy}
            onChange={(e) => {
              setUnit(e.target.value);
              if (file) void check(file, e.target.value);
            }}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
          >
            <option value="">Dosyada grup şirketi sütunu var / bütün liste</option>
            {[...new Set([...groupCompanies, ...(initialUnit ? [initialUnit] : [])])].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          {unit && (
            <span className="text-xs text-muted-foreground">
              Yalnız {unit} bakiyeleri güncellenir; diğer grup şirketlerinin son bakiyeleri korunur.
            </span>
          )}
        </label>
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Bu dosya hangi tahsilatın listesi?</span>
          <select
            value={collector}
            disabled={!!busy}
            onChange={(e) => {
              setCollector(e.target.value);
              if (file) void check(file, unit, e.target.value);
            }}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
          >
            <option value="__auto__">Dosyadan bul (Tahsilat Takibi sütunu)</option>
            <option value="">Bütün liste (tüm tahsilatlar)</option>
            {collectors.map((c) => (
              <option key={c} value={c}>
                Yalnız {c}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">
            Tek bir tahsilatın listesiyse yalnız o tahsilatın firmaları güncellenir, diğerlerine dokunulmaz.
          </span>
        </label>
        {!preview && (
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            <p>
              <b className="text-foreground">Zorunlu sütunlar:</b> Ünvan ve Bakiye (ya da Borç / Alacak).
            </p>
            <p>
              <b className="text-foreground">Olursa iyi olur:</b> Grup Şirketleri (AKER, OSGB…), Cari Kodu, Vergi No,
              Cep Telefonu, Vade Tarihi ya da Gecikme Günü, B/A. Sütun sırası önemli değil; başlıktan önce
              rapor başlığı satırları olabilir. &quot;Toplam&quot; satırları atlanır.
            </p>
          </div>
        )}
      </section>

      {preview && c && (
        <>
          {(preview.warnings.length > 0 || preview.missingColumns.length > 0) && (
            <section className="flex flex-col gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950 sm:p-6">
              <h2 className="flex items-center gap-2 font-semibold">
                <TriangleAlert className="size-4" aria-hidden />
                Kontrol edin
              </h2>
              <ul className="ml-6 list-disc space-y-1">
                {preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
                {preview.missingColumns.length > 0 && (
                  <li>Dosyada olmayan sütunlar: {preview.missingColumns.join(", ")}.</li>
                )}
              </ul>
            </section>
          )}

          {preview.group?.collector && (
            <section className="flex flex-col gap-1 rounded-2xl border border-sky-200 bg-sky-50 p-5 text-sm sm:p-6">
              <p>
                Bu dosya <b>yalnız {preview.group.collector.value}</b> listesi olarak yüklenecek
                {preview.group.collector.auto ? " (dosyadaki Tahsilat Takibi sütunundan bulundu)" : ""}.
              </p>
              <p className="text-xs text-muted-foreground">
                Yalnız bu tahsilatın firmaları güncellenir
                {preview.group.collector.outside
                  ? `; diğer ${preview.group.collector.outside.toLocaleString("tr-TR")} firmaya dokunulmaz, son bakiyeleriyle kalır.`
                  : "."}{" "}
                Bütün liste olarak yüklemek isterseniz yukarıdan &quot;Bütün liste&quot;yi seçin.
              </p>
            </section>
          )}

          {preview.freshness && <FreshnessSummary f={preview.freshness} onShow={setTab} />}

          {preview.group && (preview.group.unit || preview.group.ignored || preview.group.carried.length > 0) && (
            <section className="flex flex-col gap-1 rounded-2xl border border-sky-200 bg-sky-50 p-5 text-sm sm:p-6">
              {preview.group.ignored || !preview.group.unit ? (
                <>
                  {preview.group.ignored && (
                    <p>
                      Dosyada grup şirketi sütunu var; seçtiğiniz grup şirketi yok sayıldı, her satır kendi sütunundaki
                      grup şirketine yazılır.
                    </p>
                  )}
                  {preview.group.carried.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Bu dosyada olmayan grup şirketleri son hâliyle kalır:{" "}
                      {preview.group.carried
                        .map((g) => `${g.name} (${g.seenAt ? `${formatDay(g.seenAt)} tarihli, ` : ""}${formatMoney(g.total)})`)
                        .join(" · ")}
                      .
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p>
                    Bu dosyadaki <b>{c.rows}</b> satır <b>{preview.group.unit}</b> bakiyesi olarak yüklenecek.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {preview.group.carried.length
                      ? `Korunacak (son yüklemeden aynen): ${preview.group.carried
                          .map((g) => `${g.name} ${g.rows} satır, ${formatMoney(g.total)}${g.seenAt ? ` (${formatDay(g.seenAt)} tarihli)` : ""}`)
                          .join(" · ")}.`
                      : "Başka grup şirketinin yüklenmiş bakiyesi yok."}{" "}
                    Grup şirketi belirtilmeden yüklenmiş eski bakiyeler bu yüklemeyle kalkar.
                  </p>
                </>
              )}
            </section>
          )}

          {preview.inferences.items.length > 0 && (
            <section className="flex flex-col gap-2 rounded-2xl border border-sky-200 bg-sky-50 p-5 text-sm sm:p-6">
              <h2 className="font-semibold">Hatırlatmalar</h2>
              <p className="text-xs text-muted-foreground">
                Açık hatırlatmalar bu dosyadaki bakiyelerle karşılaştırıldı. Yüklenince şunlar işlenecek:{" "}
                {preview.inferences.paid} ödeme geldi.
              </p>
              <ul className="flex flex-col gap-1">
                {preview.inferences.items.map((item, i) => (
                  <li key={i} className="flex flex-wrap gap-x-2">
                    <span className="font-medium">{item.title}</span>
                    <span className={item.type === "broken" ? "text-red-700" : "text-emerald-800"}>{item.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Toplam borç" value={formatMoney(preview.totalDebt)} hint={`${c.debtors} borçlu satır`} />
            <Stat
              label="Kokpit firmasıyla eşleşen"
              value={`${c.matched} / ${c.debtors}`}
              hint={c.unmatched ? `${c.unmatched} firma Kokpit'te yok` : "Hepsi eşleşti"}
            />
            <Stat
              label="Cep numarası olan"
              value={`${c.withMobile} / ${c.debtors}`}
              hint="WhatsApp gönderilebilir"
              tone={c.debtors && c.withMobile < c.debtors / 2 ? "warn" : undefined}
            />
            <Stat label="Yalnız sabit hat" value={String(c.landlineOnly)} hint="WhatsApp gitmez" />
            <Stat label="Telefonu yok" value={String(c.noPhone)} />
            <Stat
              label="Atlanan satır"
              value={String(c.skippedNoAmount + c.skippedNoTitle + (c.skippedNoCode ?? 0))}
              hint={`${c.creditors} alacaklı, ${c.zero} sıfır bakiye ayrıca`}
              tone={c.skippedNoAmount || c.skippedNoCode ? "warn" : undefined}
            />
          </section>

          {!!c.skippedNoCode && (
            <section className="rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              <p className="font-semibold">Cari Kart Kodu boş {c.skippedNoCode} firma yüklenmeyecek</p>
              <p className="mt-1 text-xs">
                {(preview.noCodeRows ?? [])
                  .slice(0, 20)
                  .map((r) => `${r.row}. satır ${r.title}${r.balance ? ` (${formatMoney(r.balance)})` : ""}`)
                  .join(" · ")}
                {c.skippedNoCode > 20 ? " …" : ""}
              </p>
              <p className="mt-1 text-xs">
                Firmalar cari koduyla tanınır. DİA&apos;da bu carilerin kodunu tamamlayıp listeyi yeniden yükleyin; o zamana
                kadar bu firmalar &quot;Yeni listede yok&quot; grubunda son bilinen bakiyeleriyle kalır, mesaj gitmez.
              </p>
            </section>
          )}

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
              <h2 className="text-base font-semibold">Okunan sütunlar</h2>
              <div className="flex flex-wrap gap-2">
                {preview.columns.map((col) => (
                  <span
                    key={col.label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs"
                  >
                    <span className="font-semibold">{col.label}</span>
                    <span className="text-muted-foreground">← {col.headers.join(", ")}</span>
                  </span>
                ))}
              </div>
              {preview.previous && (
                <p className="text-xs text-muted-foreground">
                  Önceki yükleme ({formatDateTime(preview.previous.createdAt)}): {preview.previous.debtorCount} borçlu,{" "}
                  {formatMoney(preview.previous.totalDebt)}.
                </p>
              )}
            </div>
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
              <h2 className="text-base font-semibold">Grup şirketlerine göre borç</h2>
              <table className="w-full text-sm">
                <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:py-1.5">
                  {preview.units.map((u) => (
                    <tr key={u.name}>
                      <td className="font-medium">{u.name}</td>
                      <td className="text-right text-muted-foreground tabular-nums">{u.count} firma</td>
                      <td className="text-right font-medium tabular-nums">{formatMoney(u.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap gap-2">
              <TabButton active={tab === "top"} onClick={() => setTab("top")}>
                En yüksek 20 borç
              </TabButton>
              <TabButton active={tab === "unmatched"} onClick={() => setTab("unmatched")}>
                Kokpit&apos;te olmayan ({c.unmatched})
              </TabButton>
              <TabButton active={tab === "noMobile"} onClick={() => setTab("noMobile")}>
                Cep numarası olmayan ({c.debtors - c.withMobile})
              </TabButton>
              <TabButton active={tab === "skipped"} onClick={() => setTab("skipped")}>
                Tutarı okunamayan ({c.skippedNoAmount})
              </TabButton>
              {preview.freshness && (
                <>
                  <TabButton active={tab === "missing"} onClick={() => setTab("missing")}>
                    Bu dosyada yok ({preview.freshness.missing.count})
                  </TabButton>
                  <TabButton active={tab === "added"} onClick={() => setTab("added")}>
                    Yeni firmalar ({preview.freshness.added.count})
                  </TabButton>
                  <TabButton active={tab === "paid"} onClick={() => setTab("paid")}>
                    Ödeme gelenler ({preview.freshness.paid.count})
                  </TabButton>
                </>
              )}
            </div>
            {preview.freshness && (tab === "missing" || tab === "added" || tab === "paid") ? (
              <FreshTable
                kind={tab}
                rows={preview.freshness[tab].rows}
                total={preview.freshness[tab].count}
              />
            ) : tab === "skipped" ? (
              <p className="text-sm text-muted-foreground">
                {preview.skippedRows.length
                  ? `Excel satırları: ${preview.skippedRows.join(", ")}. Bu satırların bakiye hücresi sayı değil; Excel'de kontrol edin.`
                  : "Tutarı okunamayan satır yok."}
              </p>
            ) : (
              <PreviewTable
                rows={tab === "top" ? preview.top : tab === "unmatched" ? preview.unmatched : preview.noMobile}
                limit={tab === "top" ? null : preview.listLimit}
                total={tab === "unmatched" ? c.unmatched : tab === "noMobile" ? c.debtors - c.withMobile : null}
              />
            )}
          </section>

          <section className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 shadow-sm sm:px-6">
            <p className="text-sm text-muted-foreground">
              {c.rows} satır kaydedilecek: {c.debtors} borçlu, toplam {formatMoney(preview.totalDebt)}.
            </p>
            <Button className="h-10 px-5 font-semibold" disabled={!!busy} onClick={() => setConfirming(true)}>
              <CircleCheck aria-hidden />
              Yükle
            </Button>
          </section>
        </>
      )}

      <ConfirmDialog
        open={confirming}
        tone="default"
        title="Bakiye listesi yüklensin mi?"
        confirmLabel="Yükle"
        busyLabel="Yükleniyor…"
        isBusy={busy === "apply"}
        onConfirm={() => void apply()}
        onCancel={() => setConfirming(false)}
      >
        {c && preview && (
          <>
            {c.debtors} borçlu firma, toplam {formatMoney(preview.totalDebt)}. Yüklendikten sonra Cari Borçlar
            ekranında bu dosyanın bakiyeleri görünür; önceki yüklemeler geçmişte kalır.
            {preview.freshness && preview.freshness.missing.count > 0 && (
              <span className={cn("mt-2 block", preview.freshness.suspicious && "font-semibold text-red-700")}>
                {preview.freshness.suspicious && "Dosya eksik olabilir! "}
                {preview.freshness.missing.count} firma bu dosyada yok; silinmez, sıfırlanmaz; &quot;Yeni listede yok&quot; listesine
                düşecek.
              </span>
            )}
          </>
        )}
      </ConfirmDialog>
        </>
      )}
    </div>
  );
}

/** Son yüklemeyle karşılaştırma: ödeme gelen, artan, yeni ve dosyada olmayan firmalar */
function FreshnessSummary({ f, onShow }: { f: NonNullable<ReceivablePreview["freshness"]>; onShow: (tab: Tab) => void }) {
  const box = "flex flex-col gap-0.5 rounded-xl border px-4 py-3 text-left transition-colors hover:brightness-95";
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold">Son yüklemeyle karşılaştırma</h2>
        <p className="text-xs text-muted-foreground">
          Yeni dosyadaki bakiye günceldir. Önceki yüklemede bu kapsamda {f.previousDebtors} borçlu firma vardı.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button type="button" onClick={() => onShow("paid")} className={cn(box, "border-emerald-200 bg-emerald-50")}>
          <span className="text-lg font-semibold tabular-nums text-emerald-800">{f.paid.count} firma</span>
          <span className="text-xs font-medium">Ödeme geldi</span>
          <span className="text-xs text-muted-foreground">bakiye toplam {formatMoney(f.paid.total)} düştü</span>
        </button>
        <div className={cn(box, "border-border bg-muted/30 hover:brightness-100")}>
          <span className="text-lg font-semibold tabular-nums">{f.increased.count} firma</span>
          <span className="text-xs font-medium">Borcu arttı</span>
          <span className="text-xs text-muted-foreground">yeni fatura: +{formatMoney(f.increased.total)}</span>
        </div>
        <button type="button" onClick={() => onShow("added")} className={cn(box, "border-sky-200 bg-sky-50")}>
          <span className="text-lg font-semibold tabular-nums text-sky-800">{f.added.count} firma</span>
          <span className="text-xs font-medium">Yeni geldi</span>
          <span className="text-xs text-muted-foreground">önceki listede yoktu · {formatMoney(f.added.total)}</span>
        </button>
        <button
          type="button"
          onClick={() => onShow("missing")}
          className={cn(
            box,
            f.missing.count === 0
              ? "border-border bg-muted/30"
              : f.suspicious
                ? "border-red-300 bg-red-50"
                : "border-amber-300 bg-amber-50",
          )}
        >
          <span className={cn("text-lg font-semibold tabular-nums", f.missing.count && (f.suspicious ? "text-red-700" : "text-amber-900"))}>
            {f.missing.count} firma
          </span>
          <span className="text-xs font-medium">Bu dosyada yok</span>
          <span className="text-xs text-muted-foreground">
            {f.missing.count
              ? `eski bakiye ${formatMoney(f.missing.total)} · silinmez, ayrı listelenir, mesaj gitmez`
              : "eksik firma yok"}
          </span>
        </button>
      </div>
      {f.suspicious && (
        <p className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Önceki borçluların {f.missing.newlyMissing} tanesi bu dosyada yok. DİA&apos;dan alınan liste eksik olabilir
          (filtre, tarih ya da grup şirketi). Emin değilseniz yüklemeyin, listeyi yeniden alın.
        </p>
      )}
    </section>
  );
}

function FreshTable({ kind, rows, total }: { kind: "missing" | "added" | "paid"; rows: FreshnessRow[]; total: number }) {
  if (rows.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">Kayıt yok.</p>;
  return (
    <div className="overflow-x-auto">
      {kind === "missing" && (
        <p className="pb-2 text-xs text-muted-foreground">
          Bu firmalar silinmez ve sıfırlanmaz: &quot;Yeni listede yok&quot; listesinde ayrı durur, mesaj gitmez. DİA&apos;da bakıp
          &quot;Borç devam ediyor&quot; (mesaj gidebilir) ya da &quot;Ödedi&quot; (bakiye 0 olur) dersiniz; o zamana kadar
          mesaj gitmez. Firma hiçbir durumda silinmez.
        </p>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-2 py-2 font-medium">Ünvan</th>
            <th className="px-2 py-2 font-medium">Grup şirketi</th>
            {kind === "paid" && <th className="px-2 py-2 text-right font-medium">Önceki</th>}
            <th className="px-2 py-2 text-right font-medium">{kind === "missing" ? "Eski bakiye" : "Bakiye"}</th>
            {kind === "paid" && <th className="px-2 py-2 text-right font-medium">Ödeme</th>}
            {kind === "missing" && <th className="px-2 py-2 font-medium">Son görüldüğü dosya</th>}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-2 [&_td]:py-2">
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="font-medium">{r.title}</td>
              <td>{r.unit ?? "–"}</td>
              {kind === "paid" && <td className="text-right tabular-nums text-muted-foreground">{formatMoney(r.prevBalance ?? 0)}</td>}
              <td className="text-right font-medium tabular-nums">{formatMoney(r.balance)}</td>
              {kind === "paid" && (
                <td className="text-right font-medium tabular-nums text-emerald-700">
                  −{formatMoney((r.prevBalance ?? 0) - r.balance)}
                </td>
              )}
              {kind === "missing" && <td className="whitespace-nowrap">{r.seenAt ? formatDay(r.seenAt) : "–"}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {total > rows.length && <p className="pt-2 text-xs text-muted-foreground">İlk {rows.length} kayıt gösteriliyor (toplam {total}).</p>}
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-0.5 rounded-2xl border border-border bg-card px-4 py-3",
        tone === "warn" && "border-amber-300 bg-amber-50",
      )}
    >
      <span className="text-lg font-semibold tabular-nums">{value}</span>
      <span className="text-xs font-medium">{label}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/50",
      )}
    >
      {children}
    </button>
  );
}

function PreviewTable({
  rows,
  limit,
  total,
}: {
  rows: ReceivablePreviewRow[];
  limit: number | null;
  total: number | null;
}) {
  if (rows.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">Kayıt yok.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-2 py-2 font-medium">Satır</th>
            <th className="px-2 py-2 font-medium">Ünvan</th>
            <th className="px-2 py-2 font-medium">Grup şirketi</th>
            <th className="px-2 py-2 text-right font-medium">Bakiye</th>
            <th className="px-2 py-2 font-medium">Vade</th>
            <th className="px-2 py-2 font-medium">Telefon</th>
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-2 [&_td]:py-2 [&_td]:align-top">
          {rows.map((r) => (
            <tr key={r.row}>
              <td className="text-muted-foreground tabular-nums">{r.row}</td>
              <td>
                <div className="font-medium">{r.title}</div>
                {r.customerName ? (
                  r.customerName !== r.title && (
                    <div className="text-xs text-muted-foreground">Kokpit: {r.customerName}</div>
                  )
                ) : (
                  <div className="text-xs text-amber-700">Kokpit&apos;te kayıtlı değil</div>
                )}
              </td>
              <td>{r.unit ?? "–"}</td>
              <td className="text-right font-medium tabular-nums">{formatMoney(r.balance)}</td>
              <td className="whitespace-nowrap">
                {r.dueDate ? formatDate(r.dueDate) : "–"}
                {r.overdueDays !== null && r.overdueDays > 0 && (
                  <div className="text-xs text-muted-foreground">{r.overdueDays} gün geçti</div>
                )}
              </td>
              <td className="whitespace-nowrap">
                {r.mobile ? (
                  formatMobile(r.mobile)
                ) : r.phoneRaw ? (
                  <span className="text-amber-700" title={r.phoneRaw}>
                    Sabit hat: {formatPhone(r.phoneRaw)}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Yok</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {limit !== null && total !== null && total > rows.length && (
        <p className="pt-2 text-xs text-muted-foreground">
          İlk {rows.length} kayıt gösteriliyor (toplam {total}).
        </p>
      )}
    </div>
  );
}
