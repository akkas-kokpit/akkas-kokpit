"use client";

import { History, Loader2, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  fetchRuleHistory,
  formatDateTime,
  formatMoney,
  formatMoneyShort,
  previewReceivableRules,
  updateReceivableRules,
  type RuleChange,
  type RulePreviewCounts,
  type RuleSettings,
} from "@/lib/receivables";
import { cn } from "@/lib/utils";
import { useConfirm } from "../../use-confirm";

/**
 * WhatsApp mesaj kuralları paneli (Cari Borçlar → Kural): kural sırası düz cümleyle (girilen
 * sayılarla), ayarlar bölüm bölüm, kaydetmeden önce "bu ayarla bugün kaç firmaya gider"
 * önizlemesi ve kimin ne zaman neyi değiştirdiği. Cari Borçlar'ı gören herkes görür; değiştirmek
 * için "firma ayarı" (receivables:manage) ve "tüm firmaları gör" (receivables:view-all) birlikte gerekir.
 */

type Form = Record<Exclude<keyof RuleSettings, "resendAfterImport">, string> & { resendAfterImport: boolean };

const toForm = (s: RuleSettings): Form => ({
  minAmount: String(s.minAmount),
  minMonths: String(s.minMonths),
  minBalance: String(s.minBalance ?? 1000),
  regularDays: String(s.regularDays ?? 30),
  regularRatio: String(s.regularRatio ?? 2).replace(".", ","),
  resendDays: String(s.resendDays),
  resendAfterImport: s.resendAfterImport ?? true,
  maxUnanswered: String(s.maxUnanswered),
  dailyLimit: String(s.dailyLimit),
  maxBalanceAge: String(s.maxBalanceAge),
});

/** Tutar: "5.000" / "5000,50" → sayı; oran: "1,5" → 1.5 */
const amount = (v: string) => Number(v.replace(/\./g, "").replace(",", "."));
const decimal = (v: string) => Number(v.replace(",", "."));

const fromForm = (f: Form): RuleSettings => ({
  minAmount: amount(f.minAmount),
  minMonths: Number(f.minMonths),
  minBalance: amount(f.minBalance),
  regularDays: Number(f.regularDays),
  regularRatio: decimal(f.regularRatio),
  resendDays: Number(f.resendDays),
  resendAfterImport: f.resendAfterImport,
  maxUnanswered: Number(f.maxUnanswered),
  dailyLimit: Number(f.dailyLimit),
  maxBalanceAge: Number(f.maxBalanceAge),
});

const same = (a: RuleSettings, b: RuleSettings) =>
  (Object.keys(a) as (keyof RuleSettings)[]).every((k) => a[k] === b[k]);

/** Cari Borçlar başlığındaki "Kural" düğmesi + panel */
export function RulesButton({
  settings,
  canManage,
  onSaved,
}: {
  settings: RuleSettings;
  canManage: boolean;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        title="WhatsApp mesaj kuralları: kimlere, ne zaman mesaj gider"
      >
        <SlidersHorizontal className="size-3.5" aria-hidden />
        Kural: {formatMoneyShort(settings.minAmount)} · {settings.minMonths} ay
      </button>
      {open && (
        <RulesPanel
          settings={settings}
          canManage={canManage}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      )}
    </>
  );
}

function RulesPanel({
  settings,
  canManage,
  onClose,
  onSaved,
}: {
  settings: RuleSettings;
  canManage: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [confirmDialog, ask] = useConfirm();
  const [form, setForm] = useState<Form>(() => toForm(settings));
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const proposed = useMemo(() => fromForm(form), [form]);
  const dirty = !same(proposed, settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Değişiklik geçmişi
  const [history, setHistory] = useState<RuleChange[] | null>(null);
  useEffect(() => {
    fetchRuleHistory()
      .then(setHistory)
      .catch(() => setHistory([]));
  }, []);

  // Önizleme: değişiklik olunca (yazmayı bitirince) bugün kaç firmaya gideceği
  const [preview, setPreview] = useState<{
    key: string;
    data?: { current: RulePreviewCounts; proposed: RulePreviewCounts };
    error?: string;
  } | null>(null);
  const previewKey = JSON.stringify(proposed);
  useEffect(() => {
    if (!dirty || !canManage) return;
    const t = window.setTimeout(() => {
      setPreview({ key: previewKey });
      previewReceivableRules(proposed)
        .then((data) => setPreview((p) => (p?.key === previewKey ? { key: previewKey, data } : p)))
        .catch((err) =>
          setPreview((p) =>
            p?.key === previewKey ? { key: previewKey, error: err instanceof Error ? err.message : "Hesaplanamadı." } : p,
          ),
        );
    }, 700);
    return () => window.clearTimeout(t);
  }, [previewKey, dirty, canManage, proposed]);

  const close = async () => {
    if (dirty && canManage && !(await ask({ title: "Kaydedilmemiş değişiklikler silinsin mi?", confirmLabel: "Sil", tone: "danger" }))) return;
    onClose();
  };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await updateReceivableRules(proposed);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  const last = history?.[0];
  const p = proposed;
  const tl = (v: number) => (Number.isFinite(v) ? formatMoney(v) : "—");

  return (
    <SidePanel label="WhatsApp mesaj kuralları" onClose={close} size="lg" scaled>
      <div className="flex h-full min-h-0 flex-col">
        <header className="border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold">WhatsApp mesaj kuralları</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {last
              ? `Son değişiklik: ${last.by ?? "bilinmiyor"} · ${formatDateTime(last.at)}`
              : history
                ? "Henüz değişiklik yapılmamış"
                : "Yükleniyor…"}
            {!canManage &&
              " · Değiştirmek için \"Tahsilat: firma ayarı, hatırlatma ve kurallar\" ve \"Tahsilat yöneticisi (tüm firmalar ve genel ayarlar)\" yetkileri gerekir"}
          </p>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {/* Kural sırası: girilen sayılarla, düz cümle */}
          <section className="rounded-xl border border-border bg-muted/30 p-4 text-sm" aria-labelledby="rule-order">
            <h3 id="rule-order" className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Kural sırası · yukarıdan aşağıya, ilk uyan karar verir
            </h3>
            <p className="font-medium text-rose-800">Mesaj gitmez:</p>
            <ol className="mb-3 ml-5 list-decimal space-y-1 marker:text-muted-foreground">
              <li>Borcu yok.</li>
              <li>Cevap yazmış (işlenmemiş), beklemeye alınmış, &quot;Mesaj gönderme&quot; ayarı ya da ödeme sözü / hatırlatma tarihi var.</li>
              <li>
                Son mesajdan sonra <b>{p.resendDays} gün</b> dolmadı
                {p.resendAfterImport ? (
                  <>
                    {" "}
                    ya da <b>yeni Excel yüklenmedi</b>
                  </>
                ) : null}
                .
              </li>
              <li>
                Borcu <b>{tl(p.minBalance)}</b> altında (küçük bakiye, kuruş farkı).
              </li>
              <li>
                {p.regularDays > 0 ? (
                  <>
                    Düzenli ödüyor: son <b>{p.regularDays} günde</b> ödeme geldi ve açıkta tek fatura kaldı ya da kalan borç
                    ödemenin <b>{String(p.regularRatio).replace(".", ",")} katını</b> geçmiyor.
                  </>
                ) : (
                  <span className="text-muted-foreground">Düzenli ödeme kuralı kapalı.</span>
                )}
              </li>
              <li>
                Bakiyesi <b>{p.maxBalanceAge} günden</b> eski bir Excel&apos;den geliyor (&quot;Excel bekleniyor&quot;).
              </li>
            </ol>
            <p className="font-medium text-emerald-800">Mesaj gider:</p>
            <ol start={7} className="mb-3 ml-5 list-decimal space-y-1 marker:text-muted-foreground">
              <li>
                Borcu <b>{tl(p.minAmount)}</b> ve üstü.
              </li>
              <li>
                Borcu {tl(p.minBalance)} – {tl(p.minAmount)} arasında ve en eski faturası <b>{p.minMonths} aydır</b>{" "}
                ödenmemiş (bu ay ödeme geldiyse gitmez).
              </li>
            </ol>
            <p className="text-xs text-muted-foreground">
              <b>Aranacaklara düşer:</b> art arda {p.maxUnanswered} mesaja dönüş yoksa ya da cep numarası yoksa. Hafta
              sonu mesaj gitmez; günde en fazla <b>{p.dailyLimit}</b> kişiye gider. Bütün kurallar grup şirketi başına
              ayrı uygulanır.
            </p>
          </section>

          <fieldset disabled={!canManage || busy} className="mt-4 flex flex-col gap-4">
            <Group title="Kimlere gider">
              <Field label="En az borç (TL)" hint="Bu tutar ve üstündeki borca mesaj gider." value={form.minAmount} onChange={(v) => set("minAmount", v)} money />
              <Field
                label="En az birikmiş ay"
                hint="Borç en az tutarın altındaysa: en eski fatura bu kadar aydır ödenmiyorsa gider."
                value={form.minMonths}
                onChange={(v) => set("minMonths", v)}
              />
            </Group>
            <Group title="Kimlere gitmez">
              <Field
                label="Küçük bakiye sınırı (TL)"
                hint="Bunun altındaki borca kaç aylık olursa olsun gitmez."
                value={form.minBalance}
                onChange={(v) => set("minBalance", v)}
                money
              />
              <Field
                label="Düzenli ödeme: son kaç gün"
                hint="Bu kadar günde ödeme geldiyse firma düzenli ödüyor sayılabilir. 0 = kapalı."
                value={form.regularDays}
                onChange={(v) => set("regularDays", v)}
              />
              <Field
                label="Kalan borç en fazla (ödemenin katı)"
                hint="Açıkta birden çok fatura varsa: kalan borç gelen ödemenin bu katını geçmiyorsa gitmez."
                value={form.regularRatio}
                onChange={(v) => set("regularRatio", v)}
                decimal
              />
            </Group>
            <Group title="Ne sıklıkla">
              <Field
                label="Tekrar mesaj için en az (gün)"
                hint="Aynı firmaya iki mesaj arasında en az bu kadar gün."
                value={form.resendDays}
                onChange={(v) => set("resendDays", v)}
              />
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={form.resendAfterImport}
                  onChange={(e) => set("resendAfterImport", e.target.checked)}
                />
                <span>
                  Yeni Excel yüklenmeden tekrar gitmesin
                  <span className="block text-[11px] text-muted-foreground">
                    Mesajdan sonra ikinci mesaj, yeni Excel yüklenip kural yine &quot;gider&quot; derse gider.
                  </span>
                </span>
              </label>
            </Group>
            <Group title="Sınırlar">
              <Field
                label="Günlük WhatsApp sınırı (kişi)"
                hint="Son 24 saatte en fazla bu kadar farklı numaraya (Meta'nın verdiği sınır)."
                value={form.dailyLimit}
                onChange={(v) => set("dailyLimit", v)}
              />
              <Field
                label="Bakiye en fazla kaç günlük (gün)"
                hint="Daha eski Excel'den gelen bakiyeye gitmez."
                value={form.maxBalanceAge}
                onChange={(v) => set("maxBalanceAge", v)}
              />
              <Field
                label="Kaç mesaja dönüş yoksa aransın"
                hint="Art arda bu kadar mesaja cevap yoksa mesaj durur, firma aranacaklara düşer."
                value={form.maxUnanswered}
                onChange={(v) => set("maxUnanswered", v)}
              />
            </Group>
          </fieldset>

          {/* Değişiklik geçmişi */}
          <section className="mt-5" aria-labelledby="rule-history">
            <h3 id="rule-history" className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
              <History className="size-4 text-muted-foreground" aria-hidden />
              Değişiklik geçmişi
            </h3>
            {!history ? (
              <p className="text-xs text-muted-foreground">Yükleniyor…</p>
            ) : history.length === 0 ? (
              <p className="text-xs text-muted-foreground">Kural henüz değiştirilmemiş.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-lg border border-border text-xs">
                {history.map((h) => (
                  <li key={h.at} className="px-3 py-2">
                    <p className="text-muted-foreground">
                      <b className="text-foreground">{h.by ?? "Bilinmiyor"}</b> · {formatDateTime(h.at)}
                    </p>
                    <ul className="mt-0.5 list-disc pl-4">
                      {h.changes.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Önizleme ve kaydet */}
        {canManage && (
          <footer className="border-t border-border bg-card px-5 py-3">
            <PreviewLine dirty={dirty} preview={preview && preview.key === previewKey ? preview : null} />
            {error && <p className="mt-1 text-xs font-medium text-red-700">{error}</p>}
            <div className="mt-2 flex justify-end gap-2">
              <Button variant="outline" className="h-8 px-3 text-xs" onClick={close} disabled={busy}>
                Vazgeç
              </Button>
              <Button className="h-8 px-3 text-xs" onClick={() => void save()} disabled={busy || !dirty}>
                {busy && <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden />}
                Kaydet
              </Button>
            </div>
          </footer>
        )}
      </div>
      {confirmDialog}
    </SidePanel>
  );
}

function PreviewLine({
  dirty,
  preview,
}: {
  dirty: boolean;
  preview: { data?: { current: RulePreviewCounts; proposed: RulePreviewCounts }; error?: string } | null;
}) {
  if (!dirty) return <p className="text-xs text-muted-foreground">Bir ayarı değiştirince, kaydetmeden önce kaç firmayı etkileyeceği burada görünür.</p>;
  if (!preview || (!preview.data && !preview.error)) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Bu ayarla bugünkü liste hesaplanıyor…
      </p>
    );
  }
  if (preview.error) return <p className="text-xs font-medium text-red-700">{preview.error}</p>;
  const { current: c, proposed: n } = preview.data!;
  const diff = n.send - c.send;
  return (
    <div className="text-xs">
      <p>
        Bu ayarla bugün <b className="text-base tabular-nums">{n.send}</b> firmaya mesaj gider{" "}
        <span className={cn("font-medium", diff > 0 ? "text-amber-700" : diff < 0 ? "text-emerald-700" : "text-muted-foreground")}>
          (şu an {c.send}
          {diff !== 0 ? `, ${diff > 0 ? "+" : ""}${diff}` : ", değişmiyor"})
        </span>
      </p>
      <p className="text-muted-foreground">
        Düzenli ödüyor: {n.regular} (şu an {c.regular}) · Küçük bakiye: {n.small} (şu an {c.small}) · Tekrar
        beklemede: {n.recent} (şu an {c.recent})
      </p>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border p-4">
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  value,
  onChange,
  money,
  decimal: isDecimal,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
  money?: boolean;
  decimal?: boolean;
}) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span className="text-sm">
        {label}
        <span className="block text-[11px] text-muted-foreground">{hint}</span>
      </span>
      <input
        inputMode={money || isDecimal ? "decimal" : "numeric"}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(money || isDecimal ? /[^\d.,]/g : /\D/g, ""))}
        className="h-8 w-28 shrink-0 rounded-lg border border-input bg-background px-2 text-right text-sm tabular-nums disabled:opacity-70"
      />
    </label>
  );
}
